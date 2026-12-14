<?php

namespace App\Services\Content\Import;

use App\Services\Health\HealthCatalog;
use App\Services\Recommendations\RuleCondition;
use InvalidArgumentException;

/** Pure article-list mapping. No source PHP execution, patient reads, writes or clinical approval. */
final class WordPressArticleRecommendationMap
{
    public const VERSION = 'wordpress-article-lists-2026-11-19.1';

    public const PREGNANCY_VERSION = 'wordpress-article-lists-2026-11-20.2';

    public const CONFIRMATION_VERSION = 'wordpress-article-lists-2026-11-20.3';

    private const GROUPS = [
        'blood_pressure' => ['field' => 'conditions', 'operator' => 'contains', 'value' => 'condition.hypertension'],
        'diabetes' => ['field' => 'conditions', 'operator' => 'contains', 'value' => 'condition.diabetes'],
        'blood_fat' => ['field' => 'conditions', 'operator' => 'contains', 'value' => 'condition.hyperlipidemia'],
        'addiction' => ['field' => 'smoking', 'operator' => 'eq', 'value' => 'yes'],
        'alcohol' => ['field' => 'alcohol', 'operator' => 'eq', 'value' => 'yes'],
        // The original form labels physical_activity as LOW activity. Do not invert it.
        'physical_activity' => ['field' => 'low_activity', 'operator' => 'eq', 'value' => 'yes'],
        'stress' => ['field' => 'stress', 'operator' => 'eq', 'value' => 'yes'],
        'hereditary' => ['field' => 'family_history', 'operator' => 'eq', 'value' => 'yes'],
        'sex_men' => ['field' => 'gender', 'operator' => 'eq', 'value' => 'male'],
        'sex_women' => ['field' => 'gender', 'operator' => 'eq', 'value' => 'female'],
        'pregnancy' => null,
    ];

    /** Input is a complete data-only repeater snapshot, not raw ACF PHP or SQL. */
    public function plan(array $groups, array $freshnessDays = [], string $version = self::VERSION): array
    {
        $conditions = self::GROUPS;
        $useConfirmation = $version === self::CONFIRMATION_VERSION;
        if ($version === self::PREGNANCY_VERSION || $useConfirmation) {
            $conditions['pregnancy'] = ['field' => 'pregnancy', 'operator' => 'eq', 'value' => 'yes'];
        } elseif ($version !== self::VERSION) {
            throw new InvalidArgumentException('Unknown article-list mapping version.');
        }
        if (array_diff_key($groups, $conditions) || array_diff_key($conditions, $groups)) {
            throw new InvalidArgumentException('A complete known article-list snapshot is required.');
        }
        if ($useConfirmation && $freshnessDays !== []) {
            throw new InvalidArgumentException('The confirmation mapping uses answer confirmation for dated lists.');
        }
        $fields = array_column(array_filter($conditions), 'field');
        foreach ($freshnessDays as $field => $days) {
            if (! in_array($field, $fields, true) || ! is_int($days) || $days < 0 || $days > 3650) {
                throw new InvalidArgumentException('Invalid explicit freshness policy.');
            }
        }
        $result = [];
        $total = 0;
        foreach ($conditions as $group => $leaf) {
            $ids = $groups[$group];
            if (! is_array($ids) || ! array_is_list($ids) || count($ids) > 100 || ($total += count($ids)) > 500) {
                throw new InvalidArgumentException('Invalid bounded article-list snapshot.');
            }
            foreach ($ids as $id) {
                if (! is_int($id) || $id < 1 || $id > 2147483647) {
                    throw new InvalidArgumentException('Invalid source article identity.');
                }
            }
            if (count(array_unique($ids)) !== count($ids)) {
                throw new InvalidArgumentException('Duplicate source article identity within a list.');
            }
            sort($ids, SORT_NUMERIC);
            $confirmAnswers = $useConfirmation && in_array($leaf['field'] ?? null, HealthCatalog::RECOMMENDATION_ANSWER_FIELDS, true);
            $status = $ids === [] ? 'empty' : ($leaf === null ? 'unsupported_fact'
                : ($leaf['field'] !== 'gender' && ! $confirmAnswers && ! array_key_exists($leaf['field'], $freshnessDays) ? 'needs_freshness' : 'candidate'));
            $definition = null;
            if ($status === 'candidate') {
                $include = [...$leaf, 'max_age_days' => $freshnessDays[$leaf['field']] ?? null];
                if ($confirmAnswers) {
                    $include['confirm_answers'] = true;
                }
                $condition = RuleCondition::fromArray(['schema_version' => 1, 'health_catalog_version' => HealthCatalog::VERSION,
                    'include' => $include]);
                $definition = $condition->definition();
            }
            $result[] = ['source_group' => $group, 'source_article_ids' => $ids, 'status' => $status,
                'template' => $leaf, 'definition' => $definition,
                'unknown_semantics' => $leaf !== null && ! in_array($leaf['field'], ['gender', 'pregnancy'], true)
                    ? 'target_insufficient_data_instead_of_legacy_truthy_unknown' : 'target_unknown_is_not_a_match'];
        }

        return ['mapping_version' => $version, 'evaluator_version' => RuleCondition::EVALUATOR_VERSION,
            'combination' => 'independent_article_lists_union_with_article_identity_deduplication',
            'activation_eligible' => false, 'groups' => $result];
    }
}
