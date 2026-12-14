<?php

use App\Models\User;
use App\Services\Content\Import\WordPressArticleRecommendationMap;
use App\Services\Recommendations\RecommendationAdministration;
use App\Services\Recommendations\RecommendationAuthority;
use App\Services\Recommendations\RecommendationContent;
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;

const SAPIBA_RECOMMENDATION_PACKET = '.local/wordpress-import/sapiba-recommendation-candidates-2026-11-21/operator-priority-review.json';
const SAPIBA_RECOMMENDATION_SHA256 = '15c8af631b64a80a4311aacf37d4b2f19d3b93b112f0d264319e5f9c983d11a4';
const SAPIBA_RECOMMENDATION_ROUTE = '/api/admin/recommendation-rules';

function sapibaRecommendationPacket(): array
{
    $file = base_path(SAPIBA_RECOMMENDATION_PACKET);
    $bytes = is_file($file) ? file_get_contents($file, length: 65536) : false;
    if (! is_string($bytes) || filesize($file) !== strlen($bytes)
        || ! hash_equals(SAPIBA_RECOMMENDATION_SHA256, hash('sha256', $bytes))) {
        throw new RuntimeException('The accepted Sapiba recommendation packet is missing or differs.');
    }
    $packet = json_decode($bytes, true, 24, JSON_THROW_ON_ERROR);
    if ($packet['mapping_version'] !== WordPressArticleRecommendationMap::CONFIRMATION_VERSION
        || count($packet['rules']) !== 9 || count(array_merge(...array_column($packet['rules'], 'references'))) !== 11) {
        throw new RuntimeException('Expected nine Sapiba ACF lists and 11 article links.');
    }

    return $packet['rules'];
}

function sapibaRecommendationPlan(array $rules): array
{
    $content = app(RecommendationContent::class);
    $hasRules = Schema::hasColumns('recommendation_rules', ['content', 'enabled', 'revision']);
    $plan = [];
    foreach ($rules as $rule) {
        $slug = $rule['candidate_slug'];
        $body = $rule['proposed_rule_fields'];
        $value = $content->input($body);
        $expected = [];
        foreach ($rule['references'] as $link) {
            $expected[$link['article_id']] = ['kind' => 'article', 'id' => $link['article_id'],
                'version_id' => $link['draft_version_id'], 'version' => $link['draft_version'], 'content_hash' => $link['content_hash']];
        }
        ksort($expected, SORT_STRING);
        if ($value['targets'] !== array_values($expected) || $content->languages($value) !== ['en', 'fa']) {
            throw new RuntimeException('The published article links or localized copy differ for '.$slug.'.');
        }
        $hash = $content->hash($value);
        $existing = $hasRules ? DB::table('recommendation_rules')->where('slug', $slug)->first() : null;
        if ($existing !== null && $content->hash($content->snapshot($existing)) !== $hash) {
            throw new RuntimeException('The existing rule differs for '.$slug.'.');
        }
        $plan[$slug] = ['body' => $body, 'hash' => $hash, 'id' => $existing?->public_id];
    }

    return $plan;
}

function sapibaRecommendationRequest(User $actor, string $method, array $body = []): Request
{
    $request = Request::create(SAPIBA_RECOMMENDATION_ROUTE, $method, [], [], [], [
        'HTTP_ACCEPT' => 'application/json', 'CONTENT_TYPE' => 'application/json',
        'REMOTE_ADDR' => '127.0.0.1', 'HTTP_USER_AGENT' => 'Sapiba attended recommendation import',
    ], $body === [] ? null : json_encode($body, JSON_THROW_ON_ERROR));
    $request->setUserResolver(fn () => $actor);

    return $request;
}

