<?php

// Local update of the accepted Sapiba articles and categories using native editorial actions.
use App\Models\User;
use App\Services\Content\ArticleComposer;
use App\Services\Content\ArticleDraftWrite;
use App\Services\Content\ArticleSnapshots;
use App\Services\Content\ArticleTaxonomyWrite;
use App\Services\Recommendations\RecommendationAdministration;
use App\Services\Recommendations\RecommendationContent;
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Http\Request;
use Illuminate\Session\ArraySessionHandler;
use Illuminate\Session\Store;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;

function sapibaSeoRequire(bool $condition, string $message): void
{
    if (! $condition) {
        throw new RuntimeException($message);
    }
}

function sapibaSeoRequest(string $path, string $method, User $actor, Store $session, ?array $body = null): Request
{
    $request = Request::create($path, $method, [], [], [], [
        'CONTENT_TYPE' => 'application/json', 'HTTP_ACCEPT' => 'application/json',
        'REMOTE_ADDR' => '127.0.0.1', 'HTTP_USER_AGENT' => 'Sapiba local SEO update',
    ], $body === null ? null : json_encode($body, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE));
    $request->setUserResolver(fn () => $actor);
    $request->setLaravelSession($session);

    return $request;
}

function sapibaSeoDescription(array $translation): string
{
    $document = new DOMDocument('1.0', 'UTF-8');
    $document->loadHTML('<?xml encoding="UTF-8"><div>'.$translation['body_html'].'</div>', LIBXML_NONET | LIBXML_NOERROR | LIBXML_NOWARNING);
    foreach ($document->getElementsByTagName('p') as $paragraph) {
        $text = trim(preg_replace('/\s+/u', ' ', $paragraph->textContent));
        if (mb_strlen($text) < 55 || preg_match('/[\[\]<>]|برای مطالعه.{0,20}کتابچه|برای شنیدن|کتابچه بالا|دانلود.*کتابچه|نوشته‌های مشابه/u', $text)) {
            continue;
        }
        foreach (preg_split('/(?<=[.!?؟])\s+/u', $text) as $sentence) {
            if (mb_strlen($sentence) >= 55 && mb_strlen($sentence) <= 160 && preg_match('/\p{Arabic}/u', $sentence)) {
                return $sentence;
            }
        }
    }

    return '«'.$translation['title'].'» از کتابخانهٔ مطالب آموزشی چکاپینو.';
}

function sapibaSeoTranslations(array $version): array
{
    $translations = (array) $version['translations'];
    $fa = $translations['fa'];
    $seo = $fa['seo'];
    $seo['title'] = $seo['title'] === '' ? $fa['title'] : $seo['title'];
    $seo['description'] = $seo['description'] === '' ? sapibaSeoDescription($fa) : $seo['description'];
    $translations['fa']['seo'] = $seo;

    return $translations;
}

function sapibaSeoPostContent(array $version): array
{
    return ['translations' => (array) $version['translations'], 'health_references' => array_column($version['health_references'], 'id'),
        'source_links' => $version['source_links'], 'taxonomy' => array_map(fn ($term) => ['id' => $term['id'], 'kind' => $term['kind']], $version['taxonomy'])];
}

