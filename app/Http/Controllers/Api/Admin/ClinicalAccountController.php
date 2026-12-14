<?php

namespace App\Http\Controllers\Api\Admin;

use App\Enums\UserRole;
use App\Http\Controllers\Api\ApiController;
use App\Http\Middleware\EnsureRecentPasswordConfirmation;
use App\Http\Resources\AdminUserResource;
use App\Models\Specialty;
use App\Models\User;
use App\Rules\NotCommonPassword;
use App\Services\AdminIdentityService;
use App\Services\AuditLogger;
use App\Services\HospitalAdministration;
use App\Services\Intake\IntakeSubmissions;
use App\Services\Intake\OnboardingIntakeAccess;
use App\Services\PatientAccessLinks;
use App\Support\PatientPassword;
use DomainException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Rules\Password;
use League\Flysystem\FilesystemException;
use Symfony\Component\HttpFoundation\Response;

final class ClinicalAccountController extends ApiController
{
    public function __construct(
        private readonly HospitalAdministration $authority,
        private readonly AdminIdentityService $identities,
        private readonly IntakeSubmissions $intakes,
    ) {}

    private function revision(User $actor): string
    {
        return hash_hmac('sha256', json_encode([$actor->id, $actor->roles->pluck('name')->sort()->values()->all(), User::max('id'),
            Specialty::where('is_active', true)->orderBy('id')->get(['id', 'name', 'updated_at'])->toArray()], JSON_THROW_ON_ERROR), (string) config('app.key'));
    }

    public function context(Request $request): JsonResponse
    {
        $actor = $this->authority->actor($request->user());
        $specialties = Specialty::where('is_active', true)->orderBy('name')->orderBy('id')->limit(501)->get(['id', 'name']);
        abort_if($specialties->count() > 500, 422);

        return $this->successResponse(['revision' => $this->revision($actor), 'specialties' => $specialties, 'verification_on_create' => true])->header('Cache-Control', 'no-store, private');
    }

    public function intakeCatalog(Request $request): JsonResponse
    {
        $this->authority->actor($request->user());

        return $this->successResponse($this->intakes->catalog())->header('Cache-Control', 'no-store, private');
    }

    public function defaultIntake(Request $request): JsonResponse
    {
        $this->authority->actor($request->user());
        $form = $this->intakes->defaultPublished();

        return $this->successResponse(['assessment' => $form ? $this->intakes->template($form) : null])
            ->header('Cache-Control', 'no-store, private');
    }

    public function intakeTemplate(Request $request, string $intakeId): JsonResponse
    {
        $this->authority->actor($request->user());
        $form = $this->intakes->published()->where('public_id', $intakeId)->firstOrFail();

        return $this->successResponse($this->intakes->template($form))->header('Cache-Control', 'no-store, private');
    }

    public function store(Request $request, EnsureRecentPasswordConfirmation $confirmation): Response
    {
        $this->authority->actor($request->user());
        if ($request->input('role') === UserRole::Patient->value) {
            return $this->storeAccount($request, patient: true);
        }

        return $confirmation->handle($request, fn () => $this->storeAccount($request, patient: false));
    }

