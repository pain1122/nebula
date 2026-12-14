<?php

// Attended local load for the reviewed Sapiba Edu Farsi export.
use App\Models\Article;
use App\Models\ArticleTerm;
use App\Models\User;
use App\Services\AuditLogger;
use App\Services\Content\ArticleContent;
use App\Services\Content\ArticleDraftWrite;
use App\Services\Content\ArticleTaxonomyWrite;
use App\Services\Content\Import\ArticleImport;
use App\Services\Content\Import\ArticleImportCatalog;
use App\Services\Content\Import\ArticleImportPackage;
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Http\Request;
use Illuminate\Session\ArraySessionHandler;
use Illuminate\Session\Store;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;

const EDU_SOURCE = 'sapiba-edu-wordpress';
const EDU_PROFILE = 'sapiba-edu-farsi-remaining-2026-12-01.1';
const EDU_STAGE = '.local/wordpress-import/sapiba-edu-remaining-2026-12-01';

function eduRequire(bool $condition, string $message): void
{
    if (! $condition) {
        throw new RuntimeException($message);
    }
}

function eduOutput(array $result): void
{
    echo json_encode($result, JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR).PHP_EOL;
}

function eduRequest(User $actor): Closure
{
    $session = new Store('sapiba-edu-load', new ArraySessionHandler(15));
    $session->put('auth.password_confirmed_at', time());

    return function (string $path, array $body = []) use ($actor, $session): Request {
        $request = Request::create($path, $body === [] ? 'GET' : 'POST', [], [], [], [
            'CONTENT_TYPE' => 'application/json', 'REMOTE_ADDR' => '127.0.0.1', 'HTTP_USER_AGENT' => 'Sapiba Edu Farsi import',
        ], $body === [] ? null : json_encode($body, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR));
        $request->setUserResolver(fn () => $actor);
        $request->setLaravelSession($session);

        return $request;
    };
}

function eduRun(string $digest): ?object
{
    $run = DB::table('article_import_runs')->where('package_sha256', $digest)->first();
    eduRequire($run === null || ($run->source_instance === EDU_SOURCE && $run->profile_hash === hash('sha256', EDU_PROFILE)),
        'The Edu import receipt conflicts with this package.');

    return $run;
}

function eduTerms(array $packet, ?string $runId, ?Closure $makeRequest = null): array
{
    $snapshot = DB::table('article_terms as t')->join('article_term_versions as v', fn ($j) => $j
        ->on('v.term_id', '=', 't.id')->on('v.version', '=', 't.current_version'))
        ->leftJoin('article_terms as parent', 'parent.id', '=', 't.parent_id')
        ->whereIn('t.slug', array_column($packet['terms'], 'slug'))->get([
            't.id', 't.public_id', 't.slug', 't.kind', 't.is_active', 'v.labels', 'v.public_id as version_id', 'parent.public_id as parent_public_id',
        ])->keyBy(fn ($row) => $row->kind.':'.$row->slug);
    $created = $runId === null ? collect() : DB::table('article_import_bindings')->where('last_run_id', $runId)
        ->whereNotNull('term_id')->get()->keyBy(fn ($row) => $row->kind.':'.$row->source_id);
    $terms = [];
    foreach ($packet['terms'] as $term) {
        $parent = $term['parent_key'] === null ? null : $terms[$term['parent_key']]['id'];
        $row = $snapshot[$term['kind'].':'.$term['slug']] ?? null;
        $pin = $term['pinned'];
        $binding = $created[$term['kind'].':'.($term['source_id'] ?? 0)] ?? null;
        $message = 'Edu taxonomy differs at '.$term['key'].'.';
        if ($pin !== null || $binding !== null) {
            eduRequire($row !== null && $row->is_active && $row->parent_public_id === $parent
                && json_decode($row->labels, true, flags: JSON_THROW_ON_ERROR) === $term['labels'], $message);
            if ($pin !== null) {
                eduRequire($row->public_id === $pin['id'] && $row->version_id === $pin['version_id'], $message);
            } else {
                $target = app(ArticleImportCatalog::class)->target($term['kind'], (int) $row->id);
                eduRequire((int) $binding->term_id === (int) $row->id && $target['state_hash'] === $binding->target_state_hash, $message);
            }
            $terms[$term['key']] = ['id' => $row->public_id, 'kind' => $row->kind, 'version_id' => $row->version_id];
        } elseif ($makeRequest !== null) {
            eduRequire($row === null && $runId !== null, $message);
            $writer = app(ArticleTaxonomyWrite::class);
            $path = '/api/admin/article-taxonomies';
            $context = $writer->context($makeRequest($path.'/write-context'), null);
            $request = $makeRequest($path, [
                'expected_revision' => $context['revision'], 'confirmed' => true, 'kind' => $term['kind'],
                'slug' => $term['slug'], 'labels' => $term['labels'], 'parent_id' => $parent,
            ]);
            $saved = $writer->mutate($request, null, 'create');
            $model = ArticleTerm::query()->where('public_id', $saved['id'])->sole();
            eduRecord($request, $model, $runId, $term['kind'], $term['source_id'], ArticleImportPackage::hash($term), $term);
            $terms[$term['key']] = $saved;
        } else {
            eduRequire($row === null && $runId === null, $message);
            $terms[$term['key']] = ['id' => null, 'kind' => $term['kind'], 'version_id' => null];
        }
    }

    return $terms;
}