function sapibaSeoPlan(array $lookup, array $categoryIds): array
{
    $snapshots = app(ArticleSnapshots::class);
    $scope = DB::table('article_import_bindings as b')->where('b.source_instance', 'sapiba-profile-wordpress');
    $posts = (clone $scope)->where('b.kind', 'post')->join('articles as a', 'a.id', '=', 'b.article_id')
        ->get(['a.*', 'b.id as binding_id', 'b.source_id', 'b.target_content_hash', 'b.publication_holds'])->keyBy('public_id');
    sapibaSeoRequire($posts->count() === count($lookup) && $posts->count() === 796, 'The accepted source bindings differ.');
    $oldVersions = DB::table('article_versions')->whereIn('public_id', array_column($lookup, 'version'))->get()->keyBy('public_id');
    $pendingPosts = [];
    foreach ($lookup as $id => $source) {
        $article = $posts->get($id);
        $original = $oldVersions->get($source['version']);
        sapibaSeoRequire($article !== null && $original !== null && (int) $article->source_id === $source['source']
            && (int) $article->id === (int) $original->article_id && (int) $original->schema_version === 2
            && $original->content_hash === $article->target_content_hash && $article->archived_at === null
            && $article->working_state === 'published' && (int) $article->working_version === (int) $article->published_version,
            'The accepted article context differs for WordPress post '.$source['source'].'.');
        $baseline = $snapshots->version($original);
        $content = sapibaSeoPostContent($baseline);
        $content['translations'] = sapibaSeoTranslations($baseline);
        if ((int) $article->published_version !== (int) $original->version) {
            $current = DB::table('article_versions')->where('article_id', $article->id)->where('version', $article->published_version)->sole();
            sapibaSeoRequire(sapibaSeoPostContent($snapshots->version($current)) === $content,
                'A newer editorial version owns WordPress post '.$source['source'].'.');
            continue;
        }
        $pendingPosts[$id] = ['source' => $source['source'], 'version_id' => $original->public_id,
            'binding_id' => $article->binding_id, 'holds' => $article->publication_holds, 'content' => $content];
    }
    if (Schema::hasTable('article_publication_schedules')) {
        sapibaSeoRequire(! DB::table('article_publication_schedules')->whereIn('article_id', $posts->pluck('id'))
            ->where('status', 'armed')->exists(), 'An active publication schedule owns an imported article.');
    }

    $terms = (clone $scope)->where('b.kind', 'category')->whereIn('b.source_id', $categoryIds)
        ->join('article_terms as t', 't.id', '=', 'b.term_id')->get(['t.*', 'b.source_id']);
    sapibaSeoRequire($terms->count() === 44, 'The accepted category bindings differ.');
    $pendingTerms = [];
    foreach ($terms as $term) {
        $version = DB::table('article_term_versions')->where('term_id', $term->id)->where('version', $term->current_version)->sole();
        $current = $snapshots->term($term, $version);
        $label = $current['labels']['fa'] ?? '';
        sapibaSeoRequire($current['is_active'] && $current['kind'] === 'category' && $label !== '', 'An imported category is unavailable.');
        $seo = $current['seo'] ?? [];
        $filled = $seo['fa'] ?? [];
        $filled['title'] = ($filled['title'] ?? '') !== '' ? $filled['title'] : $label;
        $filled['description'] = ($filled['description'] ?? '') !== '' ? $filled['description']
            : 'مقاله‌های آموزشی چکاپینو دربارهٔ «'.$label.'». این دسته مجموعه‌ای از مطالب مرتبط برای آشنایی با این موضوع است.';
        if (($seo['fa'] ?? []) !== $filled) {
            $seo['fa'] = $filled;
            $pendingTerms[$term->public_id] = ['expected_version' => (int) $term->current_version,
                'labels' => $current['labels'], 'descriptions' => $current['descriptions'], 'parent_id' => $current['parent_id'], 'seo' => $seo];
        }
    }

    return ['articles' => $posts, 'terms' => $terms, 'pending_posts' => $pendingPosts, 'pending_terms' => $pendingTerms];
}

function sapibaSeoPublish(string $id, array $item, User $actor, Store $session): void
{
    $reason = 'Apply Farsi SEO derived from the published article for Sapiba WordPress post '.$item['source'].'.';
    $path = '/api/admin/articles/'.$id;
    $writer = app(ArticleDraftWrite::class);
    $context = $writer->context(sapibaSeoRequest($path, 'GET', $actor, $session), $id);
    $current = $context['current'];
    sapibaSeoRequire($current['working_state'] === 'published' && $current['working']['id'] === $item['version_id']
        && $current['published']['id'] === $item['version_id'], 'The article changed before saving '.$item['source'].'.');
    $request = sapibaSeoRequest($path, 'PUT', $actor, $session, $item['content'] + ['slug' => $current['slug'],
        'expected_revision' => $context['revision'], 'reason' => $reason, 'intent' => 'draft']);
    $saved = $writer->save($request, $id);
    sapibaSeoRequire(sapibaSeoPostContent($saved['working']) === $item['content'] && $saved['published']['id'] === $item['version_id'],
        'Native write would change additional content for WordPress post '.$item['source'].'.');

    // The accepted body stays byte-for-byte identical. This publication exception exists only inside this transaction.
    $binding = DB::table('article_import_bindings')->where('id', $item['binding_id'])->lockForUpdate()->sole();
    sapibaSeoRequire($binding->publication_holds === $item['holds'], 'The article holds changed.');
    $hasHolds = json_decode($item['holds'], true, 12, JSON_THROW_ON_ERROR) !== [];
    if ($hasHolds) {
        DB::table('article_import_bindings')->where('id', $binding->id)->update(['publication_holds' => '[]']);
    }
    try {
        $published = app(ArticleComposer::class)->finish($request, $saved, 'publish', $reason);
        sapibaSeoRequire($published['working_state'] === 'published' && $published['published']['id'] === $saved['working']['id'],
            'The SEO version was not published for WordPress post '.$item['source'].'.');
    } finally {
        if ($hasHolds) {
            DB::table('article_import_bindings')->where('id', $binding->id)->update(['publication_holds' => $item['holds']]);
        }
    }
}

