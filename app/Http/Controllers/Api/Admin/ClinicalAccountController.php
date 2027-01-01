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
use App\Services\Content\PatientArticleAssignments;
use App\Services\Content\PatientArticleRead;
use App\Services\HospitalAdministration;
use App\Services\Intake\IntakeSubmissions;
use App\Services\Intake\OnboardingIntakeAccess;
use App\Services\PanelProfileService;
use App\Services\PatientAccessLinks;
use App\Services\Auth\ShortPatientAccessLinks;
use App\Support\PatientPassword;
use DomainException;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Rules\Password;
use Illuminate\Validation\ValidationException;
use League\Flysystem\FilesystemException;
use Symfony\Component\HttpFoundation\Response;

final class ClinicalAccountController extends ApiController
{
    private const IDENTITY_FIELDS = ['first_name', 'last_name', 'email', 'phone', 'birth_date', 'NID'];

    public function __construct(
        private readonly HospitalAdministration $authority,
        private readonly AdminIdentityService $identities,
        private readonly IntakeSubmissions $intakes,
        private readonly PatientArticleAssignments $articleAssignments,
        private readonly PatientArticleRead $articles,
        private readonly PatientAccessLinks $accessLinks,
        private readonly ShortPatientAccessLinks $shortLinks,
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

    public function showPatient(Request $request, User $patient, PanelProfileService $profiles): JsonResponse
    {
        $actor = $this->authority->actor($request->user());
        $this->requirePatient($patient);

        return $this->patientResponse($actor, $patient, $profiles);
    }

    public function issuePatientAccess(Request $request, User $patient): JsonResponse
    {
        $this->authority->actor($request->user());
        $this->requirePatient($patient);
        abort_unless($this->canIssuePatientLink($patient), 422, 'Patient access is unavailable.');
        $url = $this->issuePatientLink($patient);
        abort_if($url === null, 503, 'The patient access link could not be stored.');

        return $this->successResponse(['patient_id' => $patient->public_id, 'access_url' => $url])
            ->header('Cache-Control', 'no-store, private');
    }

    public function updatePatient(Request $request, User $patient, PanelProfileService $profiles): JsonResponse
    {
        $this->authority->actor($request->user());
        $this->requirePatient($patient);
        $rules = $this->identityRules($patient) + [
            'patient_status' => ['sometimes', 'required', Rule::in(['free', 'trial', 'active', 'expired', 'suspended'])],
            'expected_revision' => ['required', 'regex:/\A[a-f0-9]{64}\z/'],
            'confirmed' => ['required', 'accepted'],
        ];
        abort_if(array_diff(array_keys($request->all()), array_keys($rules)), 422, 'Unsupported patient fields.');

        [$actor, $updated] = DB::transaction(function () use ($request, $rules, $patient, $profiles): array {
            $actor = $this->authority->actor($request->user(), true);
            $target = User::with('roles')->lockForUpdate()->findOrFail($patient->id);
            $this->requirePatient($target);
            $data = $request->validate($rules);
            abort_unless(hash_equals($this->patientRevision($actor, $target, $profiles), $data['expected_revision']), 409, 'The patient changed. Refresh before editing.');

            $attributes = array_intersect_key($data, array_flip([...self::IDENTITY_FIELDS, 'patient_status']));
            $target->fill($attributes);
            $changed = array_keys(array_intersect_key($target->getDirty(), $attributes));
            if ($changed !== []) {
                if ($target->isDirty(['first_name', 'last_name'])) {
                    $target->name = trim($target->first_name.' '.$target->last_name);
                }
                if ($target->isDirty('email')) {
                    $target->email_verified_at = null;
                }
                try {
                    $target->save();
                } catch (UniqueConstraintViolationException) {
                    throw ValidationException::withMessages(['registration' => 'The email, phone or national ID is already in use.']);
                }
                app(AuditLogger::class)->log(
                    request: $request,
                    actor: $actor,
                    action: 'admin.patient.registration.updated',
                    subject: $target,
                    riskLevel: 'high',
                    before: null,
                    after: ['changed_fields' => $changed],
                );
            }

            return [$actor, $target];
        }, 3);

        return $this->patientResponse($actor, $updated, $profiles);
    }

    private function requirePatient(User $patient): void
    {
        abort_unless($patient->getRoleNames()->all() === [UserRole::Patient->value], 404);
    }

    private function patientResponse(User $actor, User $patient, PanelProfileService $profiles): JsonResponse
    {
        return $this->successResponse([
            'patient_id' => $patient->public_id,
            'active' => $patient->permitsAuthentication(),
            'access_url' => $this->shortLinks->enabled()
                ? $this->shortLinks->existingUrl($patient)
                : $this->accessLinks->existingUrl($patient),
            'can_issue_access_link' => $this->canIssuePatientLink($patient),
            'fields' => [
                ...$patient->only(self::IDENTITY_FIELDS),
                'birth_date' => $patient->birth_date?->format('Y-m-d'),
                'patient_status' => $patient->patient_status,
            ],
            'revision' => $this->patientRevision($actor, $patient, $profiles),
        ])->header('Cache-Control', 'no-store, private');
    }

    private function patientRevision(User $actor, User $patient, PanelProfileService $profiles): string
    {
        return hash_hmac('sha256', json_encode([
            $actor->id, $profiles->revision($patient), $patient->only([...self::IDENTITY_FIELDS, 'patient_status']),
        ], JSON_THROW_ON_ERROR), (string) config('app.key'));
    }

    private function identityRules(?User $patient = null): array
    {
        $required = $patient ? ['sometimes', 'required'] : ['required'];

        return [
            'first_name' => [...$required, 'string', 'max:100'],
            'last_name' => [...$required, 'string', 'max:100'],
            'email' => [...$required, 'email', 'max:255', Rule::unique('users', 'email')->ignore($patient?->id)],
            'phone' => [...$required, 'string', 'max:30', Rule::unique('users', 'phone')->ignore($patient?->id)],
            'birth_date' => [...$required, 'date_format:Y-m-d', 'before_or_equal:today'],
            'NID' => [...$required, 'string', 'regex:/\A[0-9]{10}\z/', Rule::unique('users', 'NID')->ignore($patient?->id)],
        ];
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
        $rules = $this->identityRules() + [
            'role' => ['required', Rule::in([$patient ? UserRole::Patient->value : UserRole::Doctor->value])],
            'confirmed' => ['required', 'accepted'], 'expected_revision' => ['required', 'regex:/\A[a-f0-9]{64}\z/'],
        ];
        $accountRules = $patient ? [
            'assessment' => ['sometimes', 'array:intake_id,version,consent,answers', 'required_array_keys:intake_id,version,consent,answers'],
            'assessment.intake_id' => ['required_with:assessment', 'ulid'],
            'assessment.version' => ['required_with:assessment', 'integer:strict', 'min:1'],
            'assessment.consent' => ['sometimes', 'boolean:strict', 'accepted'],
            'assessment.answers' => ['array', 'max:120'],
            'article_ids' => ['sometimes', 'array', 'list', 'max:'.PatientArticleAssignments::ONBOARDING_LIMIT],
            'article_ids.*' => ['required', app(\App\Services\Content\ArticleSourceIdentity::class)->enabled() ? 'regex:/\A'.\App\Services\Content\ArticleSourceIdentity::ROUTE_PATTERN.'\z/' : 'ulid', 'distinct:ignore_case'],
        ] : [
            'password' => ['required', 'string', 'confirmed', Password::min(15)->max(64), new NotCommonPassword([$request->input('email'), $request->input('phone'), $request->input('NID'), $request->input('first_name'), $request->input('last_name'), 'checkupino'])],
            'password_confirmation' => ['required', 'string'],
            'specialty_id' => ['required', 'integer', 'min:1'], 'experience_years' => ['required', 'integer', 'between:0,80'], 'fee' => ['required', 'integer', 'between:0,2147483647'],
            'verified' => ['required', 'boolean'],
            'reason' => [Rule::requiredIf($request->boolean('verified')), 'nullable', 'string', 'max:1000'],
        ];
        $rules += $accountRules;
        $topLevelKeys = array_filter(array_keys($rules), fn (string $key) => ! str_contains($key, '.'));
        abort_if(array_diff(array_keys($request->all()), $topLevelKeys), 422, 'Unsupported creation fields.');
        $data = $request->validate($rules);
        $password = $patient ? app(PatientPassword::class)->generate() : $data['password'];
        $assessment = $data['assessment'] ?? null;
        $articleIds = $data['article_ids'] ?? [];

        $create = function () use ($request, $data, $password, $assessment, $patient, $articleIds): array {
            if ($assessment !== null) {
                $this->intakes->lockRecommendationCatalog();
            }
            $actor = $this->authority->actor($request->user(), true);
            abort_unless(hash_equals($this->revision($actor), $data['expected_revision']), 409, 'Creation context changed; refresh before submitting.');
            $specialty = $patient ? null : Specialty::whereKey($data['specialty_id'])->where('is_active', true)->lockForUpdate()->firstOrFail();
            $attributes = array_intersect_key($data, array_flip(self::IDENTITY_FIELDS));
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
            if ($articleIds !== []) {
                $this->articleAssignments->assignOnboardingArticles($request, $actor, $user, $articleIds);
            }

            return [$user, $submission];
        };
        [$user, $submission] = $articleIds === []
            ? DB::transaction($create, 3)
            : $this->articles->withPublishedCatalog($create, attempts: 3);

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

    private function canIssuePatientLink(User $patient): bool
    {
        return $this->shortLinks->enabled()
            ? $this->shortLinks->canIssue($patient)
            : $this->accessLinks->canIssue($patient);
    }

    private function issuePatientLink(User $patient): ?string
    {
        if (config('auth.patient_access.enabled') !== true) {
            return null;
        }

        try {
            return $this->shortLinks->enabled()
                ? $this->shortLinks->issue($patient->public_id)
                : $this->accessLinks->issue($patient->public_id)['url'];
        } catch (DomainException|FilesystemException $exception) {
            report($exception);

            return null;
        }
    }
}