function eduRecord(Request $request, Article|ArticleTerm $model, string $runId, string $kind, int $sourceId, string $sourceHash,
    array $transform, array $holds = [], ?string $modified = null): void
{
    $item = ['kind' => $kind, 'source_id' => $sourceId, 'source_hash' => $sourceHash,
        'transform_hash' => ArticleImportPackage::hash($transform), 'source_modified_utc' => $modified, 'publication_holds' => $holds];
    $audit = app(AuditLogger::class)->log($request, $request->user(), 'admin.article_import.edu_created', $model, 'high',
        null, ['source_id' => $sourceId, 'kind' => $kind, 'id' => $model->public_id], batchId: $runId, reason: 'Reviewed Sapiba Edu Farsi import.');
    app(ArticleImport::class)->complete([
        'manifest' => ['source_instance' => EDU_SOURCE, 'profile_hash' => hash('sha256', EDU_PROFILE)],
        'item' => $item, 'item_hash' => ArticleImportPackage::hash($item),
    ], $runId, (int) $model->id, $audit);
}

function eduPrepared(array $post): array
{
    $translation = $post['draft']['translations']['fa'];
    $message = 'Native Farsi draft preparation differs at post '.$post['source_id'].'.';
    try {
        $expected = app(ArticleContent::class)->prepare(['translations' => ['fa' => $translation]])['translations'];
    } catch (ValidationException) {
        throw new RuntimeException($message);
    }
    $visible = fn (string $html) => preg_replace('/\s+/u', '', html_entity_decode(strip_tags($html), ENT_QUOTES | ENT_HTML5, 'UTF-8'));
    eduRequire($translation['title'] === $expected['fa']['title']
        && $visible($translation['body_html']) === $visible($expected['fa']['body_html']), $message);

    return $expected;
}

function eduPreflight(array $packet, string $digest, bool $checkText = false): array
{
    $run = eduRun($digest);
    $revision = (int) DB::table('article_catalog_state')->where('id', 1)->value('revision');
    eduRequire($run !== null || $revision === $packet['baseline_revision'], 'The local catalog moved since the reviewed Edu preview.');
    eduTerms($packet, $run?->id);
    $bound = DB::table('article_import_bindings as b')->join('articles as a', 'a.id', '=', 'b.article_id')
        ->join('article_versions as v', fn ($j) => $j->on('v.article_id', '=', 'a.id')->on('v.version', '=', 'a.working_version'))
        ->where('b.source_instance', EDU_SOURCE)->where('b.kind', 'post')->get([
            'b.source_id', 'b.last_run_id', 'b.publication_holds', 'b.source_hash', 'b.transform_hash',
            'a.id', 'a.public_id', 'a.slug', 'a.published_version', 'a.working_state', 'a.archived_at',
            'v.public_id as version_id', 'v.content_hash', 'b.target_content_hash',
        ])->keyBy('source_id');
    foreach ($packet['previews'] as $id => $pin) {
        $row = $bound[$id] ?? null;
        eduRequire($row !== null && $row->last_run_id === $packet['preview_run'] && $row->public_id === $pin['id']
            && $row->version_id === $pin['version_id'] && $row->published_version === null && $row->archived_at === null
            && json_decode($row->publication_holds, true, flags: JSON_THROW_ON_ERROR) !== [], 'An accepted Edu preview draft has changed.');
    }
    $occupied = DB::table('articles')->whereIn('slug', array_column(array_column($packet['posts'], 'draft'), 'slug'))->pluck('id', 'slug');
    $done = [];
    foreach ($packet['posts'] as $post) {
        $id = $post['source_id'];
        $slug = $post['draft']['slug'];
        $row = $bound[$id] ?? null;
        if ($row === null) {
            eduRequire(! isset($occupied[$slug]), 'Edu slug is occupied for post '.$id.'.');
        } else {
            eduRequire($row->last_run_id === $run?->id && $row->slug === $slug && $row->source_hash === $post['source_body_sha256']
                && $row->transform_hash === ArticleImportPackage::hash($post['draft']) && $row->archived_at === null
                && $row->working_state === 'draft' && $row->published_version === null && $row->target_content_hash === $row->content_hash
                && json_decode($row->publication_holds, true, flags: JSON_THROW_ON_ERROR) === $post['publication_holds'],
                'Existing Edu draft differs for post '.$id.'.');
            $done[$id] = ['id' => $row->public_id, 'version_id' => $row->version_id];
        }
        if ($checkText) {
            eduPrepared($post);
        }
    }
    eduRequire($bound->count() === count($packet['previews']) + count($done), 'Unexpected Edu article bindings exist.');

    return ['catalog_revision' => $revision, 'run' => $run?->id, 'drafts' => $done,
        'pending' => count($packet['posts']) - count($done), 'preview_drafts' => count($packet['previews']),
        'published' => DB::table('articles')->whereNotNull('published_version')->whereNull('archived_at')->count(),
        'jobs' => DB::table('jobs')->count(), 'recommendation_rules' => DB::table('recommendation_rules')->count()];
}

