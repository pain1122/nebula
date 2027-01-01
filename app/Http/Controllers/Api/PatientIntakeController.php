<?php

namespace App\Http\Controllers\Api;

use App\Enums\UserRole;
use App\Models\PatientIntakeSubmission;
use App\Models\User;
use App\Services\Content\ArticleAudience;
use App\Services\HospitalAdministration;
use App\Services\Intake\IntakeAdvice;
use App\Services\Intake\IntakeSubmissions;
use App\Services\Intake\OnboardingIntakeAccess;
use App\Services\Recommendations\PatientRecommendationService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;
use Throwable;

final class PatientIntakeController extends ApiController
{
    public function __construct(private readonly HospitalAdministration $onboarding, private readonly IntakeSubmissions $intakes) {}

    public function index(Request $request): JsonResponse
    {
        return $this->respond(function () use ($request): array {
            $this->patient($request);

            return $this->intakes->catalog();
        });
    }

    public function panelAccess(Request $request): JsonResponse
    {
        return $this->respond(function () use ($request): array {
            abort_if($request->query() !== [], 422);

            return $this->intakes->panelAccess($this->patient($request));
        });
    }

    public function show(Request $request): JsonResponse
    {
        return $this->respond(function () use ($request): array {
            $owner = $this->patient($request);
            $form = $this->intakes->published()->where('public_id', $request->route('intakeId'))->firstOrFail();
            $latest = PatientIntakeSubmission::query()->where('patient_id', $owner->id)
                ->where('questionnaire_id', $form->id)->latest('id')->first();

            return [
                ...$this->intakes->template($form),
                'prefill' => (object) array_filter([
                    'full_name' => $owner->name,
                    'phone' => $owner->phone,
                    'birth_date' => $owner->birth_date?->format('Y-m-d'),
                ], fn (mixed $value): bool => is_string($value) && trim($value) !== ''),
                'latest' => $latest !== null ? $this->intakes->receipt($latest) : null,
            ];
        });
    }

    public function submit(Request $request): JsonResponse
    {
        return $this->respond(function () use ($request): array {
            abort_if(array_diff(array_keys($request->all()), ['request_id', 'version', 'consent', 'answers']) !== [], 422);
            $data = $request->validate([
                'request_id' => ['required', 'uuid:4'],
                'version' => ['required', 'integer:strict', 'min:1'],
                'consent' => ['required', 'boolean:strict'],
                'answers' => ['present', 'array', 'max:120'],
            ]);
            return DB::transaction(function () use ($request, $data): array {
                $this->intakes->lockRecommendationCatalog();
                $owner = $this->patient($request, lock: true);
                $form = $this->intakes->published()->where('public_id', $request->route('intakeId'))->sharedLock()->firstOrFail();

                return $this->intakes->receipt($this->intakes->save($request, $form, $owner, $owner, $data));
            }, 3);
        });
    }

    private function articleLanguageRules(): array
    {
        if (config('article_content.audience_enabled') !== true) {
            return ['language' => 'sometimes|in:'.implode(',', ArticleAudience::LEGACY_LANGUAGES)];
        }
        $rule = 'sometimes|in:'.implode(',', ArticleAudience::LANGUAGES);

        return ['language' => $rule, 'label_language' => $rule];
    }

    public function latestAdvice(Request $request, PatientRecommendationService $recommendations): JsonResponse
    {
        return $this->respond(function () use ($request, $recommendations): array {
            $rules = $this->articleLanguageRules() + [
                'include_articles' => 'sometimes|in:1',
                'include_categories' => 'sometimes|in:1',
                'source_thumbnails' => 'sometimes|in:1',
            ];
            abort_if(array_diff_key($request->query(), $rules) !== [], 422);
            $query = validator($request->query(), $rules)->validate();
            $owner = $this->patient($request);
            $submission = $this->intakes->latestForRecommendations($owner);
            if ($submission === null) {
                return ['assessment' => null];
            }

            $promotion = IntakeAdvice::healthPromotion($submission);
            $assessment = ['guidance' => $promotion['guidance'] ?? []];
            if (isset($query['include_articles'])) {
                unset($query['include_articles']);
                $assessment['suggestions'] = $recommendations->read(
                    $request->duplicate($query),
                    IntakeAdvice::profile($submission, $owner),
                );
            }

            return ['assessment' => $assessment];
        });
    }

    public function advice(Request $request, PatientRecommendationService $recommendations): JsonResponse
    {
        return $this->respond(function () use ($request, $recommendations): array {
            $patientId = $request->route('onboardingPatientId');
            $operator = $patientId === null ? null : $this->onboarding->actor($request->user());
            if ($operator !== null) {
                abort_unless(OnboardingIntakeAccess::allows($request, $operator, $patientId), 403);
            }
            $owner = $this->patient($request, publicId: $patientId);
            $submission = PatientIntakeSubmission::query()->where('public_id', $request->route('submissionId'))
                ->where('patient_id', $owner->id)->firstOrFail();
            if ($operator !== null) {
                abort_unless(($submission->payload['source'] ?? null) === 'onboarding_operator'
                    && ($submission->payload['recorded_by'] ?? null) === $operator->id, 404);
            }
            abort_if(array_diff_key($request->query(), $this->articleLanguageRules() + ['source_thumbnails' => true]) !== [], 422);
            $profile = IntakeAdvice::profile($submission, $owner);

            return [
                'needs' => IntakeAdvice::needs($submission),
                'health_promotion' => IntakeAdvice::healthPromotion($submission),
                'suggestions' => $operator === null
                    ? $recommendations->read($request, $profile)
                    : $recommendations->readOnboardingIntake($request, $owner, $profile),
            ];
        });
    }

    private function patient(Request $request, bool $lock = false, ?string $publicId = null): User
    {
        $query = $publicId === null
            ? User::query()->whereKey($request->user()->getAuthIdentifier())
            : User::query()->where('public_id', $publicId);
        $owner = ($lock ? $query->lockForUpdate() : $query)->first();
        abort_unless($owner !== null && $owner->permitsAuthentication()
            && $owner->roles()->pluck('name')->all() === [UserRole::Patient->value], 403);

        return $owner;
    }

    private function respond(callable $operation): JsonResponse
    {
        try {
            $response = $this->successResponse(data: $operation());
        } catch (ValidationException $exception) {
            $response = $this->errorResponse('Invalid assessment information.', 422, $exception->errors());
        } catch (\Illuminate\Database\Eloquent\ModelNotFoundException) {
            $response = $this->errorResponse('Assessment is unavailable.', 404);
        } catch (HttpExceptionInterface $exception) {
            $response = $this->errorResponse('Assessment request could not be completed.', $exception->getStatusCode());
        } catch (Throwable) {
            $response = $this->errorResponse('Assessment is temporarily unavailable.', 503);
        }

        return $response->header('Cache-Control', 'private, no-store');
    }
}
