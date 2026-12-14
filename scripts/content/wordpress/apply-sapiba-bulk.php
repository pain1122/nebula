<?php

// Attended, one-off Sapiba import in the existing local application. No HTTP bulk endpoint.
use App\Models\User;
use App\Services\Content\ArticleContent;
use App\Services\Content\ArticleDraftWrite;
use App\Services\Content\ArticleEditorial;
use App\Services\Content\ArticleTaxonomyWrite;
use App\Services\Content\Import\ArticleImportCatalog;
use App\Services\Content\Import\ArticleImportPackage;
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Http\Request;
use Illuminate\Session\ArraySessionHandler;
use Illuminate\Session\Store;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;

function expectSapiba(bool $condition, string $message): void
{
    if (! $condition) {
        throw new RuntimeException($message);
    }
}

function sapibaOutput(array $row): void
{
    echo json_encode($row, JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR), PHP_EOL;
}

function sapibaReadOnly(callable $read): mixed
{
    DB::statement('SET TRANSACTION READ ONLY');

    return DB::transaction($read);
}

function sapibaShape(string $html): array
{
    $document = new DOMDocument('1.0', 'UTF-8');
    $document->loadHTML('<?xml encoding="UTF-8"><body>'.$html.'</body>', LIBXML_NONET | LIBXML_NOERROR | LIBXML_NOWARNING);
    $body = $document->getElementsByTagName('body')->item(0);
    $text = fn (DOMNode $node) => preg_replace('/\s+/u', '', $node->textContent);
    $links = [];
    foreach ($body->getElementsByTagName('a') as $link) {
        if ($link->hasAttribute('href')) {
            $links[] = [$link->getAttribute('href'), $text($link)];
        }
    }

    return [$text($body), $links];
}

function sapibaRequest(User $actor, Store $session, string $path, array $body = [], array $query = []): Request
{
    $method = $body === [] ? 'GET' : 'POST';
    $request = Request::create($path, $method, $query, [], [], ['HTTP_ACCEPT' => 'application/json',
        'CONTENT_TYPE' => 'application/json', 'REMOTE_ADDR' => '127.0.0.1', 'HTTP_USER_AGENT' => 'Sapiba attended import'],
        $body === [] ? null : json_encode($body, JSON_THROW_ON_ERROR));
    $request->setUserResolver(fn () => $actor);
    $request->setLaravelSession($session);

    return $request;
}

function sapibaAuthenticate(User $actor): Store
{
    expectSapiba(stream_isatty(STDIN), 'Use Docker exec --interactive --tty for the password prompt.');
    fwrite(STDERR, 'Password for the admin who approved this package: ');
    system('stty -echo', $status);
    expectSapiba($status === 0, 'Could not hide terminal input.');
    try {
        $entered = fgets(STDIN, 4096);
    } finally {
        system('stty echo');
        fwrite(STDERR, PHP_EOL);
    }
    expectSapiba(is_string($entered) && Hash::check(rtrim($entered, "\r\n"), $actor->getAuthPassword()), 'Password confirmation failed.');
    unset($entered);
    Auth::guard('web')->setUser($actor);
    $session = new Store('sapiba-attended-import', new ArraySessionHandler(15));
    $session->put('auth.password_confirmed_at', time());

    return $session;
}

function sapibaCatalog(array $manifest, string $digest, ArticleImportCatalog $catalog): array
{
    $revision = (int) DB::table('article_catalog_state')->where('id', 1)->sole()->revision;
    $run = DB::table('article_import_runs')->where('package_sha256', $digest)->first();
    $completed = $run === null ? 0 : DB::table('article_import_items')->where('run_id', $run->id)->count();
    expectSapiba($revision === $manifest['initial_catalog_revision'] + $completed, 'Catalog changed outside this import.');
    if ($run === null) {
        expectSapiba(hash_equals($manifest['initial_entities_hash'], $catalog->initialEntitiesHash()), 'Prepared catalog fingerprint differs.');
    }
    foreach ($manifest['pinned_terms'] as $key => $expected) {
        $sourceId = (int) substr($key, strrpos($key, ':') + 1);
        $termId = DB::table('article_import_bindings')->where('source_instance', $manifest['source_instance'])
            ->where('kind', 'category')->where('source_id', $sourceId)->value('term_id');
        expectSapiba($termId !== null && $catalog->target('category', (int) $termId) === $expected, 'A category from the pilot changed.');
    }

    return ['revision' => $revision, 'completed' => $completed, 'run' => $run?->id];
}

