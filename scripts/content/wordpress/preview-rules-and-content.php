<?php

// Pure CLI review runner. Input is normalized content JSON, never WordPress SQL/PHP.
if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}
require dirname(__DIR__, 3).'/vendor/autoload.php';

use App\Services\Content\Import\WordPressArticleRecommendationMap;
use App\Services\Content\Import\WordPressTextPreview;
use App\Services\Recommendations\PredicateOutcome;
use App\Services\Recommendations\RuleCondition;
use App\Services\Recommendations\RulePredicateEvaluator;
use App\Services\Recommendations\SyntheticRecommendationCases;

if ($argc !== 3 || ! is_file($argv[1]) || filesize($argv[1]) > 8 * 1024 * 1024 || file_exists($argv[2])) {
    throw new RuntimeException('Expected bounded local input JSON and a new output path.');
}
$input = json_decode(file_get_contents($argv[1]), true, 32, JSON_THROW_ON_ERROR);
if (($input['purpose'] ?? null) !== 'private_wordpress_rule_content_dry_run' || count($input['articles'] ?? []) > 50) {
    throw new RuntimeException('Invalid normalized preview package.');
}
$mapper = new WordPressArticleRecommendationMap;
$mappingVersion = $input['mapping_version'] ?? WordPressArticleRecommendationMap::VERSION;
$sourcePlan = $mapper->plan($input['groups'], version: $mappingVersion);
$useConfirmation = $mappingVersion === WordPressArticleRecommendationMap::CONFIRMATION_VERSION;
// Explicit invented freshness for SOFTWARE EXAMPLES ONLY, not an imported clinical policy.
$fixturePlan = $useConfirmation ? $sourcePlan
    : $mapper->plan($input['groups'], array_fill_keys(['conditions', 'smoking', 'alcohol', 'low_activity', 'stress', 'family_history', 'gender'], 30), $mappingVersion);
$instant = new DateTimeImmutable('2026-11-19T12:00:00+03:30');
$scenarios = [];
foreach (['female_no_conditions', 'female_diabetes', 'male_low_activity', 'female_all', 'male_all', 'missing', 'unknown', 'stale_female_all'] as $case) {
    $health = SyntheticRecommendationCases::projection(in_array($case, ['missing', 'unknown'], true) ? $case : 'recent', $instant);
    if (! in_array($case, ['missing', 'unknown'], true)) {
        $health['provenance']['gender']['value'] = str_starts_with($case, 'male') ? 'male' : 'female';
        $health['provenance']['low_activity']['value'] = $case === 'male_low_activity' || str_contains($case, '_all') ? 'yes' : 'no';
        if ($case === 'female_diabetes' || str_contains($case, '_all')) {
            $health['provenance']['conditions']['value'] = ['status' => 'yes', 'codes' => $case === 'female_diabetes'
                ? ['condition.diabetes'] : ['condition.hypertension', 'condition.diabetes', 'condition.hyperlipidemia']];
        }
        if (str_contains($case, '_all')) {
            foreach (['smoking', 'alcohol', 'low_activity', 'stress', 'family_history'] as $field) {
                $health['provenance'][$field]['value'] = 'yes';
            }
            if ($useConfirmation) {
                $health['provenance']['pregnancy'] = $health['provenance']['smoking'];
            }
        }
        if ($case === 'stale_female_all') {
            foreach ($health['provenance'] as &$fact) {
                $fact['asserted_at'] = $instant->modify('-31 days')->format(DATE_ATOM);
            }
            unset($fact);
        }
    }
    $selected = [];
    $outcomes = [];
    foreach ($fixturePlan['groups'] as $group) {
        $outcome = $group['definition'] === null ? $group['status']
            : (new RulePredicateEvaluator)->evaluate(RuleCondition::fromArray($group['definition']), $health, $instant, $useConfirmation && $case !== 'stale_female_all')->value;
        $outcomes[$group['source_group']] = $outcome;
        if ($outcome === PredicateOutcome::Match->value) {
            foreach ($group['source_article_ids'] as $id) {
                $selected[$id][] = $group['source_group'];
            }
        }
    }
    ksort($selected, SORT_NUMERIC);
    $scenarios[] = ['case' => $case, 'source_article_ids' => array_keys($selected), 'reasons' => (object) $selected, 'outcomes' => $outcomes];
}
$articles = [];
foreach ($input['articles'] as $article) {
    $articles[] = ['source_id' => $article['id'], 'source_slug' => $article['source_slug'],
        'source_shape_text_retained' => $article['text_retained'],
        'unresolved_shortcodes' => $article['unresolved_shortcodes'],
        ...(new WordPressTextPreview)->prepare($article['title'], $article['html'], 'fa')];
}
$result = ['scope' => 'private_software_preview_no_activation_no_persistence', 'source_plan' => $sourcePlan,
    'scenario_freshness' => $useConfirmation ? 'synthetic_confirmation_for_software_tests_only' : 'invented_30_days_for_software_tests_only',
    'scenarios' => $scenarios, 'articles' => $articles];
$json = json_encode($result, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
$output = fopen($argv[2], 'xb');
if ($output === false || fwrite($output, $json) !== strlen($json)) {
    throw new RuntimeException('Cannot create exclusive preview output.');
}
fclose($output);
echo json_encode(['articles' => count($articles), 'scenarios' => count($scenarios), 'source_statuses' => array_count_values(array_column($sourcePlan['groups'], 'status')),
    'within_current_writer_bounds' => count(array_filter($articles, fn ($article) => $article['fits_current_writer_bounds']))]), PHP_EOL;