function sapibaSeoRules(): array
{
    $content = app(RecommendationContent::class);
    $rows = DB::table('recommendation_rules')->orderBy('id')->get();
    sapibaSeoRequire($rows->count() === 9, 'The approved Sapiba recommendation set changed.');
    $rules = [];
    foreach ($rows as $row) {
        $snapshot = $content->snapshot($row);
        sapibaSeoRequire((bool) $row->enabled && $content->targetsCurrent($snapshot), 'A recommendation rule has conflicting article versions.');
        $rules[] = ['row' => $row, 'content' => $snapshot, 'target_ids' => array_column($snapshot['targets'], 'id')];
    }

    return $rules;
}

function sapibaSeoRepin(array $rule, User $actor, Store $session): void
{
    $row = $rule['row'];
    $input = array_replace($rule['content'], ['targets' => $rule['target_ids']]);
    $request = sapibaSeoRequest('/api/admin/recommendations/'.$row->public_id, 'PUT', $actor, $session,
        ['slug' => $row->slug, 'enabled' => true, 'expected_revision' => (int) $row->revision, 'action_key' => (string) Str::uuid(), 'content' => $input]);
    app(RecommendationAdministration::class)->save($request, $row->public_id);
    $reader = app(RecommendationContent::class);
    $new = $reader->snapshot(DB::table('recommendation_rules')->where('id', $row->id)->sole());
    sapibaSeoRequire($reader->targetsCurrent($new) && array_replace($new, ['targets' => array_column($new['targets'], 'id')]) === $input,
        'A recommendation changed beyond its article version references.');
}