function sapibaRecommendationImport(array $rules, User $actor): array
{
    $authority = app(RecommendationAuthority::class);
    $authority->enabled();

    return DB::transaction(function () use ($rules, $actor, $authority) {
        $authority->lockArticles();
        $authority->root(sapibaRecommendationRequest($actor, 'GET'), true);
        $plan = sapibaRecommendationPlan($rules);
        $writer = app(RecommendationAdministration::class);
        $created = [];
        foreach ($plan as $slug => $item) {
            if ($item['id'] !== null) {
                continue;
            }
            $request = sapibaRecommendationRequest($actor, 'POST', ['slug' => $slug, 'enabled' => false,
                'action_key' => (string) Str::uuid(), 'content' => $item['body']]);
            $saved = $writer->save($request, null);
            $row = DB::table('recommendation_rules')->where('public_id', $saved['id'])->sole();
            if ($row->slug !== $slug || (bool) $row->enabled || (int) $row->revision !== 1 || $row->content_hash !== $item['hash']) {
                throw new RuntimeException('The saved disabled rule differs for '.$slug.'.');
            }
            $created[$slug] = $row->public_id;
        }

        return ['created_disabled' => $created, 'already_present' => count($plan) - count($created)];
    }, 3);
}

function sapibaRecommendationOperator(): User
{
    if (! stream_isatty(STDIN)) {
        throw new RuntimeException('Use an interactive terminal to authenticate.');
    }
    fwrite(STDERR, 'Account email: ');
    $email = trim((string) fgets(STDIN, 320));
    fwrite(STDERR, 'Password: ');
    system('stty -echo', $status);
    if ($status !== 0) {
        throw new RuntimeException('Could not hide terminal input.');
    }
    try {
        $password = fgets(STDIN, 4096);
    } finally {
        system('stty echo');
        fwrite(STDERR, PHP_EOL);
    }
    $actor = User::query()->where('email', $email)->first();
    if ($actor === null || ! is_string($password) || ! Hash::check(rtrim($password, "\r\n"), $actor->getAuthPassword())) {
        throw new RuntimeException('Authentication failed.');
    }

    return $actor;
}

if (realpath($_SERVER['SCRIPT_FILENAME'] ?? '') !== __FILE__) {
    return;
}

try {
    $mode = $argv[1] ?? '';
    if (PHP_SAPI !== 'cli' || posix_geteuid() !== 33 || getcwd() !== '/var/www' || count($argv) !== 2
        || ! in_array($mode, ['--check', '--apply'], true)) {
        throw new RuntimeException('Use --check or --apply inside the development app as UID 33.');
    }
    require '/var/www/vendor/autoload.php';
    $app = require '/var/www/bootstrap/app.php';
    $app->make(Kernel::class)->bootstrap();
    if (! $app->environment('local') || parse_url(config('app.url'), PHP_URL_HOST) !== 'localhost'
        || DB::connection()->getDriverName() !== 'mysql' || DB::connection()->getDatabaseName() !== 'checkupino'
        || config('article_content.enabled') !== true) {
        throw new RuntimeException('Expected the Checkupino development database and article library.');
    }
    $rules = sapibaRecommendationPacket();
    DB::statement('SET TRANSACTION READ ONLY');
    $plan = DB::transaction(function () use ($rules) {
        app(RecommendationAuthority::class)->lockArticles();

        return sapibaRecommendationPlan($rules);
    });
    $schemaReady = Schema::hasColumns('recommendation_rules', ['content', 'enabled', 'revision']);
    $ready = $schemaReady && config('recommendations.authoring_enabled') === true;
    echo json_encode(['rules_verified' => count($plan), 'article_links_verified' => 11,
        'already_present' => count(array_filter(array_column($plan, 'id'))),
        'schema_ready' => $schemaReady, 'authoring_ready' => $ready,
        'matching_enabled' => config('recommendations.enabled')], JSON_THROW_ON_ERROR), PHP_EOL;
    if ($mode === '--apply') {
        app(RecommendationAuthority::class)->enabled();
        $result = sapibaRecommendationImport($rules, sapibaRecommendationOperator());
        echo json_encode($result, JSON_THROW_ON_ERROR), PHP_EOL;
    }
} catch (Throwable $error) {
    $message = match (true) {
        $error instanceof HttpExceptionInterface => 'Native recommendation request returned '.$error->getStatusCode().'.',
        $error instanceof RuntimeException && ! $error instanceof PDOException => $error->getMessage(),
        default => 'The recommendation operation stopped.',
    };
    fwrite(STDERR, $message.PHP_EOL);
    exit(1);
}
