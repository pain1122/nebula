<?php

namespace App\Services\Intake;

use App\Enums\QuestionnaireStatus;
use App\Models\PatientIntakeSubmission;
use App\Models\Questionnaire;
use App\Models\User;
use App\Services\AuditLogger;
use App\Services\Content\PatientArticleRead;
use App\Services\Recommendations\RecommendationAuthority;
use App\Services\Recommendations\RecommendationMatcher;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\Request;
use SensitiveParameter;

final class IntakeSubmissions
{
    public function __construct(private readonly AuditLogger $audit, private readonly RecommendationAuthority $recommendations,
        private readonly RecommendationMatcher $matcher, private readonly PatientArticleRead $articles) {}

    public function lockRecommendationCatalog(): void
    {
        if ($this->recommendations->patientMatchingEnabled()) {
            $this->recommendations->enabled();
            $this->recommendations->lockArticles();
        }
    }

    /** The caller holds the catalog lock when matching is enabled. */
    public function categoryMetadata(PatientIntakeSubmission $submission, User $patient): array
    {
        if (! $this->recommendations->patientMatchingEnabled()
            || ! IntakeDefinition::supportsRecommendations($submission->payload['definition'])) {
            return [];
        }

        [$matches] = $this->matcher->match($this->matcher->rules(), $patient, IntakeAdvice::profile($submission, $patient), 'en');

        return $this->articles->assessmentCategories(array_column($matches, 'version_id'));
    }

    public function published(): Builder
    {
        return Questionnaire::query()->where('status', QuestionnaireStatus::Published->value)->whereNotNull('intake_definition');
    }

    public function defaultPublished(): ?Questionnaire
    {
        return $this->published()->where('slug', IntakeDefinition::DEFAULT_SLUG)->first();
    }

    public function hasPublishedDefault(): bool
    {
        return $this->published()->where('slug', IntakeDefinition::DEFAULT_SLUG)->exists();
    }

    public function panelAccess(User $patient): array
    {
        $form = Questionnaire::withTrashed()->where('slug', IntakeDefinition::DEFAULT_SLUG)
            ->whereNotNull('intake_definition')->first(['id', 'public_id', 'status', 'deleted_at']);
        if ($form === null) {
            return ['state' => 'not_configured'];
        }

        $submissions = PatientIntakeSubmission::query()->where('patient_id', $patient->id)
            ->where('questionnaire_id', $form->id)->latest('id')->select('payload')->cursor();
        foreach ($submissions as $submission) {
            if (IntakeDefinition::completed($submission->payload)) {
                return ['state' => 'complete'];
            }
        }

        return ! $form->trashed() && $form->status === QuestionnaireStatus::Published
            ? ['state' => 'required', 'intake_id' => $form->public_id]
            : ['state' => 'unavailable'];
    }

    public function latestForRecommendations(User $patient): ?PatientIntakeSubmission
    {
        $forms = $this->published()
            ->where(fn (Builder $query) => $query
                ->where('intake_definition->recommendation_profile', IntakeDefinition::RECOMMENDATION_PROFILE)
                ->orWhereNotNull('intake_definition->recommendation_scoring'))
            ->select('id');
        $submission = PatientIntakeSubmission::query()->where('patient_id', $patient->id)
            ->whereIn('questionnaire_id', $forms)->latest('id')->first();

        return $submission !== null && IntakeDefinition::supportsRecommendations($submission->payload['definition'])
            ? $submission : null;
    }

    public function catalog(): array
    {
        return ['items' => $this->published()->select('public_id', 'title')->orderBy('title')->orderBy('id')->limit(100)->get()->toArray()];
    }

    public function template(Questionnaire $form): array
    {
        return [
            'public_id' => $form->public_id,
            'title' => $form->title,
            'version' => $form->version,
            'definition' => array_diff_key($form->intake_definition, ['recommendation_scoring' => true]),
        ];
    }

    /** The caller authorizes the recorder and holds the patient and form locks. */
    public function save(
        Request $request,
        Questionnaire $form,
        User $patient,
        User $recorder,
        #[SensitiveParameter] array $data,
    ): PatientIntakeSubmission {
        abort_unless($data['consent'] === true, 422);
        $requestId = strtolower($data['request_id']);
        $existing = PatientIntakeSubmission::query()->where('patient_id', $patient->id)
            ->where('questionnaire_id', $form->id)->where('request_id', $requestId)->first();
        if ($existing !== null) {
            abort_unless(
                $existing->questionnaire_version === $data['version']
                && ($existing->payload['recorded_by'] ?? $patient->id) === $recorder->id
                && IntakeDefinition::normalize($existing->payload['definition'], $data['answers']) === $existing->payload['answers'],
                409,
            );

            return $existing;
        }

        abort_unless($form->version === $data['version'], 409);
        $answers = IntakeDefinition::normalize($form->intake_definition, $data['answers']);
        $submission = new PatientIntakeSubmission([
            'questionnaire_id' => $form->id,
            'questionnaire_version' => $form->version,
            'patient_id' => $patient->id,
            'request_id' => $requestId,
            'submitted_at' => now(),
            'payload' => [
                'definition' => $form->intake_definition,
                'answers' => $answers,
                'consent' => true,
                'source' => $patient->id === $recorder->id ? 'patient' : 'onboarding_operator',
                'recorded_by' => $recorder->id,
            ],
        ]);
        if (IntakeDefinition::supportsRecommendations($form->intake_definition)) {
            $submission->payload = $submission->payload + ['recommendation_categories' => $this->categoryMetadata($submission, $patient)];
        }
        $submission->save();
        $submission->refresh();

        $this->audit->log($request, $recorder, 'patient.intake.submitted', $submission, 'high', null, [
            'questionnaire_id' => $form->public_id,
            'version' => $form->version,
        ]);

        return $submission;
    }

    public function receipt(PatientIntakeSubmission $submission): array
    {
        return [
            'public_id' => $submission->public_id,
            'version' => $submission->questionnaire_version,
            'submitted_at' => $submission->submitted_at->toISOString(),
        ];
    }
}
