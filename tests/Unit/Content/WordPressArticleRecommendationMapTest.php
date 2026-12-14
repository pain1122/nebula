<?php

namespace Tests\Unit\Content;

use App\Services\Content\Import\WordPressArticleRecommendationMap;
use App\Services\Health\HealthCatalog;
use App\Services\Recommendations\PredicateOutcome;
use App\Services\Recommendations\RuleCondition;
use App\Services\Recommendations\RulePredicateEvaluator;
use DateTimeImmutable;
use InvalidArgumentException;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

class WordPressArticleRecommendationMapTest extends TestCase
{
    private static function sourceLists(): array
    {
        return array_fill_keys(['blood_pressure', 'diabetes', 'blood_fat', 'addiction', 'alcohol',
            'physical_activity', 'stress', 'hereditary', 'sex_men', 'sex_women', 'pregnancy'], []);
    }

    public static function mappings(): array
    {
        return [
            ['blood_pressure', 'conditions', 'condition.hypertension'],
            ['diabetes', 'conditions', 'condition.diabetes'],
            ['blood_fat', 'conditions', 'condition.hyperlipidemia'],
            ['addiction', 'smoking', 'yes'], ['alcohol', 'alcohol', 'yes'],
            ['physical_activity', 'low_activity', 'yes'], ['stress', 'stress', 'yes'],
            ['hereditary', 'family_history', 'yes'], ['sex_men', 'gender', 'male'], ['sex_women', 'gender', 'female'],
        ];
    }

    #[DataProvider('mappings')]
    public function test_each_mapping_uses_the_real_unknown_safe_evaluator(string $group, string $field, string $value): void
    {
        $groups = self::sourceLists();
        $groups[$group] = [10, 11];
        $plan = (new WordPressArticleRecommendationMap)->plan($groups, [$field => 30]);
        $row = array_column($plan['groups'], null, 'source_group')[$group];
        $this->assertFalse($plan['activation_eligible']);
        $this->assertSame('candidate', $row['status']);
        $this->assertSame($field, $row['definition']['include']['field']);
        $instant = new DateTimeImmutable('2026-11-19T12:00:00+03:30');
        foreach (['positive', 'negative', 'unknown', 'declined', 'missing', 'stale'] as $case) {
            $factValue = match ($case) {
                'positive', 'stale' => $field === 'conditions' ? ['status' => 'yes', 'codes' => [$value]] : $value,
                'negative' => $field === 'conditions' ? ['status' => 'no', 'codes' => []]
                    : ($field === 'gender' ? ($value === 'male' ? 'female' : 'male') : 'no'),
                default => $field === 'conditions' ? ['status' => $case, 'codes' => []] : $case,
            };
            $health = ['health_catalog_version' => HealthCatalog::VERSION, 'provenance' => [], 'measurements' => []];
            if ($case !== 'missing') {
                $health['provenance'][$field] = ['value' => $factValue, 'source' => 'self_report',
                    'asserted_at' => ($case === 'stale' ? $instant->modify('-31 days') : $instant)->format(DATE_ATOM)];
            }
            $expected = match ($case) {
                'positive' => PredicateOutcome::Match,
                'negative' => PredicateOutcome::NoMatch,
                default => PredicateOutcome::InsufficientData,
            };
            $this->assertSame($expected, (new RulePredicateEvaluator)->evaluate(RuleCondition::fromArray($row['definition']), $health, $instant), $group.':'.$case);
        }
    }

    public function test_missing_freshness_and_unsupported_facts_cannot_become_rules(): void
    {
        $groups = self::sourceLists();
        $groups['diabetes'] = [12];
        $groups['pregnancy'] = [13];
        $groups['sex_women'] = [14];
        $plan = (new WordPressArticleRecommendationMap)->plan($groups);
        $rows = array_column($plan['groups'], null, 'source_group');
        $this->assertSame('needs_freshness', $rows['diabetes']['status']);
        $this->assertNull($rows['diabetes']['definition']);
        $this->assertSame('unsupported_fact', $rows['pregnancy']['status']);
        $this->assertSame([13], $rows['pregnancy']['source_article_ids']);
        $this->assertNull($rows['pregnancy']['definition']);
        $this->assertSame('candidate', $rows['sex_women']['status']);
        $this->assertSame('empty', $rows['alcohol']['status']);
        $this->assertSame('independent_article_lists_union_with_article_identity_deduplication', $plan['combination']);
    }

