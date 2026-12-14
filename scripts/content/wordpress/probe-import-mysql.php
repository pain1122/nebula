<?php

// Disposable MySQL acceptance. Synthetic data through ordinary writer and reader services.
use App\Models\User;
use App\Services\Content\ArticleAdministrationRead;
use App\Services\Content\ArticleBodyPolicy;
use App\Services\Content\ArticleContent;
use App\Services\Content\ArticleDraftWrite;
use App\Services\Content\ArticleDuePublisher;
use App\Services\Content\ArticleEditorial;
use App\Services\Content\ArticlePublicationSchedules;
use App\Services\Content\ArticleSnapshots;
use App\Services\Content\ArticleTaxonomyWrite;
use App\Services\Content\Import\ArticleImport;
use App\Services\Content\Import\ArticleImportCatalog;
use App\Services\Content\PatientArticleRead;
use App\Services\QuestionnaireRichTextSanitizer;
use Database\Seeders\RolesSeeder;
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Database\QueryException;
use Illuminate\Http\Request;
use Illuminate\Session\ArraySessionHandler;
use Illuminate\Session\Store;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;
use Symfony\Component\Process\Process;

final class ImportMysqlAssertion extends RuntimeException {}

const IMPORT_MYSQL_ROOT = '/tmp/checkupino-wordpress-import-mysql';
const IMPORT_MYSQL_DB = 'checkupino_wordpress_import_acceptance';
const IMPORT_MYSQL_SOURCE = 'sapiba-profile-wordpress';
const IMPORT_MYSQL_TABLES = ['article_import_runs', 'article_import_bindings', 'article_import_items'];
const IMPORT_MYSQL_ARTICLES = '/api/admin/articles';
const IMPORT_MYSQL_TERMS = '/api/admin/article-taxonomies';

function importAssert(bool $check, string $message): void
{
    if (! $check) {
        throw new ImportMysqlAssertion($message);
    }
}

$stage = 'guard';
$failure = function (Throwable $error) use (&$stage): void {
    fwrite(STDERR, json_encode(['wordpress_import_failure' => true, 'stage' => $stage,
        'error_class' => $error::class, 'source_line' => $error->getLine(),
        'mysql_code' => $error instanceof QueryException ? ($error->errorInfo[1] ?? null) : null,
        'assertion' => $error instanceof ImportMysqlAssertion ? $error->getMessage() : null], JSON_THROW_ON_ERROR)."\n");
    exit(1);
};
set_exception_handler($failure);
$mode = $argv[1] ?? '';
importAssert(PHP_SAPI === 'cli' && posix_geteuid() === 33 && getcwd() === '/var/www'
    && in_array($mode, ['parent', 'child'], true) && getenv('CHECKUPINO_WORDPRESS_IMPORT_MYSQL') === 'true'
    && getenv('APP_ENV') === 'testing' && getenv('DB_CONNECTION') === 'mysql'
    && getenv('DB_HOST') === 'wordpress-import-acceptance-db' && getenv('DB_PORT') === '3306'
    && getenv('DB_DATABASE') === IMPORT_MYSQL_DB && getenv('DB_USERNAME') === 'wordpress_import_acceptance'
    && preg_match('/\A[a-f0-9]{32}\z/', (string) getenv('DB_PASSWORD')) === 1 && ! getenv('DB_URL') && ! getenv('DB_SOCKET')
    && getenv('LARAVEL_STORAGE_PATH') === IMPORT_MYSQL_ROOT && getenv('APP_CONFIG_CACHE') === IMPORT_MYSQL_ROOT.'/config.php'
    && getenv('APP_ROUTES_CACHE') === IMPORT_MYSQL_ROOT.'/routes.php' && getenv('MEDICAL_SCAN_ENABLED') === 'false',
    'Exact disposable configuration required before boot.');
umask(0077);
if ($mode === 'parent') {
    importAssert(count($argv) === 2 && ! file_exists(IMPORT_MYSQL_ROOT), 'Fresh isolated storage required.');
    foreach (['framework/cache', 'framework/sessions', 'framework/views', 'logs', 'app/private/article-import/approved'] as $directory) {
        mkdir(IMPORT_MYSQL_ROOT.'/'.$directory, 0700, true);
    }
    file_put_contents(IMPORT_MYSQL_ROOT.'/empty.environment', '');
}
importAssert(is_dir(IMPORT_MYSQL_ROOT) && fileowner(IMPORT_MYSQL_ROOT) === 33
    && is_file(IMPORT_MYSQL_ROOT.'/empty.environment') && filesize(IMPORT_MYSQL_ROOT.'/empty.environment') === 0
    && ! file_exists(IMPORT_MYSQL_ROOT.'/config.php') && ! file_exists(IMPORT_MYSQL_ROOT.'/routes.php'), 'Clean temporary app configuration required.');

