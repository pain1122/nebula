<?php

// Read-only public-content metadata for a stabilization plan. No patients, credentials or bodies.
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Support\Facades\DB;

if (PHP_SAPI !== 'cli' || posix_geteuid() !== 33 || getcwd() !== '/var/www') {
    throw new RuntimeException('Expected the owned application CLI as UID33.');
}
require '/var/www/vendor/autoload.php';
$app = require '/var/www/bootstrap/app.php';
$app->make(Kernel::class)->bootstrap();
if (DB::connection()->getDriverName() !== 'mysql') {
    throw new RuntimeException('Expected existing application MySQL.');
}
DB::statement('SET TRANSACTION READ ONLY');
DB::beginTransaction();
try {
    $articles = DB::table('articles')->orderBy('id')->limit(1001)->get(['id', 'public_id', 'slug', 'working_version', 'published_version', 'working_state', 'archived_at']);
    $terms = DB::table('article_terms')->orderBy('id')->limit(1001)->get(['id', 'public_id', 'kind', 'slug', 'current_version', 'parent_id', 'is_active']);
    if ($articles->count() > 1000 || $terms->count() > 1000) {
        throw new RuntimeException('Catalog snapshot bound exceeded.');
    }
    $entities = [];
    foreach ($articles as $article) {
        $version = DB::table('article_versions')->where('article_id', $article->id)->where('version', $article->working_version)->first(['public_id', 'version', 'content_hash']);
        if ($version === null) {
            throw new RuntimeException('Incomplete current article version.');
        }
        $entities[] = ['kind' => 'post', 'target_id' => $article->public_id, 'slug' => $article->slug,
            'revision' => (int) $version->version, 'content_hash' => $version->content_hash,
            'working_state' => $article->working_state,
            'published_version' => $article->published_version === null ? null : (int) $article->published_version,
            'archived' => $article->archived_at !== null];
    }
    foreach ($terms as $term) {
        $version = DB::table('article_term_versions')->where('term_id', $term->id)->where('version', $term->current_version)->first(['labels', 'descriptions']);
        if ($version === null) {
            throw new RuntimeException('Incomplete current taxonomy version.');
        }
        $labels = json_decode($version->labels, true, 8, JSON_THROW_ON_ERROR);
        $descriptions = json_decode($version->descriptions ?? '{}', true, 8, JSON_THROW_ON_ERROR);
        ksort($labels);
        ksort($descriptions);
        $entities[] = ['kind' => $term->kind, 'target_id' => $term->public_id, 'slug' => $term->slug,
            'revision' => (int) $term->current_version,
            'content_hash' => hash('sha256', json_encode([$labels, $descriptions, $term->parent_id, (bool) $term->is_active], JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR)),
            'archived' => ! $term->is_active];
    }
    $jobs = DB::table('jobs')->orderBy('id')->limit(1001)->get()->all();
    if (count($jobs) > 1000) {
        throw new RuntimeException('Queue observation bound exceeded; no jobs were processed.');
    }
    $state = DB::table('article_catalog_state')->where('id', 1)->first(['revision']);
    if ($state === null) {
        throw new RuntimeException('Content catalog state unavailable.');
    }
    echo json_encode(['scope' => 'read_only_stabilization_catalog', 'checked_at_utc' => gmdate('c'),
        'catalog_revision' => (int) $state->revision, 'entities' => $entities,
        'entities_hash' => hash('sha256', json_encode($entities, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR)),
        'jobs_count' => count($jobs), 'jobs_hash' => hash('sha256', json_encode($jobs, JSON_THROW_ON_ERROR)),
        'patient_tables_read' => false, 'writes' => 0], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR), PHP_EOL;
} finally {
    DB::rollBack();
}