    public function test_shared_target_identity_is_retained_across_independent_lists_and_sorting_is_stable(): void
    {
        $groups = self::sourceLists();
        $groups['diabetes'] = [19, 11];
        $groups['blood_pressure'] = [11];
        $map = new WordPressArticleRecommendationMap;
        $first = $map->plan($groups, ['conditions' => 30]);
        $groups['diabetes'] = [11, 19];
        $this->assertSame($first, $map->plan(array_reverse($groups, true), ['conditions' => 30]));
        $rows = array_column($first['groups'], null, 'source_group');
        $this->assertContains(11, $rows['diabetes']['source_article_ids']);
        $this->assertContains(11, $rows['blood_pressure']['source_article_ids']);
    }

    public function test_pregnancy_mapping_version_preserves_the_source_link_and_requires_explicit_freshness(): void
    {
        $groups = self::sourceLists();
        $groups['pregnancy'] = [24288];
        $groups['sex_women'] = [22204, 23839];
        $map = new WordPressArticleRecommendationMap;
        $pilot = array_column($map->plan($groups)['groups'], null, 'source_group');
        $plan = $map->plan($groups, version: WordPressArticleRecommendationMap::PREGNANCY_VERSION);
        $rows = array_column($plan['groups'], null, 'source_group');
        $this->assertFalse($plan['activation_eligible']);
        $this->assertSame('unsupported_fact', $pilot['pregnancy']['status']);
        $this->assertSame(array_diff_key($pilot, ['pregnancy' => true]), array_diff_key($rows, ['pregnancy' => true]));
        $this->assertSame([24288], $rows['pregnancy']['source_article_ids']);
        $this->assertSame('needs_freshness', $rows['pregnancy']['status']);
        $this->assertNull($rows['pregnancy']['definition']);

        $softwareExample = $map->plan($groups, ['pregnancy' => 30], WordPressArticleRecommendationMap::PREGNANCY_VERSION);
        $pregnancy = array_column($softwareExample['groups'], null, 'source_group')['pregnancy'];
        $this->assertSame(['field' => 'pregnancy', 'operator' => 'eq', 'value' => 'yes', 'max_age_days' => 30], $pregnancy['definition']['include']);
    }

    public function test_confirmation_mapping_carries_the_original_dated_conditions_without_age_cutoffs(): void
    {
        $groups = self::sourceLists();
        $groups['blood_pressure'] = [20295];
        $groups['pregnancy'] = [24288];
        $groups['sex_men'] = [23799];
        $plan = (new WordPressArticleRecommendationMap)->plan($groups, version: WordPressArticleRecommendationMap::CONFIRMATION_VERSION);
        $rows = array_column($plan['groups'], null, 'source_group');
        foreach (['blood_pressure', 'pregnancy'] as $key) {
            $this->assertSame($groups[$key], $rows[$key]['source_article_ids']);
            $this->assertSame('candidate', $rows[$key]['status']);
            $this->assertSame([...$rows[$key]['template'], 'max_age_days' => null, 'confirm_answers' => true], $rows[$key]['definition']['include']);
        }
        $this->assertArrayNotHasKey('confirm_answers', $rows['sex_men']['definition']['include']);
        $this->assertNull($rows['alcohol']['definition']);
        $this->assertFalse($plan['activation_eligible']);
    }

    public static function malformed(): array
    {
        return [
            'missing list' => ['missing'], 'unknown list' => ['unknown'], 'string ID' => ['string'],
            'duplicate ID' => ['duplicate'], 'bad ID' => ['negative'], 'unbounded list' => ['oversize'],
            'unreviewed pregnancy override' => ['pregnancy'], 'fractional freshness' => ['fractional'],
            'negative freshness' => ['negative_days'],
        ];
    }

    #[DataProvider('malformed')]
    public function test_incomplete_or_ambiguous_input_is_rejected(string $case): void
    {
        $groups = self::sourceLists();
        $freshness = [];
        switch ($case) {
            case 'missing': unset($groups['diabetes']);
                break;
            case 'unknown': $groups['invented'] = [];
                break;
            case 'string': $groups['diabetes'] = ['12'];
                break;
            case 'duplicate': $groups['diabetes'] = [12, 12];
                break;
            case 'negative': $groups['diabetes'] = [-1];
                break;
            case 'oversize': $groups['diabetes'] = range(1, 101);
                break;
            case 'pregnancy': $freshness['pregnancy'] = 30;
                break;
            case 'fractional': $freshness['conditions'] = 30.5;
                break;
            case 'negative_days': $freshness['conditions'] = -1;
                break;
        }
        $this->expectException(InvalidArgumentException::class);
        (new WordPressArticleRecommendationMap)->plan($groups, $freshness);
    }
}
