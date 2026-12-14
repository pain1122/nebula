<?php

namespace App\Services\Recommendations;

use App\Models\User;
use App\Services\Content\PatientArticleRead;
use App\Services\Health\PatientHealthService;
use App\Services\Intake\IntakeAdvice;
use App\Services\Intake\IntakeDefinition;
use App\Services\Intake\IntakeSubmissions;
use App\Services\Intake\OnboardingIntakeAccess;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use SensitiveParameter;

final class PatientRecommendationService
{
    public function __construct(private readonly RecommendationAuthority $authority, private readonly RecommendationMatcher $matcher,
        private readonly PatientHealthService $health,
        private readonly PatientArticleRead $articles, private readonly IntakeSubmissions $intakes) {}

    public function read(Request $request, #[SensitiveParameter] ?array $assessment = null): array
    {
        return $this->suggest($request, $assessment, null);
    }

    public function readOnboardingIntake(Request $request, User $patient, #[SensitiveParameter] array $assessment): array
    {
        return $this->suggest($request, $assessment, $patient);
    }

    private function suggest(Request $request, #[SensitiveParameter] ?array $assessment, ?User $patient): array
    {
        abort_if(array_diff(array_keys($request->query()), ['language', 'article_id', 'category_id', 'source_thumbnails', 'include_categories']), 422);
        $query = validator($request->query(), ['language' => 'sometimes|in:en,fa', 'article_id' => 'required_with:category_id|string|ulid',
            'category_id' => 'sometimes|string|ulid',
            'source_thumbnails' => 'sometimes|in:1', 'include_categories' => 'sometimes|in:1'])->validate();
        $includeCategories = isset($query['include_categories']);
        $unavailable = ['state' => 'unavailable', 'items' => []] + ($includeCategories ? ['categories' => []] : []);
        if (! $this->authority->patientMatchingEnabled()) {
            return $unavailable;
        }

        $this->authority->enabled();

        return DB::transaction(function () use ($request, $query, $assessment, $patient, $includeCategories, $unavailable) {
            $this->authority->lockArticles();
            // The owner health reader requires this X lock; acquire it directly,
            // rather than upgrading simultaneous shared locks for the same patient.
            $actor = $this->authority->actor($request, true);
            $owner = $actor;
            if ($patient !== null) {
                abort_unless($actor->hasAnyRole(['admin', 'root-admin'])
                    && OnboardingIntakeAccess::allows($request, $actor, $patient->public_id), 403);
                $owner = User::query()->lockForUpdate()->findOrFail($patient->id);
                abort_unless($owner->permitsAuthentication(), 403);
                $owner->setRelation('roles', $owner->roles()->sharedLock()->get());
            }
            abort_unless($owner->roles->pluck('name')->sort()->values()->all() === ['patient'], 403);
            $submission = $assessment === null ? $this->intakes->latestForRecommendations($owner) : null;
            if ($assessment === null && ($submission === null || ! IntakeDefinition::completed($submission->payload))
                && $this->intakes->hasPublishedDefault()) {
                return $unavailable;
            }
            $articleId = strtolower($query['article_id'] ?? '');
            $categoryId = isset($query['category_id']) ? strtolower($query['category_id']) : null;
            $education = $categoryId !== null && $this->articles->recommendationCatalog($articleId, $categoryId);
            $requestedLanguage = $query['language'] ?? 'en';
            $rules = $this->matcher->rules();
            if ($rules === [] && ! $includeCategories) {
                return $unavailable;
            }
            $profile = $assessment ?? ($submission === null ? null : IntakeAdvice::profile($submission, $owner));
            $categories = $includeCategories
                ? ['categories' => $this->articles->savedRecommendationCategories($profile['recommendation_categories'] ?? [], $requestedLanguage)]
                : [];
            if ($rules === []) {
                return $categories + $unavailable;
            }
            $profile ??= $this->health->read($owner);
            [$matches, $unknown, $confirmationRequired] = $this->matcher->match($rules, $owner, $profile, $requestedLanguage, $articleId);
            $placements = $this->articles->recommendationPlacements(
                array_column($matches, 'version_id'), $categoryId, $education,
            );
            $selection = [];
            foreach ($matches as $id => $match) {
                $version = $match['version_id'];
                if (isset($placements[$version])) {
                    $selection[$id] = $version;
                    if (count($selection) === 6) {
                        break;
                    }
                }
            }
            $cards = $this->articles->recommendationCards($selection, $requestedLanguage, isset($query['source_thumbnails']), $education);
            $items = [];
            foreach (array_keys($selection) as $id) {
                $items[] = ['article' => $cards[$id]] + array_diff_key($matches[$id], ['version_id' => true]);
            }

            return ['state' => $items !== [] ? 'matched' : ($unknown ? 'insufficient_information' : 'no_matches'), 'items' => $items]
                + $categories
                + ($assessment === null && $submission === null && $confirmationRequired ? ['answer_confirmation_required' => true] : []);
        });
    }
}