function sapibaBackup(string $path, array $manifest, string $digest, array $position): void
{
    if (is_file($path) && ! is_link($path)) {
        expectSapiba(filesize($path) <= 8 * 1024 * 1024, 'Saved rollback snapshot exceeds its byte bound.');
        $saved = json_decode(file_get_contents($path), true, 32, JSON_THROW_ON_ERROR);
        expectSapiba(($saved['package'] ?? null) === $digest && ($saved['revision'] ?? null) === $manifest['initial_catalog_revision'],
            'The rollback snapshot belongs to a different import.');

        return;
    }
    expectSapiba($position['run'] === null, 'The initial rollback snapshot is missing.');
    $tables = ['article_catalog_state', 'articles', 'article_versions', 'article_terms', 'article_term_versions',
        'article_version_terms', 'article_import_runs', 'article_import_bindings', 'article_import_items'];
    $backup = ['package' => $digest, 'revision' => $position['revision'], 'tables' => []];
    foreach ($tables as $table) {
        $rows = DB::table($table)->limit(10001)->get();
        expectSapiba($rows->count() <= 10000, 'Rollback snapshot exceeds its row bound.');
        $backup['tables'][$table] = $rows;
    }
    $bytes = json_encode($backup, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR)."\n";
    expectSapiba(strlen($bytes) <= 8 * 1024 * 1024, 'Rollback snapshot exceeds its byte bound.');
    umask(0077);
    $file = fopen($path, 'xb');
    expectSapiba($file !== false, 'Could not create a private rollback snapshot.');
    try {
        expectSapiba(fwrite($file, $bytes) === strlen($bytes) && fflush($file) && fsync($file), 'Could not save the rollback snapshot.');
    } finally {
        fclose($file);
    }
    sapibaOutput(['rollback_snapshot' => basename($path), 'sha256' => hash('sha256', $bytes)]);
}

function sapibaArchive(array $manifest, string $digest, User $actor, Store $session, ArticleImportCatalog $catalog): void
{
    $run = DB::table('article_import_runs')->where('package_sha256', $digest)->where('actor_user_id', $actor->id)->sole();
    $editorial = app(ArticleEditorial::class);
    $taxonomy = app(ArticleTaxonomyWrite::class);
    foreach (array_reverse($manifest['items']) as $item) {
        $post = $item['kind'] === 'post';
        $outcome = DB::transaction(function () use ($item, $post, $run, $actor, $session, $catalog, $editorial, $taxonomy, $manifest) {
            DB::table('article_catalog_state')->where('id', 1)->lockForUpdate()->sole();
            $binding = DB::table('article_import_bindings')->where(['last_run_id' => $run->id,
                'source_instance' => $manifest['source_instance'], 'kind' => $item['kind'], 'source_id' => $item['source_id']])->first();
            if ($binding === null) {
                return 'not_created';
            }
            $id = (int) ($post ? $binding->article_id : $binding->term_id);
            $current = DB::table($post ? 'articles' : 'article_terms')->find($id);
            $target = $catalog->target($item['kind'], $id);
            if ($post ? $current->archived_at !== null : ! $current->is_active) {
                return 'already_archived_or_retired';
            }
            if ($target['state_hash'] !== $binding->target_state_hash) {
                return 'kept_local_changes';
            }
            if (! $post && (DB::table('article_version_terms as v')->join('article_versions as w', 'w.id', '=', 'v.article_version_id')
                ->join('articles as a', 'a.id', '=', 'w.article_id')->where('v.term_id', $id)->whereNull('a.archived_at')->exists()
                || DB::table('article_terms')->where('parent_id', $id)->where('is_active', true)->exists())) {
                return 'kept_in_use';
            }
            $native = $target['public_id'];
            $reason = 'Rollback of the attended Sapiba bulk import.';
            if ($post) {
                $path = '/api/admin/articles/'.$native;
                $context = $editorial->context(sapibaRequest($actor, $session, $path.'/action-context', query: ['action' => 'archive']), $native);
                $editorial->act(sapibaRequest($actor, $session, $path.'/actions', ['action' => 'archive',
                    'expected_revision' => $context['revision'], 'expected_version' => $target['version'], 'expected_hash' => $target['content_hash'],
                    'reason' => $reason, 'confirmed' => true]), $native);
            } else {
                $path = '/api/admin/article-taxonomies/'.$native;
                $context = $taxonomy->context(sapibaRequest($actor, $session, $path.'/write-context'), $native);
                $taxonomy->mutate(sapibaRequest($actor, $session, $path.'/actions', ['action' => 'retire',
                    'expected_revision' => $context['revision'], 'reason' => $reason, 'confirmed' => true]), $native, 'retire');
            }

            return $post ? 'archived' : 'retired';
        });
        if ($outcome !== 'not_created') {
            sapibaOutput(['source_key' => $item['source_key'], 'rollback' => $outcome]);
        }
    }
}