function eduSaveDraft(array $post, array $terms, string $runId, Closure $makeRequest): void
{
    $sourceId = $post['source_id'];
    $draft = $post['draft'];
    $refs = array_map(fn ($key) => array_intersect_key($terms[$key], ['id' => true, 'kind' => true]), $post['taxonomy_keys']);
    $writer = app(ArticleDraftWrite::class);
    $path = '/api/admin/articles';
    $context = $writer->context($makeRequest($path.'/write-context'), null);
    $request = $makeRequest($path, $draft + ['expected_revision' => $context['revision'], 'taxonomy' => $refs]);
    $stored = $writer->save($request, null);
    $expectedTerms = array_column(array_map(fn ($key) => $terms[$key], $post['taxonomy_keys']), 'version_id', 'id');
    $savedTerms = array_column($stored['working']['taxonomy'], 'version_id', 'id');
    ksort($expectedTerms);
    ksort($savedTerms);
    eduRequire($stored['working_state'] === 'draft' && $stored['published'] === null && $stored['slug'] === $draft['slug']
        && (array) $stored['working']['translations'] === eduPrepared($post) && $expectedTerms === $savedTerms,
        'Native Edu draft readback differs at post '.$sourceId.'.');
    $model = Article::query()->where('public_id', $stored['id'])->sole();
    eduRecord($request, $model, $runId, 'post', $sourceId, $post['source_body_sha256'], $draft, $post['publication_holds'], $post['modified_utc']);
    eduRequire(ArticleImport::publicationHeld((int) $model->id) === ($post['publication_holds'] !== []),
        'Native publication holds differ at post '.$sourceId.'.');
}

function eduApply(array $packet, string $digest, User $actor, ?int $limit = null): array
{
    eduRequire($actor->permitsAuthentication() && $actor->canAccessAdminPanel(), 'Use a local article administrator.');
    $request = eduRequest($actor);
    [$runId, $terms, $pending] = DB::transaction(function () use ($packet, $digest, $actor, $request) {
        $state = DB::table('article_catalog_state')->where('id', 1)->lockForUpdate()->sole();
        $position = eduPreflight($packet, $digest);
        $run = $position['run'];
        if ($run === null) {
            $run = (string) Str::uuid();
            $baseline = app(ArticleImportCatalog::class)->initialEntitiesHash();
            DB::table('article_import_runs')->insert([
                'id' => $run, 'package_sha256' => $digest, 'source_instance' => EDU_SOURCE, 'actor_user_id' => $actor->id,
                'initial_catalog_revision' => (int) $state->revision, 'profile_hash' => hash('sha256', EDU_PROFILE),
                'export_set_hash' => ArticleImportPackage::hash($packet['source_hashes']), 'plan_hash' => $digest,
                'initial_target_snapshot_hash' => $baseline, 'initial_entities_hash' => $baseline, 'created_at' => now('UTC'),
            ]);
        }

        $terms = eduTerms($packet, $run, $request);
        $pending = array_values(array_filter($packet['posts'], fn ($post) => ! isset($position['drafts'][$post['source_id']])));

        return [$run, $terms, $pending];
    });

    $created = 0;
    foreach (array_chunk($limit === null ? $pending : array_slice($pending, 0, $limit), 24) as $batch) {
        DB::transaction(function () use ($batch, $terms, $runId, $request) {
            DB::table('article_catalog_state')->where('id', 1)->lockForUpdate()->sole();
            $activeVersions = DB::table('article_terms as t')->join('article_term_versions as v', fn ($j) => $j
                ->on('v.term_id', '=', 't.id')->on('v.version', '=', 't.current_version'))
                ->where('t.is_active', true)->whereIn('t.public_id', array_column($terms, 'id'))->pluck('v.public_id as version_id', 't.public_id');
            foreach ($terms as $term) {
                eduRequire(($activeVersions[$term['id']] ?? null) === $term['version_id'], 'An Edu term changed between import batches.');
            }
            foreach ($batch as $post) {
                eduSaveDraft($post, $terms, $runId, $request);
            }
        });
        $created += count($batch);
        eduOutput(['created_this_pass' => $created, 'run' => $runId, 'remaining_this_pass' => count($pending) - $created]);
    }

    return ['created_this_pass' => $created] + eduPreflight($packet, $digest);
}