try {
    $mode = $argv[1] ?? '';
    sapibaSeoRequire(PHP_SAPI === 'cli' && getcwd() === '/var/www' && posix_geteuid() === 33
        && count($argv) === 2 && in_array($mode, ['--check', '--apply'], true), 'Run in the existing local app as UID 33 with --check or --apply.');
    require 'vendor/autoload.php';
    $app = require 'bootstrap/app.php';
    $app->make(Kernel::class)->bootstrap();
    sapibaSeoRequire($app->environment('local') && parse_url(config('app.url'), PHP_URL_HOST) === 'localhost'
        && DB::connection()->getDriverName() === 'mysql' && DB::connection()->getDatabaseName() === 'checkupino'
        && config('article_content.enabled') === true && ! config('article_content.import_pilot_package_sha256'), 'Expected the existing development catalog.');
    $private = base_path('.local/wordpress-import');
    $intake = $private.'/sapiba-metadata-intake-2026-11-22/receipt.json';
    sapibaSeoRequire(hash_file('sha256', $intake) === 'a6a4fd1c7c6d282afa245f90e2d5e9537a99323499068d8fbe9844e0d6fac5e7', 'The metadata intake receipt changed.');
    $lookup = json_decode(file_get_contents(app_path('Services/Content/Import/sapiba-article-presentation.json')), true, flags: JSON_THROW_ON_ERROR);
    $scope = json_decode(file_get_contents($private.'/sapiba-source-kits-08385f2c017196aa/metadata-and-contents/source-scope.json'), true, flags: JSON_THROW_ON_ERROR);
    $plan = sapibaSeoPlan($lookup, $scope['imported_category_ids']);
    $rules = sapibaSeoRules();
    $linked = array_unique(array_merge(...array_column($rules, 'target_ids')));
    sapibaSeoRequire(count($linked) === 11 && array_diff($linked, array_keys($lookup)) === [], 'The published recommendation targets changed.');
    $posts = $plan['pending_posts'];
    $terms = $plan['pending_terms'];
    echo json_encode(['pending_articles' => count($posts), 'pending_categories' => count($terms), 'current_rules' => count($rules)], JSON_THROW_ON_ERROR).PHP_EOL;
    if ($mode === '--check' || ($posts === [] && $terms === [])) {
        exit(0);
    }

    $actor = User::where('email', 'rootadmin@checkupino.test')->sole();
    sapibaSeoRequire($actor->permitsAuthentication() && $actor->hasRole('root-admin')
        && Hash::check((string) config('demo.password'), $actor->getAuthPassword()), 'The configured local root-admin login did not verify.');
    $session = new Store('sapiba-seo-update', new ArraySessionHandler(15));
    $session->put('auth.password_confirmed_at', time());
    $file = $private.'/sapiba-metadata-intake-2026-11-22/rollback-before-seo-'.gmdate('Ymd-His').'-'.bin2hex(random_bytes(4)).'.json';
    $jobsHash = fn () => hash('sha256', json_encode(DB::table('jobs')->orderBy('id')->get(), JSON_THROW_ON_ERROR));
    $beforeJobs = $jobsHash();
    $rollback = json_encode(['articles' => $plan['articles']->values()->all(), 'categories' => $plan['terms']->all(),
        'rules' => array_column($rules, 'row'), 'jobs_sha256' => $beforeJobs], JSON_THROW_ON_ERROR | JSON_PRETTY_PRINT);
    $stream = fopen($file, 'xb');
    sapibaSeoRequire($stream !== false && fwrite($stream, $rollback) === strlen($rollback) && fflush($stream), 'The rollback receipt could not be saved.');
    fclose($stream);

    DB::transaction(function () use ($terms, $actor, $session) {
        $writer = app(ArticleTaxonomyWrite::class);
        foreach ($terms as $id => $input) {
            $path = '/api/admin/article-taxonomies/'.$id;
            $context = $writer->context(sapibaSeoRequest($path, 'GET', $actor, $session), $id);
            sapibaSeoRequire((int) $context['current']['version'] === $input['expected_version'], 'A category changed before saving.');
            unset($input['expected_version']);
            $result = $writer->mutate(sapibaSeoRequest($path, 'PUT', $actor, $session, $input + ['expected_revision' => $context['revision'],
                'confirmed' => true, 'reason' => 'Apply Farsi SEO derived from the imported category label.']), $id, 'update');
            sapibaSeoRequire($result['labels']->fa === $input['labels']['fa'] && $result['seo']->fa['title'] === $input['seo']['fa']['title']
                && $result['seo']->fa['description'] === $input['seo']['fa']['description'], 'Saved category SEO differs.');
        }
    });
    $linkedPosts = array_intersect_key($posts, array_flip($linked));
    DB::transaction(function () use ($linkedPosts, $rules, $actor, $session) {
        foreach ($linkedPosts as $id => $item) {
            sapibaSeoPublish($id, $item, $actor, $session);
        }
        foreach ($rules as $rule) {
            if (array_intersect($rule['target_ids'], array_keys($linkedPosts))) {
                sapibaSeoRepin($rule, $actor, $session);
            }
        }
    });
    echo json_encode(['categories_saved' => count($terms), 'linked_articles_published' => count($linkedPosts)], JSON_THROW_ON_ERROR).PHP_EOL;

    $remaining = array_diff_key($posts, $linkedPosts);
    $published = count($linkedPosts);
    foreach (array_chunk($remaining, 24, true) as $batch) {
        DB::transaction(function () use ($batch, $actor, $session) {
            foreach ($batch as $id => $item) {
                sapibaSeoPublish($id, $item, $actor, $session);
            }
        });
        $published += count($batch);
        if ($published % 120 === count($linkedPosts) || $published === count($posts)) {
            echo json_encode(['articles_published' => $published], JSON_THROW_ON_ERROR).PHP_EOL;
        }
    }
    $verified = sapibaSeoPlan($lookup, $scope['imported_category_ids']);
    sapibaSeoRequire($verified['pending_posts'] === [] && $verified['pending_terms'] === [] && $jobsHash() === $beforeJobs, 'Final SEO or queue verification differs.');
    $currentRules = sapibaSeoRules();
    echo json_encode(['articles_published' => $published, 'categories_saved' => count($terms), 'current_rules' => count($currentRules),
        'catalog_revision' => (int) DB::table('article_catalog_state')->where('id', 1)->value('revision'), 'rollback' => basename($file)], JSON_THROW_ON_ERROR).PHP_EOL;
} catch (Throwable $error) {
    $detail = $error instanceof PDOException ? 'Database operation failed with code '.$error->getCode().'.' : $error->getMessage();
    fwrite(STDERR, $error::class.' '.$detail.PHP_EOL);
    exit(1);
}
