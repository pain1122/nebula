<?php

// Pure preparation and stored reads using the existing article contract.
use App\Services\Content\ArticleContent;
use App\Services\Content\ArticleRichText;
use App\Services\QuestionnaireRichTextSanitizer;

if (PHP_SAPI !== 'cli' || posix_geteuid() !== 33 || getcwd() !== '/var/www') {
    throw new RuntimeException('Expected the existing app CLI as UID33.');
}
require '/var/www/vendor/autoload.php';

$limit = 2 * 1024 * 1024;
$input = file_get_contents('php://stdin', false, null, 0, $limit + 1);
if ($input === false || strlen($input) > $limit) {
    throw new RuntimeException('Expected bounded sample input.');
}
$samples = json_decode($input, true, 12, JSON_THROW_ON_ERROR);
if (! is_array($samples) || array_column($samples, 'source_id') !== [20951, 22519, 22748, 24535, 26514, 29446]) {
    throw new RuntimeException('Expected the six recorded body specimens.');
}

$service = new ArticleContent(new QuestionnaireRichTextSanitizer);
$sanitizer = new ArticleRichText;
$rows = [];
foreach ($samples as $sample) {
    $input = ['translations' => ['fa' => ['title' => $sample['title'], 'body_html' => $sample['body_html'], 'seo' => []]]];
    $prepared = $service->prepare($input, 2);
    $stored = $service->prepare(['translations' => $prepared['translations']], 2, true, true);
    $html = $prepared['translations']['fa']['body_html'];
    $hash = $service->hash($prepared);
    if (array_keys($prepared['translations']) !== ['fa'] || $service->publishableLanguages($prepared) !== ['fa']
        || $service->hash($stored) !== $hash || $sanitizer->sanitize($html, []) !== $html) {
        throw new RuntimeException('Prepared article or stored-read contract differs.');
    }
    $rows[] = ['source_id' => $sample['source_id'], 'title' => $prepared['translations']['fa']['title'], 'body_html' => $html,
        'content_hash' => $hash, 'stored_read_hash_preserved' => true];
}
echo json_encode($rows, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR), PHP_EOL;