$currentItem = null;
try {
    expectSapiba(PHP_SAPI === 'cli' && posix_geteuid() === 33 && getcwd() === '/var/www', 'Run as UID33 in the owned app container.');
    expectSapiba(in_array($argc, [4, 5], true) && in_array($argv[1], ['--check', '--apply', '--archive-imported'], true),
        'Usage: apply-sapiba-bulk.php --check|--apply|--archive-imported PACKAGE SHA256 [new-item-limit]');
    [$mode, $input, $digest] = array_slice($argv, 1, 3);
    $limit = $argv[4] ?? null;
    expectSapiba($limit === null || ($mode === '--apply' && preg_match('/\A[1-9][0-9]{0,2}\z/', $limit)), 'Invalid apply limit.');
    $root = realpath('/var/www/.local/wordpress-import');
    $file = realpath($input);
    expectSapiba($root !== false && $file !== false && dirname(dirname($file)) === $root && basename($file) === 'bulk.json'
        && is_file($file) && ! is_link($input) && filesize($file) <= 32 * 1024 * 1024, 'Select a prepared private bulk.json.');
    $bytes = file_get_contents($file);
    expectSapiba(is_string($bytes) && hash_equals(hash('sha256', $bytes), $digest), 'Package SHA-256 differs.');
    $manifest = json_decode($bytes, true, 32, JSON_THROW_ON_ERROR);
    unset($bytes);
    require '/var/www/vendor/autoload.php';
    $app = require '/var/www/bootstrap/app.php';
    $app->make(Kernel::class)->bootstrap();
    expectSapiba(DB::connection()->getDriverName() === 'mysql' && DB::connection()->getDatabaseName() === 'checkupino'
        && config('article_content.enabled') === true && ! config('article_content.import_pilot_package_sha256'),
        'Expected the existing local article database with the pilot selector clear.');
    $package = ArticleImportPackage::forConsole($manifest, $digest);
    $app->instance(ArticleImportPackage::class, $package);
    $actor = User::query()->where('public_id', $manifest['actor_public_id'])->sole();
    expectSapiba($actor->permitsAuthentication() && $actor->canAccessAdminPanel(), 'The approved admin is unavailable.');
    $catalog = app(ArticleImportCatalog::class);
    if ($mode === '--archive-imported') {
        sapibaArchive($manifest, $digest, $actor, sapibaAuthenticate($actor), $catalog);
        exit(0);
    }
    $position = sapibaReadOnly(function () use ($manifest, $digest, $catalog, $file) {
        $position = sapibaCatalog($manifest, $digest, $catalog);
        sapibaBackup(dirname($file).'/rollback-before.json', $manifest, $digest, $position);

        return $position;
    });
    $content = app(ArticleContent::class);
    foreach ($manifest['items'] as $item) {
        $currentItem = $item['source_key'];
        if ($item['kind'] !== 'post') {
            continue;
        }
        $draft = $item['draft'];
        $native = $content->prepare(array_intersect_key($draft, array_flip(['translations', 'source_links', 'health_references'])));
        $before = $draft['translations']['fa'];
        $after = $native['translations']['fa'];
        expectSapiba($after['title'] === trim($before['title']) && $after['summary'] === trim($before['summary'])
            && sapibaShape($before['body_html']) === sapibaShape($after['body_html']), 'Native preparation changed the title, summary, visible body or links.');
    }
    sapibaOutput(['preflight' => 'passed', 'items' => count($manifest['items'])] + $position);
    if ($mode === '--check') {
        exit(0);
    }
    $session = sapibaAuthenticate($actor);
    $drafts = app(ArticleDraftWrite::class);
    $taxonomy = app(ArticleTaxonomyWrite::class);
    $created = 0;
    foreach ($manifest['items'] as $item) {
        $currentItem = $item['source_key'];
        $post = $item['kind'] === 'post';
        $path = '/api/admin/'.($post ? 'articles' : 'article-taxonomies');
        $reference = ['package_sha256' => $digest, 'source_key' => $currentItem];
        $contextRequest = sapibaRequest($actor, $session, $path.'/write-context', query: $reference);
        $context = $post ? $drafts->context($contextRequest, null) : $taxonomy->context($contextRequest, null);
        $status = $context['import'];
        if ($status['outcome'] === 'applied') {
            continue;
        }
        expectSapiba($status['eligible'] === true, 'Import stopped: '.$status['reason']);
        $request = sapibaRequest($actor, $session, $path, ['expected_revision' => $context['revision'],
            'reason' => 'Authorized Sapiba WordPress bulk draft import.', 'confirmed' => true, 'import' => $reference]);
        $saved = $post ? $drafts->save($request, null) : $taxonomy->mutate($request, null, 'create');
        expectSapiba($saved['import']['outcome'] === 'applied', 'The native writer did not return a committed import.');
        $created++;
        sapibaOutput(['source_key' => $currentItem, 'run_id' => $saved['import']['run_id']] + $saved['import']['target']);
        if ($limit !== null && $created >= (int) $limit) {
            break;
        }
    }
    sapibaOutput(['created_this_pass' => $created, 'progress' => sapibaReadOnly(fn () => sapibaCatalog($manifest, $digest, $catalog))]);
} catch (Throwable $error) {
    $message = $error instanceof HttpExceptionInterface ? 'HTTP '.$error->getStatusCode()
        : ($error instanceof RuntimeException ? $error->getMessage() : get_class($error));
    fwrite(STDERR, json_encode(['stopped_at' => $currentItem, 'error' => $message], JSON_THROW_ON_ERROR).PHP_EOL);
    exit(1);
}
