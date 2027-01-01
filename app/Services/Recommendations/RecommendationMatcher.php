<?php

namespace App\Services\Recommendations;

use App\Models\User;
use App\Services\Health\HealthCatalog;
use Illuminate\Support\Facades\DB;
use SensitiveParameter;

final class RecommendationMatcher
{
    public function __construct(private readonly RecommendationContent $content, private readonly RulePredicateEvaluator $evaluator) {}

    /** The caller holds the article catalog lock. */
    public function rules(): array
    {
        $rows = DB::table('recommendation_rules')->where('enabled', true)->orderBy('id')->limit(501)->sharedLock()->get();
        abort_if($rows->count() > 500, 503);
        $snapshots = $rows->mapWithKeys(fn ($row) => [$row->public_id => $this->content->snapshot($row)]);
        $published = $this->content->publishedTargets($snapshots);
        $rules = [];
        foreach ($snapshots as $id => $snapshot) {
            if ($this->content->targetPinsCurrent($snapshot, $published)) {
                $versions = [];
                foreach ($snapshot['targets'] as $target) {
                    $articleId=$this->content->targetId($target);
                    $versions[$articleId]=app(\App\Services\Content\ArticleSourceIdentity::class)->enabled()?$published[$articleId]->public_id:$published[$articleId]->id;
                }
                $rules[$id] = [
                    'condition' => RuleCondition::fromArray($snapshot['definition']),
                    'priority' => $snapshot['priority'],
                    'translations' => $snapshot['translations'],
                    'languages' => $this->content->languages($snapshot),
                    'versions' => $versions,
                ];
            }
        }
        uksort($rules, fn ($a, $b) => $rules[$b]['priority'] <=> $rules[$a]['priority'] ?: strcmp($a, $b));

        return $rules;
    }

    public function match(array $rules, User $owner, #[SensitiveParameter] array $profile, string $language, string $omitArticle = ''): array
    {
        abort_unless(($profile['owner_id'] ?? null) === $owner->public_id && ($profile['schema_version'] ?? null) === 1
            && ($profile['catalog']['version'] ?? null) === HealthCatalog::VERSION, 503);
        $health = ['health_catalog_version' => HealthCatalog::VERSION, 'provenance' => (array) $profile['provenance'],
            'measurements' => (array) $profile['measurements']];
        $confirmed = ($profile['recommendation_answers_confirmed'] ?? false) === true;
        $scores = $profile['assessment_scores'] ?? [];
        $instant = now('UTC')->toDateTimeImmutable();
        $matches = [];
        $unknown = false;
        $confirmationRequired = false;
        foreach ($rules as $id => $rule) {
            $condition = $rule['condition'];
            $confirmationRequired = $confirmationRequired || ($condition->requiresAnswerConfirmation && ! $confirmed);
            $outcome = $this->evaluator->evaluate($condition, $health, $instant, $confirmed, $scores[$id] ?? null, array_key_exists($id, $scores));
            $unknown = $unknown || $outcome === PredicateOutcome::InsufficientData;
            if ($outcome !== PredicateOutcome::Match) {
                continue;
            }
            $translation = in_array($language, $rule['languages'], true) ? $language : $rule['languages'][0];
            foreach ($rule['versions'] as $article => $version) {
                if ($article !== $omitArticle && ! isset($matches[$article])) {
                    $matches[$article] = ['version_id' => $version, 'explanation' => $rule['translations'][$translation]['explanation'],
                        'explanation_language' => $translation, 'rule_id' => $id];
                }
            }
        }

        return [$matches, $unknown, $confirmationRequired];
    }
}
