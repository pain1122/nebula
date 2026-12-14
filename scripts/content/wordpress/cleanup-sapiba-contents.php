<?php

// Verify the cleanup against the accepted versions. Optionally export cleaned copies for editing.
use App\Services\Content\ArticleBodyPolicy;
use App\Services\Content\Import\SapibaArticlePresentation;
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Support\Facades\DB;

require __DIR__.'/../../../vendor/autoload.php';
$app = require __DIR__.'/../../../bootstrap/app.php';
$app->make(Kernel::class)->bootstrap();

$arguments = array_slice($argv, 1);
$output = $arguments[1] ?? null;
$exportRoot = realpath(base_path('.local/wordpress-import'));
if ($arguments !== [] && (count($arguments) !== 2 || $arguments[0] !== '--export'
    || $exportRoot === false || ! str_starts_with((realpath(dirname($output)) ?: '').DIRECTORY_SEPARATOR, $exportRoot.DIRECTORY_SEPARATOR)
    || pathinfo($output, PATHINFO_EXTENSION) !== 'json')) {
    throw new InvalidArgumentException('Use no arguments for verification, or --export with a new .json path inside .local/wordpress-import.');
}

$lookup = json_decode(file_get_contents(app_path('Services/Content/Import/sapiba-article-presentation.json')), true, flags: JSON_THROW_ON_ERROR);
$versionIds = array_column($lookup, 'version');
$matched = 0;
$removed = 0;
$changed = [];
DB::statement('SET TRANSACTION READ ONLY');
DB::transaction(function () use ($lookup, $versionIds, $output, &$matched, &$removed, &$changed) {
    DB::table('article_versions as v')->join('articles as a', 'a.id', '=', 'v.article_id')
        ->whereIn('v.public_id', $versionIds)
        ->select('v.id', 'v.public_id as version_id', 'v.version', 'v.content_hash', 'v.translations',
            'a.public_id as article_id', 'a.published_version', 'a.archived_at')
        ->chunkById(40, function ($rows) use ($lookup, $output, &$matched, &$removed, &$changed) {
            foreach ($rows as $row) {
                $source = $lookup[$row->article_id] ?? [];
                if (($source['version'] ?? null) !== $row->version_id) {
                    throw new RuntimeException('Accepted article and version identities differ.');
                }
                $matched++;
                $translations = json_decode($row->translations, true, flags: JSON_THROW_ON_ERROR);
                $body = $translations['fa']['body_html'];
                $clean = SapibaArticlePresentation::withoutLegacyContents($body, $count);
                if ($clean === $body) {
                    continue;
                }
                ArticleBodyPolicy::readable($clean);
                if (SapibaArticlePresentation::withoutLegacyContents($clean) !== $clean) {
                    throw new RuntimeException('Cleanup failed the repeated-run check.');
                }
                $removed += $count;
                $record = ['source_id' => $source['source'], 'article_id' => $row->article_id, 'version_id' => $row->version_id,
                    'content_hash' => $row->content_hash, 'published' => $row->archived_at === null && (int) $row->published_version === (int) $row->version,
                    'before' => hash('sha256', $body), 'after' => hash('sha256', $clean), 'removed' => $count];
                if ($output !== null) {
                    $translations['fa']['body_html'] = $clean;
                    $record['translations'] = $translations;
                }
                $changed[] = $record;
            }
        }, 'v.id', 'id');
});

if ($matched !== 796 || count($changed) !== 644 || $removed !== 1043) {
    throw new RuntimeException("Expected 796 accepted versions, 644 updates and 1,043 fragments. Found $matched versions, ".count($changed)." updates and $removed fragments.");
}
if ($output !== null) {
    $bytes = json_encode($changed, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR).PHP_EOL;
    $file = fopen($output, 'xb');
    if ($file === false || fwrite($file, $bytes) !== strlen($bytes)) {
        throw new RuntimeException('Could not save cleaned copies to disk.');
    }
    fclose($file);
}
echo json_encode(['versions_verified' => $matched, 'bodies_cleaned' => count($changed), 'fragments_removed' => $removed,
    'currently_published' => count(array_filter($changed, fn ($row) => $row['published'])), 'export' => $output, 'database_writes' => 0], JSON_THROW_ON_ERROR).PHP_EOL;