require '/var/www/vendor/autoload.php';
$app = require '/var/www/bootstrap/app.php';
$app->useEnvironmentPath(IMPORT_MYSQL_ROOT)->loadEnvironmentFrom('empty.environment');
$app->make(Kernel::class)->bootstrap();
set_exception_handler($failure);
importAssert(config('database.default') === 'mysql'
    && config('database.connections.mysql.host') === 'wordpress-import-acceptance-db'
    && config('database.connections.mysql.database') === IMPORT_MYSQL_DB && ! config('database.connections.mysql.url')
    && config('cache.default') === 'array' && config('session.driver') === 'array' && ! config('medical.scanner.enabled')
    && DB::selectOne('SELECT DATABASE() AS db')->db === IMPORT_MYSQL_DB, 'Effective MySQL isolation guard failed.');
DB::statement('SET SESSION innodb_lock_wait_timeout = 12');
config(['article_content.enabled' => true, 'article_content.presentation_enabled' => true,
    'article_content.scheduling_enabled' => true, 'article_content.publisher_enabled' => true]);

function importRequest(User $actor, string $url, string $method = 'GET', array $data = []): Request
{
    $request = Request::create($url, $method, $method === 'GET' ? $data : [], [], [],
        ['CONTENT_TYPE' => 'application/json'], $method === 'GET' ? null : json_encode($data, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR));
    $session = new Store('wordpress-mysql-probe', new ArraySessionHandler(120));
    $session->start();
    $session->put('auth.password_confirmed_at', time());
    $request->setLaravelSession($session);
    $request->setUserResolver(fn () => $actor);
    app()->instance('request', $request);
    Auth::guard('web')->setUser($actor);

    return $request;
}

function importRef(string $digest, int $id, bool $term = false): array
{
    return ['package_sha256' => $digest, 'source_key' => IMPORT_MYSQL_SOURCE.($term ? ':category:' : ':post:').$id];
}

function importContext(User $actor, string $digest, int $id, bool $term = false): array
{
    $path = $term ? IMPORT_MYSQL_TERMS : IMPORT_MYSQL_ARTICLES;
    $request = importRequest($actor, $path.'/write-context', data: importRef($digest, $id, $term));

    return $term ? app(ArticleTaxonomyWrite::class)->context($request, null) : app(ArticleDraftWrite::class)->context($request, null);
}

function importInput(User $actor, string $digest, int $id, bool $term = false): array
{
    return ['expected_revision' => importContext($actor, $digest, $id, $term)['revision'], 'import' => importRef($digest, $id, $term),
        'reason' => 'Synthetic native MySQL pilot', 'confirmed' => true];
}

function importApply(User $actor, array $input, bool $term = false): array
{
    return $term ? app(ArticleTaxonomyWrite::class)->mutate(importRequest($actor, IMPORT_MYSQL_TERMS, 'POST', $input), null, 'create')
        : app(ArticleDraftWrite::class)->save(importRequest($actor, IMPORT_MYSQL_ARTICLES, 'POST', $input), null);
}

function importWait(string $path): void
{
    $deadline = microtime(true) + 7;
    while (microtime(true) < $deadline) {
        clearstatcache(true, $path);
        if (is_file($path)) {
            return;
        }
        usleep(10000);
    }
    throw new ImportMysqlAssertion('A contender did not reach its barrier.');
}