if (realpath($_SERVER['SCRIPT_FILENAME'] ?? '') !== __FILE__) {
    return;
}

try {
    $mode = $argv[1] ?? '';
    $digest = $argv[2] ?? '';
    $limit = $argv[3] ?? null;
    eduRequire(PHP_SAPI === 'cli' && posix_geteuid() === 33 && getcwd() === '/var/www'
        && in_array($mode, ['--check', '--apply'], true) && preg_match('/\A[0-9a-f]{64}\z/', $digest)
        && ($argc === 3 || ($argc === 4 && $mode === '--apply' && preg_match('/\A[1-9][0-9]?\z/', $limit))),
        'Use --check or --apply with the reviewed package SHA-256 inside the local app as UID 33.');
    $file = '/var/www/'.EDU_STAGE.'/package.json';
    eduRequire(is_file($file) && ! is_link($file) && filesize($file) <= 32 * 1024 * 1024, 'The prepared Edu package is missing.');
    $bytes = file_get_contents($file);
    eduRequire(is_string($bytes) && hash_equals($digest, hash('sha256', $bytes)), 'The Edu package digest differs.');
    $packet = json_decode($bytes, true, 24, JSON_THROW_ON_ERROR);
    unset($bytes);
    eduRequire($packet['source_instance'] === EDU_SOURCE && $packet['profile'] === EDU_PROFILE
        && count($packet['previews']) === 3 && count($packet['posts']) === 1433 && $packet['held'] === []
        && count($packet['terms']) === 118, 'Expected the reviewed Farsi Edu scope.');
    require '/var/www/vendor/autoload.php';
    $app = require '/var/www/bootstrap/app.php';
    $app->make(Kernel::class)->bootstrap();
    eduRequire($app->environment('local') && parse_url(config('app.url'), PHP_URL_HOST) === 'localhost'
        && config('database.default') === 'mysql' && config('database.connections.mysql.host') === 'db'
        && DB::connection()->getDatabaseName() === 'checkupino' && config('article_content.enabled') === true
        && ! config('article_content.import_pilot_package_sha256'), 'Expected the local Checkupino article database with the pilot selector clear.');
    if ($mode === '--check') {
        DB::statement('SET TRANSACTION READ ONLY');
        $result = DB::transaction(fn () => eduPreflight($packet, $digest, checkText: true));
    } else {
        require_once base_path('scripts/content/wordpress/apply-sapiba-recommendations.php');
        $result = eduApply($packet, $digest, sapibaRecommendationOperator(), $limit === null ? null : (int) $limit);
    }
    $result['committed_drafts'] = count($result['drafts']);
    unset($result['drafts']);
    eduOutput($result);
} catch (Throwable $error) {
    $message = match (true) {
        $error instanceof HttpExceptionInterface => 'Native Edu request returned '.$error->getStatusCode().'.',
        $error instanceof ValidationException => 'Native Edu validation failed for '.implode(', ', array_keys($error->errors())).'.',
        $error instanceof RuntimeException && ! $error instanceof PDOException => $error->getMessage(),
        default => 'The Edu load could not complete.',
    };
    fwrite(STDERR, $message.PHP_EOL);
    exit(1);
}
