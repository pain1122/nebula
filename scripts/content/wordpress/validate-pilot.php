<?php

// Pure content/evaluator contracts only: no Laravel bootstrap, database or remote media.
if (PHP_SAPI !== 'cli' || posix_geteuid() !== 33 || getcwd() !== '/tool') {
    throw new RuntimeException('Expected isolated UID33 CLI.');
}
require '/tool/vendor/autoload.php';

use App\Services\Content\ArticleBodyPolicy;
use App\Services\Content\ArticleContent;
use App\Services\Content\ArticleRichText;
use App\Services\QuestionnaireRichTextSanitizer;

function boundedJson(string $file): array
{
    if (! is_file($file) || filesize($file) > 16 * 1024 * 1024) {
        throw new RuntimeException('Missing/oversized contract input.');
    }

    return json_decode(file_get_contents($file), true, 64, JSON_THROW_ON_ERROR);
}

$plan = boundedJson('/plan.json');
if (($plan['scope'] ?? null) !== 'eleven_article_stabilization_dry_run_no_apply' || ($plan['writes'] ?? null) !== 0) {
    throw new RuntimeException('Expected stabilization plan only.');
}
$articles = array_values(array_filter($plan['records'], fn ($row) => $row['kind'] === 'post'));
if (count($articles) !== 11) {
    throw new RuntimeException('Expected exactly eleven pilot articles.');
}
$service = new ArticleContent(new QuestionnaireRichTextSanitizer);
$rows = [];
$visible = fn (string $html) => preg_replace('/\s+/u', '', html_entity_decode(strip_tags($html), ENT_QUOTES | ENT_HTML5, 'UTF-8'));
foreach ($articles as $source) {
    $prepared = $service->prepare(array_intersect_key($source['draft'], array_flip(['translations', 'health_references', 'source_links'])), 2);
    $stored = $service->prepare(['translations' => $prepared['translations']], 2, true, true);
    $html = $prepared['translations']['fa']['body_html'];
    if ($service->hash($prepared) !== $service->hash($stored)
        || (new ArticleRichText)->sanitize($html, []) !== $html
        || ! $source['text_retained']
        || $visible($html) !== $visible($source['draft']['translations']['fa']['body_html'])
        || array_keys($prepared['translations']) !== ['fa']) {
        throw new RuntimeException('Article text, sanitizer, language or stored-read contract differs.');
    }
    $rows[] = ['source_id' => $source['source_id'], 'title' => $prepared['translations']['fa']['title'], 'body_html' => $html,
        'utf16_units' => strlen(mb_convert_encoding($html, 'UTF-16LE', 'UTF-8')) / 2, 'utf8_bytes' => strlen($html),
        'content_hash' => $service->hash($prepared), 'stored_read_hash_preserved' => true, 'visible_text_retained' => true,
        'publication_holds' => $source['publication_holds']];
}
$recommendations = boundedJson('/out/recommendations.json');
$expected = [
    'female_no_conditions' => [22204, 23839],
    'female_diabetes' => [20634, 22204, 23839],
    'male_low_activity' => [21220, 22832, 23799],
    'female_all' => [20295, 20634, 20743, 21162, 21220, 21323, 22204, 22832, 23839],
    'male_all' => [20295, 20634, 20743, 21162, 21220, 21323, 22832, 23799],
    'missing' => [], 'unknown' => [], 'stale_female_all' => [],
];
$actual = array_column($recommendations['scenarios'], 'source_article_ids', 'case');
if ($actual !== $expected || ($recommendations['source_plan']['activation_eligible'] ?? true)) {
    throw new RuntimeException('Exact recommendation selections or activation hold differ.');
}
$statuses = array_count_values(array_column($recommendations['source_plan']['groups'], 'status'));
if (($statuses['needs_freshness'] ?? 0) !== 6 || ($statuses['unsupported_fact'] ?? 0) !== 1 || ($statuses['empty'] ?? 0) !== 2) {
    throw new RuntimeException('Recommendation gaps were not preserved.');
}
$result = ['scope' => 'ordinary_article_contract_and_software_recommendations_no_apply',
    'limits' => $service->bodyLimits(), 'render_limits' => ['units' => ArticleBodyPolicy::RENDER_UTF16_UNITS, 'bytes' => ArticleBodyPolicy::RENDER_UTF8_BYTES],
    'articles' => $rows, 'recommendation_cases' => count($actual), 'source_rule_statuses' => $statuses,
    'database_bootstrap' => false, 'live_health_read' => false, 'media_admission' => false, 'activation' => false, 'writes' => 0];
$json = json_encode($result, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
$output = fopen('/out/article-contract.json', 'xb');
if ($output === false || fwrite($output, $json) !== strlen($json)) {
    throw new RuntimeException('Exclusive contract output failed.');
}
fclose($output);
echo json_encode(['ordinary_articles' => count($rows), 'exact_recommendation_cases' => count($actual), 'source_statuses' => $statuses, 'writes' => 0]), PHP_EOL;