if ($mode === 'child') {
    $token = $argv[2] ?? '';
    $index = $argv[3] ?? '';
    importAssert(count($argv) === 4 && preg_match('/\A[a-f0-9]{16}\z/', $token) === 1 && in_array($index, ['0', '1'], true), 'Invalid contender arguments.');
    $stage = 'child';
    $barrier = IMPORT_MYSQL_ROOT.'/'.$token;
    $job = json_decode(file_get_contents($barrier.'.json'), true, flags: JSON_THROW_ON_ERROR);
    config(['article_content.import_pilot_package_sha256' => $job['input']['import']['package_sha256']]);
    $actor = User::findOrFail($job['actor']);
    file_put_contents($barrier.'.'.$index.'.ready', (string) DB::selectOne('SELECT CONNECTION_ID() AS id')->id);
    importWait($barrier.'.go');
    try {
        $data = importApply($actor, $job['input']);
        $result = ['status' => 201, 'target_id' => $data['id'], 'replayed' => $data['import']['replayed']];
    } catch (HttpExceptionInterface $error) {
        importAssert(in_array($error->getStatusCode(), [403, 409], true), 'Unexpected contender refusal.');
        $result = ['status' => $error->getStatusCode()];
    }
    importAssert(DB::transactionLevel() === 0, 'Contender left an open transaction.');
    echo json_encode($result, JSON_THROW_ON_ERROR)."\n";
    exit(0);
}

function importContend(User $actor, array $input, int $count, ?callable $edit = null): array
{
    $token = bin2hex(random_bytes(8));
    $barrier = IMPORT_MYSQL_ROOT.'/'.$token;
    file_put_contents($barrier.'.json', json_encode(['actor' => $actor->id, 'input' => $input], JSON_THROW_ON_ERROR));
    $processes = [];
    DB::beginTransaction();
    try {
        importAssert(DB::table('article_catalog_state')->where('id', 1)->lockForUpdate()->first() !== null, 'Catalog lock unavailable.');
        for ($index = 0; $index < $count; $index++) {
            $process = new Process([PHP_BINARY, __FILE__, 'child', $token, (string) $index], '/var/www', timeout: 30);
            $process->start();
            $processes[] = $process;
        }
        $connections = [];
        for ($index = 0; $index < $count; $index++) {
            $ready = $barrier.'.'.$index.'.ready';
            importWait($ready);
            $connections[] = (int) file_get_contents($ready);
        }
        importAssert(count(array_unique($connections)) === $count, 'Contenders require separate MySQL connections.');
        file_put_contents($barrier.'.go', '1');
        $deadline = microtime(true) + 5;
        do {
            $seen = [];
            foreach (DB::select('SHOW FULL PROCESSLIST') as $thread) {
                if (in_array((int) $thread->Id, $connections, true) && in_array($thread->Command, ['Query', 'Execute'], true)
                    && str_contains((string) $thread->Info, '`article_catalog_state`') && str_contains(strtolower((string) $thread->Info), 'for update')) {
                    $seen[(int) $thread->Id] = true;
                }
            }
            if (count($seen) === $count) {
                break;
            }
            usleep(10000);
        } while (microtime(true) < $deadline);
        importAssert(count($seen) === $count, 'All contenders must be observed on the held MySQL catalog lock.');
        if ($edit !== null) {
            $edit();
        }
        DB::commit();
        $results = [];
        foreach ($processes as $process) {
            $process->wait();
            if (! $process->isSuccessful()) {
                fwrite(STDERR, $process->getErrorOutput());
                throw new ImportMysqlAssertion('Native contender failed.');
            }
            $results[] = json_decode($process->getOutput(), true, flags: JSON_THROW_ON_ERROR);
        }

        return $results;
    } finally {
        if (DB::transactionLevel() > 0) {
            DB::rollBack();
        }
        foreach ($processes as $process) {
            if ($process->isRunning()) {
                $process->stop(1);
            }
        }
    }
}

function importRows(string $table): array
{
    return DB::table($table)->orderBy('id')->get()->map(fn ($row) => (array) $row)->all();
}

function importFingerprint(): string
{
    return hash('sha256', json_encode(array_map(importRows(...), [...IMPORT_MYSQL_TABLES, 'article_catalog_state',
        'articles', 'article_versions', 'article_terms', 'article_term_versions', 'article_version_terms', 'audit_events',
        'patient_article_bookmarks', 'article_publication_schedules', 'jobs']), JSON_THROW_ON_ERROR));
}

function importRefuse(callable $operation, int $status): void
{
    try {
        $operation();
    } catch (HttpExceptionInterface $error) {
        importAssert($error->getStatusCode() === $status, 'Unexpected ordinary authority or conflict status.');

        return;
    }
    throw new ImportMysqlAssertion('Expected an ordinary refusal.');
}

function importSqlRefuse(callable $operation, int $code): void
{
    try {
        $operation();
    } catch (QueryException $error) {
        importAssert((int) ($error->errorInfo[1] ?? 0) === $code, 'Unexpected native MySQL refusal.');

        return;
    }
    throw new ImportMysqlAssertion('Expected a native MySQL refusal.');
}