    private function storeAccount(Request $request, bool $patient): JsonResponse
    {
        $rules = [
            'role' => ['required', Rule::in([$patient ? UserRole::Patient->value : UserRole::Doctor->value])],
            'first_name' => ['required', 'string', 'max:100'], 'last_name' => ['required', 'string', 'max:100'],
            'email' => ['required', 'email', 'max:255', 'unique:users,email'], 'phone' => ['required', 'string', 'max:30', 'unique:users,phone'],
            'birth_date' => ['required', 'date_format:Y-m-d', 'before_or_equal:today'], 'NID' => ['required', 'string', 'regex:/\A[0-9]{10}\z/', 'unique:users,NID'],
            'confirmed' => ['required', 'accepted'], 'expected_revision' => ['required', 'regex:/\A[a-f0-9]{64}\z/'],
        ];
        $accountRules = $patient ? [
            'assessment' => ['sometimes', 'array:intake_id,version,consent,answers', 'required_array_keys:intake_id,version,consent,answers'],
            'assessment.intake_id' => ['required_with:assessment', 'ulid'],
            'assessment.version' => ['required_with:assessment', 'integer:strict', 'min:1'],
            'assessment.consent' => ['sometimes', 'boolean:strict', 'accepted'],
            'assessment.answers' => ['array', 'max:120'],
        ] : [
            'password' => ['required', 'string', 'confirmed', Password::min(15)->max(64), new NotCommonPassword([$request->input('email'), $request->input('phone'), $request->input('NID'), $request->input('first_name'), $request->input('last_name'), 'checkupino'])],
            'password_confirmation' => ['required', 'string'],
            'specialty_id' => ['required', 'integer', 'min:1'], 'experience_years' => ['required', 'integer', 'between:0,80'], 'fee' => ['required', 'integer', 'between:0,2147483647'],
            'verified' => ['required', 'boolean'],
            'reason' => [Rule::requiredIf($request->boolean('verified')), 'nullable', 'string', 'max:1000'],
        ];
        $rules += $accountRules;
        abort_if(array_diff(array_keys($request->all()), array_keys($rules)), 422, 'Unsupported creation fields.');
        $data = $request->validate($rules);
        $password = $patient ? app(PatientPassword::class)->generate() : $data['password'];
        $assessment = $data['assessment'] ?? null;

        [$user, $submission] = DB::transaction(function () use ($request, $data, $password, $assessment, $patient): array {
            if ($assessment !== null) {
                $this->intakes->lockRecommendationCatalog();
            }
            $actor = $this->authority->actor($request->user(), true);
            abort_unless(hash_equals($this->revision($actor), $data['expected_revision']), 409, 'Creation context changed; refresh before submitting.');
            $specialty = $patient ? null : Specialty::whereKey($data['specialty_id'])->where('is_active', true)->lockForUpdate()->firstOrFail();
            $attributes = array_intersect_key($data, array_flip(['first_name', 'last_name', 'phone', 'email', 'birth_date', 'NID']));
            $user = $this->identities->create($request, $actor, $attributes, $data['role'], $password, $data['reason'] ?? null);
            if ($specialty) {
                $profile = $user->doctorProfile()->firstOrFail();
                $profile->fill(['specialty_id' => $specialty->id, 'experience_years' => $data['experience_years'], 'fee' => $data['fee'], 'verified' => $data['verified']]);
                $profile->verified_at = $data['verified'] ? now() : null;
                $profile->verified_by = $data['verified'] ? $actor->id : null;
                $profile->save();
                $profile->specialties()->attach($specialty->id, ['is_primary' => true]);
                app(AuditLogger::class)->log(request: $request, actor: $actor, action: 'admin.doctor.onboarded', subject: $profile, riskLevel: 'high', before: null, after: ['verified' => (bool) $data['verified'], 'specialty_id' => $specialty->id, 'fee' => $data['fee'], 'experience_years' => $data['experience_years']], reason: $data['reason'] ?? null);
            }

            $submission = null;
            if ($assessment !== null) {
                $form = $this->intakes->published()->where('public_id', $assessment['intake_id'])->sharedLock()->firstOrFail();
                $submission = $this->intakes->save($request, $form, $user, $actor, [
                    ...$assessment,
                    'request_id' => (string) Str::uuid(),
                ]);
            }

            return [$user, $submission];
        }, 3);

        $receipt = ['user' => (new AdminUserResource($user))->resolve($request)];
        if ($submission !== null) {
            OnboardingIntakeAccess::grant($request, $user);
            $receipt['assessment'] = $this->intakes->receipt($submission);
        }
        if ($patient) {
            $receipt['credentials'] = [
                'email' => $user->email,
                'password' => $password,
                'access_url' => $this->issuePatientLink($user),
            ];
        }

        return $this->successResponse($receipt)->header('Cache-Control', 'no-store, private');
    }

    private function issuePatientLink(User $patient): ?string
    {
        if (config('auth.patient_access.enabled') !== true) {
            return null;
        }

        try {
            return app(PatientAccessLinks::class)->issue($patient->public_id)['url'];
        } catch (DomainException|FilesystemException $exception) {
            report($exception);

            return null;
        }
    }
}