function importDraft(User $actor, array $data, ?string $id = null): array
{
    $url = IMPORT_MYSQL_ARTICLES.($id === null ? '' : '/'.$id);
    $writer = app(ArticleDraftWrite::class);
    $context = $writer->context(importRequest($actor, $url.'/write-context'), $id);

    return $writer->save(importRequest($actor, $url, $id === null ? 'POST' : 'PUT', ['expected_revision' => $context['revision']] + $data), $id);
}

function importActionInput(array $context, string $action): array
{
    $version = $context['current']['working'];

    return ['action' => $action, 'expected_revision' => $context['revision'], 'expected_version' => $version['version'],
        'expected_hash' => $version['content_hash'], 'reason' => 'Synthetic native MySQL editorial action', 'confirmed' => true];
}

function importPackage(User $actor, string $longBody): string
{
    $items = [['source_key' => IMPORT_MYSQL_SOURCE.':category:6', 'kind' => 'category', 'source_id' => 6, 'source_modified_utc' => null,
        'source_hash' => hash('sha256', 'synthetic category source'), 'transform_hash' => hash('sha256', 'synthetic category draft'),
        'publication_holds' => [], 'draft' => ['kind' => 'category', 'slug' => 'native-import-category',
            'labels' => ['fa' => 'رده آزمایشی'], 'descriptions' => ['fa' => ''], 'parent_key' => null]]];
    foreach ([20295, 20634, 20743, 21162, 21220, 21323] as $id) {
        $items[] = ['source_key' => IMPORT_MYSQL_SOURCE.':post:'.$id, 'kind' => 'post', 'source_id' => $id,
            'source_modified_utc' => '2026-11-19T09:00:00.000Z', 'source_hash' => hash('sha256', 'synthetic source '.$id),
            'transform_hash' => hash('sha256', 'synthetic draft '.$id), 'publication_holds' => ['unconverted_source_shortcodes', 'inline_media_not_admitted'],
            'draft' => ['slug' => 'native-import-'.$id, 'translations' => ['fa' => ['title' => 'خواندن آزمایشی '.$id,
                'body_html' => $id === 20295 ? $longBody : '<p>متن آزمایشی [legacy]</p>', 'seo' => []]],
                'health_references' => [], 'source_links' => [], 'term_keys' => [IMPORT_MYSQL_SOURCE.':category:6'], 'intent' => 'draft']];
    }
    $data = ['schema_version' => 1, 'source_instance' => IMPORT_MYSQL_SOURCE, 'actor_public_id' => $actor->public_id,
        'export_set_hash' => hash('sha256', 'synthetic exports'), 'profile_hash' => hash('sha256', 'synthetic profile'),
        'plan_hash' => hash('sha256', 'synthetic plan'), 'initial_target_snapshot_hash' => hash('sha256', 'synthetic snapshot'),
        'initial_catalog_revision' => (int) DB::table('article_catalog_state')->where('id', 1)->value('revision'),
        'initial_entities_hash' => app(ArticleImportCatalog::class)->initialEntitiesHash(), 'items' => $items];
    $bytes = json_encode($data, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
    $digest = hash('sha256', $bytes);
    file_put_contents(storage_path('app/private/article-import/approved/'.$digest.'.json'), $bytes);
    config(['article_content.import_pilot_package_sha256' => $digest]);

    return $digest;
}

$cases = [];
$pass = function (array $evidence = []) use (&$stage, &$cases): void {
    $row = ['name' => $stage, 'passed' => true] + $evidence;
    $cases[] = $row;
    fwrite(STDERR, json_encode(['wordpress_import_case' => $row], JSON_THROW_ON_ERROR)."\n");
};
$stage = 'empty_schema';
pcntl_async_signals(true);
pcntl_signal(SIGALRM, fn () => throw new ImportMysqlAssertion('Native gate deadline expired.'));
pcntl_alarm(180);
$mysql = DB::selectOne('SELECT VERSION() AS version, @@transaction_isolation AS isolation');
importAssert(str_starts_with($mysql->version, '8.0.46') && $mysql->isolation === 'REPEATABLE-READ', 'Pinned MySQL 8.0.46 with repeatable read required.');
importAssert((int) DB::selectOne('SELECT COUNT(*) AS total FROM information_schema.tables WHERE table_schema = DATABASE()')->total === 0,
    'Empty disposable schema required before any migration.');

$stage = 'additive_ddl_and_empty_rollback';
importAssert(Artisan::call('migrate', ['--force' => true]) === 0, 'Disposable migration failed.');
$migration = require database_path('migrations/2026_11_19_000001_create_article_import_pilot_tables.php');
$migration->down();
foreach (IMPORT_MYSQL_TABLES as $table) {
    importAssert(! Schema::hasTable($table), 'Empty rollback left an import table.');
}
$migration->up();
$tables = DB::table('information_schema.TABLES')->where('TABLE_SCHEMA', IMPORT_MYSQL_DB)->whereIn('TABLE_NAME', IMPORT_MYSQL_TABLES)->orderBy('TABLE_NAME')->get();
importAssert($tables->count() === 3 && $tables->every(fn ($table) => $table->ENGINE === 'InnoDB'), 'Import tables must use InnoDB.');
$foreigns = DB::table('information_schema.REFERENTIAL_CONSTRAINTS')->where('CONSTRAINT_SCHEMA', IMPORT_MYSQL_DB)->whereIn('TABLE_NAME', IMPORT_MYSQL_TABLES)->get();
importAssert($foreigns->count() === 7 && $foreigns->every(fn ($row) => in_array($row->DELETE_RULE, ['RESTRICT', 'NO ACTION'], true)), 'Seven restricted import foreign keys required.');
$unique = DB::table('information_schema.STATISTICS')->where('TABLE_SCHEMA', IMPORT_MYSQL_DB)->whereIn('TABLE_NAME', IMPORT_MYSQL_TABLES)
    ->where('NON_UNIQUE', 0)->orderBy('SEQ_IN_INDEX')->get(['TABLE_NAME', 'INDEX_NAME', 'COLUMN_NAME'])->groupBy('TABLE_NAME');
$expectedKeys = ['article_import_runs' => ['id', 'package_sha256'],
    'article_import_bindings' => ['article_id', 'id', 'source_instance,kind,source_id', 'term_id'],
    'article_import_items' => ['id', 'run_id,kind,source_id']];
foreach ($expectedKeys as $table => $expected) {
    $actual = $unique[$table]->groupBy('INDEX_NAME')->map(fn ($columns) => $columns->pluck('COLUMN_NAME')->implode(','))->sort()->values()->all();
    importAssert($actual === $expected, 'Native unique key columns differ.');
}
importAssert(DB::table('information_schema.TABLE_CONSTRAINTS')->where('CONSTRAINT_SCHEMA', IMPORT_MYSQL_DB)
    ->where('CONSTRAINT_NAME', 'article_import_binding_target_check')->where('CONSTRAINT_TYPE', 'CHECK')->exists(), 'Native binding range check is missing.');
$pass(['empty_rollback_and_recreate' => true, 'foreign_keys' => $foreigns->count(), 'unique_key_sets' => $expectedKeys]);

$stage = 'synthetic_baseline';
importAssert(Artisan::call('db:seed', ['--class' => RolesSeeder::class, '--force' => true]) === 0, 'Disposable role fixture failed.');
$actor = User::factory()->admin()->create()->fresh();
$patient = User::factory()->patient()->create()->fresh();
DB::table('jobs')->insert(['queue' => 'default', 'payload' => 'isolated-wordpress-import-sentinel', 'attempts' => 0,
    'reserved_at' => null, 'available_at' => time(), 'created_at' => time()]);
$farsi = '<p>'.str_repeat('خواندن آزمایشی ', 13000).'[legacy]</p>';
$bilingual = ['en' => ['title' => 'Synthetic English', 'body_html' => '<p>'.str_repeat('A synthetic reading sentence. ', 6500).'</p>', 'seo' => []],
    'fa' => ['title' => 'متن نمونه', 'body_html' => $farsi, 'seo' => []]];
$existing = importDraft($actor, ['slug' => 'native-existing-bilingual', 'translations' => $bilingual, 'intent' => 'publish']);
$existingId = (int) DB::table('articles')->where('public_id', $existing['id'])->value('id');
$originalVersion = DB::table('article_versions')->where('article_id', $existingId)->first();
importAssert($existing['working_state'] === 'published' && strlen($originalVersion->translations) > 500000, 'Ordinary bilingual publication and long JSON required.');
$fallback = importDraft($actor, ['slug' => 'native-existing-farsi', 'translations' => ['fa' => $bilingual['fa']], 'intent' => 'publish']);
DB::table('patient_article_bookmarks')->insert(['user_id' => $patient->id, 'article_id' => $existingId, 'created_at' => now(), 'updated_at' => now()]);
$protected = array_map(importRows(...), ['jobs', 'patient_article_bookmarks', 'reservations', 'outbox_events', 'patient_health_snapshots']);
$digest = importPackage($actor, $farsi);

$stage = 'competing_first_delivery_and_replay';
importAssert(importContext($actor, $digest, 20295)['import']['reason'] === 'dependency_not_applied', 'Uncommitted category must block the article.');
$category = importApply($actor, importInput($actor, $digest, 6, true), true);
$input = importInput($actor, $digest, 20295);
$before = ['articles' => DB::table('articles')->count(), 'versions' => DB::table('article_versions')->count(),
    'audits' => DB::table('audit_events')->count(), 'revision' => (int) DB::table('article_catalog_state')->value('revision')];
$race = importContend($actor, $input, 2);
$outcomes = array_column($race, 'status');
sort($outcomes);
importAssert($outcomes === [201, 409] && DB::table('articles')->count() === $before['articles'] + 1
    && DB::table('article_versions')->count() === $before['versions'] + 1 && DB::table('audit_events')->count() === $before['audits'] + 1
    && (int) DB::table('article_catalog_state')->value('revision') === $before['revision'] + 1
    && DB::table('article_import_runs')->count() === 1 && DB::table('article_import_bindings')->count() === 2
    && DB::table('article_import_items')->count() === 2, 'Competing native requests must commit exactly one item.');
$checkpoint = importContext($actor, $digest, 20295)['import'];
$publicId = $checkpoint['target']['public_id'];
$winner = array_values(array_filter($race, fn ($row) => $row['status'] === 201))[0];
importAssert($checkpoint['outcome'] === 'applied' && $winner['target_id'] === $publicId && ! $winner['replayed']
    && $checkpoint['run_id'] === $category['import']['run_id'], 'Uncertain delivery must reconcile the winner and same run.');
$stable = importFingerprint();
$article = importApply($actor, importInput($actor, $digest, 20295));
importAssert($article['import']['replayed'] && $article['id'] === $publicId && $article['working']['version'] === 1
    && $article['working']['taxonomy'][0]['id'] === $category['id'] && importFingerprint() === $stable, 'Exact replay must preserve all rows.');
$pass(['observed_waiting_connections' => 2, 'outcomes' => $outcomes, 'reconciled_target' => $publicId]);

$stage = 'audit_and_checkpoint_rollback_resume';
foreach ([20634 => 'audit_events', 20743 => 'article_import_items'] as $id => $table) {
    $payload = importInput($actor, $digest, $id);
    $stable = importFingerprint();
    DB::unprepared("CREATE TRIGGER wp_import_test_refusal BEFORE INSERT ON {$table} FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Synthetic native refusal'");
    try {
        importSqlRefuse(fn () => importApply($actor, $payload), 1644);
        importAssert(importFingerprint() === $stable && importContext($actor, $digest, $id)['import']['outcome'] === 'pending', 'Failed insert left native state behind.');
    } finally {
        DB::unprepared('DROP TRIGGER wp_import_test_refusal');
    }
    $result = importApply($actor, $payload);
    $row = DB::table('article_import_items')->where('source_id', $id)->where('kind', 'post')->first();
    $audit = DB::table('audit_events')->find($row->audit_event_id);
    importAssert($row->outcome === 'applied' && ! $result['import']['replayed'] && $result['import']['run_id'] === $checkpoint['run_id']
        && $audit->batch_id === $checkpoint['run_id'] && $audit->action === 'admin.article.created'
        && $row->target_content_hash === $result['working']['content_hash'], 'Resume must commit draft, binding, checkpoint and ordinary audit.');
}
$pass(['native_injected_failures' => 2, 'resumed_items' => 2]);

$stage = 'local_edit_and_authority_contention';
$articleId = (int) DB::table('articles')->where('public_id', $publicId)->value('id');
$firstVersion = (array) DB::table('article_versions')->where('article_id', $articleId)->where('version', 1)->first();
$localTime = now('Asia/Tehran')->addHour()->format('Y-m-d\TH:i');
$draft = ['slug' => 'native-import-20295', 'translations' => ['fa' => ['title' => 'ویرایش آزمایشی', 'body_html' => $farsi, 'seo' => []]],
    'presentation' => ['publication' => ['local_time' => $localTime, 'timezone' => 'Asia/Tehran']],
    'taxonomy' => [['kind' => 'category', 'id' => $category['id']]]];
$race = importContend($actor, importInput($actor, $digest, 20295), 1, fn () => importDraft($actor, $draft, $publicId));
importAssert(array_column($race, 'status') === [409] && importContext($actor, $digest, 20295)['import']['reason'] === 'local_target_changed', 'A local edit must win over an import replay.');
$race = importContend($actor, importInput($actor, $digest, 21220), 1, function () use ($actor): void {
    User::whereKey($actor->id)->lockForUpdate()->firstOrFail();
    DB::table('model_has_roles')->where('model_type', User::class)->where('model_id', $actor->id)->delete();
});
importAssert(array_column($race, 'status') === [403] && ! DB::table('article_import_items')->where('source_id', 21220)->exists(), 'Revoked roles must be rechecked under the writer lock.');
$actor->fresh()->assignRole('admin');
$pass(['observed_edit_conflict' => 409, 'observed_revocation_refusal' => 403]);

$stage = 'dependency_and_slug_conflicts';
importDraft($actor, ['slug' => 'native-import-21162', 'translations' => ['fa' => $bilingual['fa']]]);
$stable = importFingerprint();
importAssert(importContext($actor, $digest, 21162)['import']['reason'] === 'slug_collision', 'Existing unbound slug must conflict.');
importRefuse(fn () => importApply($actor, importInput($actor, $digest, 21162)), 409);
importAssert($stable === importFingerprint(), 'Slug conflict must leave all native rows unchanged.');
$termWriter = app(ArticleTaxonomyWrite::class);
$termUrl = IMPORT_MYSQL_TERMS.'/'.$category['id'];
$context = $termWriter->context(importRequest($actor, $termUrl.'/write-context'), $category['id']);
$termWriter->mutate(importRequest($actor, $termUrl, 'PUT', ['expected_revision' => $context['revision'], 'labels' => ['fa' => 'رده ویرایش‌شده'],
    'confirmed' => true, 'reason' => 'Synthetic native taxonomy edit']), $category['id'], 'update');
$stable = importFingerprint();
importAssert(importContext($actor, $digest, 21323)['import']['reason'] === 'dependency_changed', 'Changed term version must hold a pending article.');
importRefuse(fn () => importApply($actor, importInput($actor, $digest, 21323)), 409);
importAssert($stable === importFingerprint(), 'Dependency conflict must leave all native rows unchanged.');
$pass(['unbound_slug_conflict' => true, 'dependency_version_conflict' => true]);

$stage = 'long_body_history_and_publication_holds';
$reader = app(ArticleAdministrationRead::class);
$url = IMPORT_MYSQL_ARTICLES.'/'.$publicId;
$staff = $reader->read(importRequest($actor, $url), 'article', $publicId)['data'];
importAssert(((array) $staff['working']['translations'])['fa']['body_html'] === $farsi && $staff['working']['publishable_languages'] === ['fa']
    && $staff['published'] === null, 'Staff must read the full prepared Farsi draft with publication withheld.');
$reduced = new ArticleSnapshots(new ArticleContent(new QuestionnaireRichTextSanitizer, bodies: new ArticleBodyPolicy(20000, 80000)));
$retained = $reduced->version($originalVersion);
importAssert(((array) $retained['translations'])['en']['body_html'] === $bilingual['en']['body_html']
    && ((array) $retained['translations'])['fa']['body_html'] === $farsi, 'Compatible stored readers must retain both long languages.');
$fallbackRead = app(PatientArticleRead::class)->read(importRequest($patient, '/api/me/articles/'.$fallback['id'], data: ['language' => 'en']), 'article', $fallback['id'])['data'];
importAssert($fallbackRead['content_language'] === 'fa' && $fallbackRead['fallback_used'] && $fallbackRead['body_html'] === $farsi,
    'English patient request must use the entire available Farsi translation.');
config(['article_content.import_pilot_package_sha256' => null]);
$editorial = app(ArticleEditorial::class);
foreach (['submit', 'review', 'publish'] as $action) {
    $context = $editorial->context(importRequest($actor, $url.'/action-context', data: ['action' => $action]), $publicId);
    $apply = fn () => $editorial->act(importRequest($actor, $url.'/actions', 'POST', importActionInput($context, $action)), $publicId);
    if ($action === 'publish') {
        importAssert($context['blockers'] === [ArticleImport::PUBLICATION_BLOCKER], 'Direct publish needs the exact import blocker.');
        importRefuse($apply, 409);
    } else {
        $apply();
    }
}
$stable = importFingerprint();
importRefuse(fn () => importDraft($actor, $draft + ['intent' => 'publish'], $publicId), 409);
app(ArticleDuePublisher::class)->tick();
$schedules = app(ArticlePublicationSchedules::class);
$context = $schedules->context(importRequest($actor, $url.'/schedule-context', data: ['action' => 'arm']), $publicId);
importAssert($context['blockers'] === [ArticleImport::PUBLICATION_BLOCKER], 'Scheduling needs the exact import blocker.');
importRefuse(fn () => $schedules->act(importRequest($actor, $url.'/schedule-actions', 'POST', importActionInput($context, 'arm')), $publicId), 409);
importRefuse(fn () => importDraft($actor, $draft + ['intent' => 'schedule'], $publicId), 409);
importAssert(importFingerprint() === $stable, 'Blocked publication paths changed native rows.');
$working = $context['current']['working'];
$due = new DateTimeImmutable($working['presentation']['publication']['publish_at']);
DB::table('article_publication_schedules')->insert(['public_id' => strtolower((string) Str::ulid()), 'article_id' => $articleId,
    'version' => $working['version'], 'content_hash' => $working['content_hash'], 'publish_at' => $due->format('Y-m-d H:i:s'),
    'timezone' => 'Asia/Tehran', 'actor_user_id' => $actor->id, 'status' => 'armed', 'revision' => 1, 'created_at' => now('UTC'), 'updated_at' => now('UTC')]);
Carbon::setTestNow($due);
try {
    $tick = app(ArticleDuePublisher::class)->tick();
} finally {
    Carbon::setTestNow();
}
importAssert($tick === ['published' => 0, 'blocked' => 1, 'skipped' => 0]
    && DB::table('article_publication_schedules')->where('article_id', $articleId)->value('blocker') === ArticleImport::PUBLICATION_BLOCKER
    && DB::table('articles')->where('id', $articleId)->value('published_version') === null, 'Due delivery must preserve the imported draft.');
importAssert((array) DB::table('article_versions')->find($firstVersion['id']) === $firstVersion
    && (array) DB::table('article_versions')->find($originalVersion->id) === (array) $originalVersion,
    'Immutable historical versions must retain exact native rows.');
$pass(['bilingual_json_bytes' => strlen($originalVersion->translations), 'farsi_only_fallback' => true, 'direct_composed_armed_and_due_held' => true]);

$stage = 'native_constraints_and_populated_rollback';
$binding = DB::table('article_import_bindings')->where('kind', 'category')->first();
$stable = importFingerprint();
importSqlRefuse(fn () => DB::table('article_import_bindings')->where('id', $binding->id)->update(['term_id' => null]), 3819);
importSqlRefuse(fn () => DB::table('article_import_bindings')->where('id', $binding->id)->update(['term_id' => 999999]), 1452);
importSqlRefuse(fn () => DB::table('article_terms')->where('id', $binding->term_id)->delete(), 1451);
$refused = false;
try {
    $migration->down();
} catch (RuntimeException $error) {
    $refused = str_contains($error->getMessage(), 'Retain populated or partial import tables');
}
importAssert($refused && importFingerprint() === $stable, 'Populated rollback must refuse before dropping tables.');
importAssert($protected === array_map(importRows(...), ['jobs', 'patient_article_bookmarks', 'reservations', 'outbox_events', 'patient_health_snapshots'])
    && DB::table('articles')->where('id', $existingId)->value('published_version') === $originalVersion->version,
    'Published sentinel, bookmarks, jobs and unrelated fixtures must be preserved.');
$pass(['check_refusal' => 3819, 'foreign_key_refusals' => [1452, 1451], 'populated_rollback_refused' => true]);
pcntl_alarm(0);
echo json_encode(['acceptance' => 'passed', 'database' => IMPORT_MYSQL_DB, 'mysql' => $mysql->version,
    'isolation' => $mysql->isolation, 'cases' => $cases, 'unrelated_fixture_rows_preserved' => true], JSON_THROW_ON_ERROR)."\n";
