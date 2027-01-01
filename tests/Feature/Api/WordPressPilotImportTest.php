<?php

namespace Tests\Feature\Api;

use App\Models\AuditEvent;
use App\Models\User;
use App\Services\AuditLogger;
use App\Services\Content\ArticleDuePublisher;
use App\Services\Content\Import\ArticleImport;
use App\Services\Content\Import\ArticleImportCatalog;
use App\Services\Content\Import\ArticleImportPackage;
use Illuminate\Database\QueryException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;
use RuntimeException;
use Tests\Support\IsolatedArticleApplication;
use Tests\TestCase;

class WordPressPilotImportTest extends TestCase
{
    use IsolatedArticleApplication;
    use RefreshDatabase;

    private const ARTICLES = '/api/admin/articles';

    private const TERMS = '/api/admin/article-taxonomies';

    private const SOURCE = 'sapiba-profile-wordpress';

    private function signIn(?User $actor = null): User
    {
        config(['article_content.enabled' => true]);
        $actor ??= User::factory()->admin()->create();
        $this->actingAs($actor, 'web')->withHeader('Origin', 'http://localhost:3000')
            ->withSession(['auth.password_confirmed_at' => time()]);

        return $actor;
    }

    private function package(User $actor, array $changes = [], ?string $body = null): string
    {
        $slug = ['category' => 'pilot-category', 'post' => 'pilot-wordpress-article'];
        $items = [
            ['source_key' => self::SOURCE.':category:6', 'kind' => 'category', 'source_id' => 6, 'source_modified_utc' => null,
                'source_hash' => hash('sha256', 'synthetic term source'), 'transform_hash' => hash('sha256', 'synthetic term draft'),
                'publication_holds' => [], 'draft' => ['kind' => 'category', 'slug' => $slug['category'],
                    'labels' => ['fa' => 'تندرستی'], 'descriptions' => ['fa' => ''], 'parent_key' => null]],
            ['source_key' => self::SOURCE.':post:20295', 'kind' => 'post', 'source_id' => 20295, 'source_modified_utc' => '2026-11-19T09:00:00.000Z',
                'source_hash' => hash('sha256', 'synthetic article source'), 'transform_hash' => hash('sha256', 'synthetic article draft'),
                'publication_holds' => ['unconverted_source_shortcodes', 'inline_media_not_admitted'],
                'draft' => ['slug' => $slug['post'], 'translations' => ['fa' => ['title' => 'خواندن آزمایشی',
                    'body_html' => $body ?? '<p>متن آزمایشی [legacy]</p>', 'seo' => []]],
                    'health_references' => [], 'source_links' => [], 'term_keys' => [self::SOURCE.':category:6'], 'intent' => 'draft']],
        ];
        $data = array_replace(['schema_version' => 1, 'source_instance' => self::SOURCE, 'actor_public_id' => $actor->public_id,
            'export_set_hash' => hash('sha256', 'synthetic exports'), 'profile_hash' => hash('sha256', 'synthetic profile'),
            'plan_hash' => hash('sha256', 'synthetic plan'), 'initial_target_snapshot_hash' => hash('sha256', 'synthetic snapshot'),
            'initial_catalog_revision' => (int) DB::table('article_catalog_state')->where('id', 1)->value('revision'),
            'initial_entities_hash' => app(ArticleImportCatalog::class)->initialEntitiesHash(), 'items' => $items], $changes);
        $bytes = json_encode($data, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
        $digest = hash('sha256', $bytes);
        File::ensureDirectoryExists(storage_path('app/private/article-import/approved'));
        File::put(storage_path('app/private/article-import/approved/'.$digest.'.json'), $bytes);
        config(['article_content.import_pilot_package_sha256' => $digest]);

        return $digest;
    }

    private function reference(string $package, bool $term = false): array
    {
        return ['package_sha256' => $package, 'source_key' => self::SOURCE.($term ? ':category:6' : ':post:20295')];
    }

    private function context(string $package, bool $term = false): array
    {
        return $this->getJson(($term ? self::TERMS : self::ARTICLES).'/write-context?'.http_build_query($this->reference($package, $term)))
            ->assertOk()->json('data');
    }

    private function input(string $package, bool $term = false): array
    {
        return ['expected_revision' => $this->context($package, $term)['revision'], 'import' => $this->reference($package, $term),
            'reason' => 'Synthetic attended import', 'confirmed' => true];
    }

    private function importTerm(string $package): array
    {
        return $this->postJson(self::TERMS, $this->input($package, true))->assertCreated()->json('data');
    }

    private function importArticle(string $package): array
    {
        return $this->postJson(self::ARTICLES, $this->input($package))->assertCreated()->json('data');
    }

    private function fingerprint(): string
    {
        $tables = ['article_catalog_state', 'articles', 'article_versions', 'article_version_terms', 'article_terms', 'article_term_versions',
            'article_import_runs', 'article_import_bindings', 'article_import_items', 'audit_events', 'article_publication_schedules',
            'patient_article_bookmarks', 'jobs'];

        return hash('sha256', json_encode(array_map(fn ($table) => DB::table($table)->orderBy('id')->get()->all(), $tables), JSON_THROW_ON_ERROR));
    }

    public function test_attended_import_commits_and_reconciles_a_lost_delivery_without_rewriting(): void
    {
        $actor = $this->signIn();
        $body = '<p>'.str_repeat('خواندن ', 12000).'[legacy]</p>';
        $package = $this->package($actor, body: $body);
        $before = $this->fingerprint();
        $this->assertSame('dependency_not_applied', $this->context($package)['import']['reason']);
        $this->postJson(self::ARTICLES, $this->input($package))->assertConflict();
        $this->assertSame($before, $this->fingerprint());
        $term = $this->importTerm($package);
        $stale = $this->input($package);
        $article = $this->importArticle($package);
        $id = $article['id'];
        $run = $article['import']['run_id'];
        $this->assertSame($term['import']['run_id'], $run);
        $this->assertSame('draft', $article['working_state']);
        $this->assertNull($article['published']);
        $this->assertSame($term['id'], $article['working']['taxonomy'][0]['id']);
        $this->assertSame($body, $article['working']['translations']['fa']['body_html']);
        $this->assertArrayNotHasKey('en', $article['working']['translations']);
        $this->getJson(self::ARTICLES.'/'.$id)->assertOk()->assertJsonPath('data.working.translations.fa.body_html', $body);
        $this->assertDatabaseCount('article_import_runs', 1);
        $this->assertDatabaseCount('article_import_bindings', 2);
        $this->assertDatabaseCount('article_import_items', 2);
        $binding = DB::table('article_import_bindings')->where('kind', 'post')->first();
        $this->assertSame(['unconverted_source_shortcodes', 'inline_media_not_admitted'], json_decode($binding->publication_holds, true));
        $checkpoint = DB::table('article_import_items')->where('kind', 'post')->first();
        $audit = AuditEvent::findOrFail($checkpoint->audit_event_id);
        $this->assertSame($run, $audit->batch_id);
        $this->assertSame($actor->id, $audit->actor_user_id);
        $this->assertSame('admin.article.created', $audit->action);
        $this->assertSame($article['working']['content_hash'], $checkpoint->target_content_hash);
        $this->assertArrayNotHasKey('translations', $audit->after);

        $updated = $this->fingerprint();
        $this->postJson(self::ARTICLES, $stale)->assertConflict();
        $this->assertSame($id, $this->context($package)['import']['target']['public_id']);
        $this->postJson(self::ARTICLES, $this->input($package))->assertOk()->assertJsonPath('data.import.replayed', true)->assertJsonPath('data.id', $id);
        $this->postJson(self::TERMS, $this->input($package, true))->assertOk()->assertJsonPath('data.import.replayed', true);
        $this->assertSame($updated, $this->fingerprint());
    }

    public function test_checkpoint_failure_rolls_back_the_run_term_version_binding_audit_and_catalog(): void
    {
        $package = $this->package($this->signIn());
        $before = $this->fingerprint();
        DB::unprepared("CREATE TRIGGER test_import_checkpoint_failure BEFORE INSERT ON article_import_items BEGIN SELECT RAISE(ABORT, 'Synthetic checkpoint failure'); END");
        try {
            $this->postJson(self::TERMS, $this->input($package, true))->assertConflict();
            $this->assertSame($before, $this->fingerprint());
        } finally {
            DB::unprepared('DROP TRIGGER test_import_checkpoint_failure');
        }
        $this->importTerm($package);
        $this->importArticle($package);
    }

    public function test_attended_bulk_runner_reuses_a_pilot_category_and_preserves_new_category_ancestry(): void
    {
        $actor = $this->signIn();
        $pilot = $this->package($actor);
        $pinned = $this->importTerm($pilot);
        $manifest = json_decode(File::get(storage_path('app/private/article-import/approved/'.$pilot.'.json')), true, 24, JSON_THROW_ON_ERROR);
        [$termTemplate, $post] = $manifest['items'];
        $rootKey = self::SOURCE.':category:26';
        $childKey = self::SOURCE.':category:30';
        $postKey = self::SOURCE.':post:20951';
        $term = $termTemplate;
        $term['source_id'] = 26;
        $term['source_key'] = $rootKey;
        $term['draft']['slug'] = 'new-parent';
        $child = $termTemplate;
        $child['source_id'] = 30;
        $child['source_key'] = $childKey;
        $child['draft']['slug'] = 'new-child';
        $child['draft']['parent_key'] = $rootKey;
        $post['source_id'] = 20951;
        $post['source_key'] = $postKey;
        $post['publication_holds'] = ['elementor_layout_review'];
        $post['draft']['slug'] = 'new-held-article';
        $post['draft']['term_keys'] = [$childKey, $termTemplate['source_key']];
        $manifest['schema_version'] = 2;
        $manifest['items'] = [$term, $child, $post];
        $manifest['pinned_terms'] = [$termTemplate['source_key'] => $pinned['import']['target']];
        $manifest['initial_catalog_revision'] = (int) DB::table('article_catalog_state')->value('revision');
        $manifest['initial_entities_hash'] = app(ArticleImportCatalog::class)->initialEntitiesHash();
        $digest = ArticleImportPackage::hash($manifest);
        config(['article_content.import_pilot_package_sha256' => null]);
        $this->getJson(self::ARTICLES.'/write-context?'.http_build_query(['package_sha256' => $digest, 'source_key' => $postKey]))
            ->assertStatus(503);
        $this->instance(ArticleImportPackage::class, ArticleImportPackage::forConsole($manifest, $digest));

        $reference = fn (string $key) => ['package_sha256' => $digest, 'source_key' => $key];
        $read = fn (string $path, string $key) => $this->getJson($path.'/write-context?'.http_build_query($reference($key)))
            ->assertOk()->json('data');
        $input = fn (string $path, string $key) => ['expected_revision' => $read($path, $key)['revision'], 'import' => $reference($key),
            'reason' => 'Synthetic attended bulk import', 'confirmed' => true];
        $this->assertSame('dependency_not_applied', $read(self::ARTICLES, $postKey)['import']['reason']);
        $newRoot = $this->postJson(self::TERMS, $input(self::TERMS, $rootKey))->assertCreated()->json('data');
        $newChild = $this->postJson(self::TERMS, $input(self::TERMS, $childKey))->assertCreated()
            ->assertJsonPath('data.parent_id', $newRoot['id'])->json('data');
        $new = $this->postJson(self::ARTICLES, $input(self::ARTICLES, $postKey))->assertCreated()
            ->assertJsonPath('data.working_state', 'draft')->assertJsonPath('data.published', null)->json('data');
        $this->assertEqualsCanonicalizing([$pinned['id'], $newChild['id']], array_column($new['working']['taxonomy'], 'id'));
        $eligibility = $this->getJson(self::ARTICLES.'/'.$new['id'].'/action-context?action=publish')->assertOk()->json('data');
        $this->assertContains(ArticleImport::PUBLICATION_BLOCKER, $eligibility['blockers']);
        $this->assertDatabaseCount('article_import_runs', 2);
        $this->assertDatabaseCount('article_import_items', 4);
        $baseline = $this->fingerprint();
        $this->postJson(self::ARTICLES, $input(self::ARTICLES, $postKey))->assertOk()
            ->assertJsonPath('data.import.replayed', true)->assertJsonPath('data.id', $new['id']);
        $this->assertSame($baseline, $this->fingerprint());

        DB::table('article_catalog_state')->where('id', 1)->increment('revision');
        $this->assertSame('catalog_changed_during_import', $read(self::ARTICLES, $postKey)['import']['reason']);
    }

    public function test_ordinary_article_audit_failure_leaves_the_committed_category_and_pending_article_intact(): void
    {
        $package = $this->package($this->signIn());
        $this->importTerm($package);
        $before = $this->fingerprint();
        $audit = \Mockery::mock(AuditLogger::class);
        $audit->shouldReceive('log')->once()->andThrow(new RuntimeException('Synthetic audit refusal'));
        $this->instance(AuditLogger::class, $audit);
        $this->postJson(self::ARTICLES, $this->input($package))->assertStatus(503);
        $this->assertSame($before, $this->fingerprint());
        $this->assertSame('pending', $this->context($package)['import']['outcome']);
    }

    public function test_exact_scope_designated_session_and_recent_taxonomy_authority_are_required(): void
    {
        $actor = $this->signIn();
        $package = $this->package($actor);
        $input = $this->input($package, true);
        $before = $this->fingerprint();
        $this->postJson(self::TERMS, $input + ['slug' => 'client-override'])->assertUnprocessable();
        $this->postJson(self::ARTICLES, $this->input($package) + ['intent' => 'publish'])->assertUnprocessable();
        $this->getJson(self::ARTICLES.'/write-context?'.http_build_query($this->reference($package, true)))->assertNotFound();
        $this->signIn();
        $this->postJson(self::TERMS, $input)->assertForbidden();
        $this->signIn($actor);
        $this->withSession(['auth.password_confirmed_at' => 0]);
        $this->postJson(self::TERMS, $input)->assertStatus(423);
        $this->signIn($actor);
        config(['article_content.import_pilot_package_sha256' => null]);
        $this->postJson(self::TERMS, $input)->assertStatus(503);
        $this->assertSame($before, $this->fingerprint());
    }

    public function test_initial_entity_fingerprint_and_package_bytes_are_verified_before_materialization(): void
    {
        $actor = $this->signIn();
        $bad = $this->package($actor, ['initial_entities_hash' => str_repeat('f', 64)]);
        $before = $this->fingerprint();
        $this->assertSame('initial_catalog_changed', $this->context($bad, true)['import']['reason']);
        $this->postJson(self::TERMS, $this->input($bad, true))->assertConflict();
        $good = $this->package($actor);
        $input = $this->input($good, true);
        File::append(storage_path('app/private/article-import/approved/'.$good.'.json'), ' ');
        $this->postJson(self::TERMS, $input)->assertStatus(503);
        $this->assertSame($before, $this->fingerprint());
    }

    public function test_existing_catalog_snapshot_shape_and_ordinary_publish_remain_compatible(): void
    {
        $this->signIn();
        $termContext = $this->getJson(self::TERMS.'/write-context')->assertOk()->json('data');
        $term = $this->postJson(self::TERMS, ['expected_revision' => $termContext['revision'], 'kind' => 'category',
            'slug' => 'existing-wellbeing', 'labels' => ['fa' => 'تندرستی', 'en' => 'Wellbeing'], 'descriptions' => ['fa' => 'آموزش'],
            'confirmed' => true, 'reason' => 'Synthetic ordinary category'])->assertCreated()->json('data');
        $articleContext = $this->getJson(self::ARTICLES.'/write-context')->assertOk()->json('data');
        $article = $this->postJson(self::ARTICLES, ['expected_revision' => $articleContext['revision'], 'slug' => 'existing-article',
            'translations' => ['en' => ['title' => 'Ordinary publication', 'body_html' => '<p>Existing reader content.</p>', 'seo' => []]],
            'intent' => 'publish', 'taxonomy' => [['id' => $term['id'], 'kind' => 'category']]])->assertCreated()->json('data');
        $this->assertSame('published', $article['working_state']);
        $termHash = hash('sha256', json_encode([['en' => 'Wellbeing', 'fa' => 'تندرستی'], ['fa' => 'آموزش'], null, true],
            JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR));
        $expected = [
            ['kind' => 'post', 'target_id' => $article['id'], 'slug' => 'existing-article', 'revision' => 1,
                'content_hash' => $article['working']['content_hash'], 'working_state' => 'published', 'published_version' => 1, 'archived' => false],
            ['kind' => 'category', 'target_id' => $term['id'], 'slug' => 'existing-wellbeing', 'revision' => 1, 'content_hash' => $termHash, 'archived' => false],
        ];
        $this->assertSame(hash('sha256', json_encode($expected, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR)),
            app(ArticleImportCatalog::class)->initialEntitiesHash());
        $this->assertDatabaseCount('article_import_runs', 0);
        $this->assertDatabaseCount('article_import_bindings', 0);
        $this->assertDatabaseCount('article_import_items', 0);
    }

    public function test_terms_are_resolved_by_committed_binding_and_exact_version(): void
    {
        $package = $this->package($this->signIn());
        $term = $this->importTerm($package);
        $url = self::TERMS.'/'.$term['id'];
        $context = $this->getJson($url.'/write-context')->assertOk()->json('data');
        $this->putJson($url, ['expected_revision' => $context['revision'], 'reason' => 'Synthetic local term edit', 'confirmed' => true,
            'labels' => ['fa' => 'ویرایش آزمایشی']])->assertOk();
        $before = $this->fingerprint();
        $this->assertSame('dependency_changed', $this->context($package)['import']['reason']);
        $this->postJson(self::ARTICLES, $this->input($package))->assertConflict();
        $this->assertSame($before, $this->fingerprint());
    }

    public function test_new_package_cannot_adopt_a_bound_source_or_an_unbound_slug(): void
    {
        $actor = $this->signIn();
        $package = $this->package($actor);
        $this->importTerm($package);
        $other = $this->package($actor, ['plan_hash' => hash('sha256', 'other synthetic plan')]);
        $this->assertSame('source_already_bound', $this->context($other, true)['import']['reason']);
        $before = $this->fingerprint();
        $this->postJson(self::TERMS, $this->input($other, true))->assertConflict();
        $this->assertSame($before, $this->fingerprint());
        config(['article_content.import_pilot_package_sha256' => $package]);
        $context = $this->getJson(self::ARTICLES.'/write-context')->assertOk()->json('data');
        $this->postJson(self::ARTICLES, ['expected_revision' => $context['revision'], 'slug' => 'pilot-wordpress-article',
            'translations' => ['en' => ['title' => 'Ordinary local article', 'body_html' => '<p>Local article.</p>', 'seo' => []]]])->assertCreated();
        $this->assertSame('slug_collision', $this->context($package)['import']['reason']);
        $before = $this->fingerprint();
        $this->postJson(self::ARTICLES, $this->input($package))->assertConflict();
        $this->assertSame($before, $this->fingerprint());
    }

    public function test_local_edit_conflicts_and_import_hold_survives_disabled_import_and_all_publication_paths(): void
    {
        $this->travelTo(\Carbon\CarbonImmutable::parse('2026-11-20T08:00:00Z'));
        $actor = $this->signIn();
        config(['article_content.presentation_enabled' => true, 'article_content.scheduling_enabled' => true, 'article_content.publisher_enabled' => true]);
        $package = $this->package($actor);
        $this->importTerm($package);
        $before = $this->importArticle($package);
        $url = self::ARTICLES.'/'.$before['id'];
        $previousVersion = DB::table('article_versions')->first();
        $payload = ['slug' => $before['slug'], 'translations' => ['fa' => ['title' => 'ویرایش آزمایشی', 'body_html' => '<p>متن آزمایشی جدید</p>', 'seo' => []]],
            'presentation' => ['publication' => ['local_time' => '2026-11-21T12:00', 'timezone' => 'Asia/Tehran']]];
        $context = $this->getJson($url.'/write-context')->assertOk()->json('data');
        $this->putJson($url, $payload + ['expected_revision' => $context['revision']])->assertOk();
        $conflict = $this->context($package)['import'];
        $this->assertSame('local_target_changed', $conflict['reason']);
        $this->assertSame(1, $conflict['target']['version']);
        $this->assertSame(2, $conflict['current_target']['version']);
        $this->postJson(self::ARTICLES, $this->input($package))->assertConflict();
        $this->assertEquals($previousVersion, DB::table('article_versions')->where('id', $previousVersion->id)->first());
        config(['article_content.import_pilot_package_sha256' => null]);

        $this->editorial($url, 'submit')->assertOk();
        $this->editorial($url, 'review')->assertOk();
        $this->editorial($url, 'publish', ArticleImport::PUBLICATION_BLOCKER)->assertConflict();
        $context = $this->getJson($url.'/write-context')->assertOk()->json('data');
        $state = $this->fingerprint();
        $this->putJson($url, $payload + ['intent' => 'publish', 'expected_revision' => $context['revision']])->assertConflict();
        $this->assertSame($state, $this->fingerprint());

        app(ArticleDuePublisher::class)->tick();
        $schedule = $this->getJson($url.'/schedule-context?action=arm')->assertOk()->json('data');
        $this->assertSame([ArticleImport::PUBLICATION_BLOCKER], $schedule['blockers']);
        $this->postJson($url.'/schedule-actions', ['action' => 'arm', 'expected_revision' => $schedule['revision'],
            'expected_version' => $schedule['current']['working']['version'], 'expected_hash' => $schedule['current']['working']['content_hash'],
            'reason' => 'Synthetic arm refusal', 'confirmed' => true])->assertConflict();
        $this->putJson($url, $payload + ['intent' => 'schedule', 'expected_revision' => $context['revision']])->assertConflict();
        $this->assertSame($state, $this->fingerprint());

        // Exercise delivery of a pre-existing armed row in this isolated memory database.
        $current = $schedule['current']['working'];
        $publishAt = new \DateTimeImmutable($current['presentation']['publication']['publish_at']);
        DB::table('article_publication_schedules')->insert(['public_id' => strtolower((string) Str::ulid()),
            'article_id' => DB::table('articles')->where('public_id', $before['id'])->value('id'),
            'version' => $current['version'], 'content_hash' => $current['content_hash'], 'publish_at' => $publishAt->format('Y-m-d H:i:s'),
            'timezone' => 'Asia/Tehran', 'actor_user_id' => $actor->id, 'status' => 'armed', 'revision' => 1,
            'created_at' => now('UTC'), 'updated_at' => now('UTC')]);
        $this->travelTo($publishAt);
        $this->assertSame(['published' => 0, 'blocked' => 1, 'skipped' => 0], app(ArticleDuePublisher::class)->tick());
        $this->assertDatabaseHas('article_publication_schedules', ['status' => 'blocked', 'blocker' => ArticleImport::PUBLICATION_BLOCKER]);
        $this->assertDatabaseHas('articles', ['public_id' => $before['id'], 'published_version' => null]);
    }

    public function test_receipt_requires_an_explicit_reworked_version_and_does_not_transfer(): void
    {
        $actor = $this->signIn();
        $package = $this->package($actor);
        $this->importTerm($package);
        $article = $this->importArticle($package);
        $url = self::ARTICLES.'/'.$article['id'];
        $binding = DB::table('article_import_bindings')->where('kind', 'post')->first();
        $original = DB::table('article_versions')->where('article_id', $binding->article_id)->first();
        $context = $this->getJson($url.'/write-context')->assertOk()->json('data');
        $hold = $context['import_publication_hold'];
        $this->assertTrue($hold['reconcilable']);
        $this->assertSame(['unconverted_source_shortcodes', 'inline_media_not_admitted'], $hold['codes']);
        $this->assertMatchesRegularExpression('/\A[a-f0-9]{64}\z/', $hold['digest']);
        $payload = ['slug' => $article['slug'], 'translations' => $article['working']['translations'],
            'taxonomy' => array_map(fn ($term) => ['id' => $term['id'], 'kind' => $term['kind']], $article['working']['taxonomy']),
            'health_references' => $article['working']['health_references'], 'source_links' => $article['working']['source_links']];
        $baseline = $this->fingerprint();
        $this->putJson($url, $payload + ['expected_revision' => $context['revision'], 'intent' => 'publish',
            'import_holds_reconciled' => true])->assertConflict();
        $this->assertSame($baseline, $this->fingerprint());
        $this->putJson($url, $payload + ['expected_revision' => $context['revision'], 'intent' => 'draft',
            'import_holds_reconciled' => true])->assertUnprocessable();
        $this->putJson($url, $payload + ['expected_revision' => $context['revision'], 'intent' => 'publish',
            'import_holds_reconciled' => 'true'])->assertUnprocessable();
        $payload['translations']['fa']['body_html'] = '<p>Reworked source content.</p>';
        $draft = $this->putJson($url, $payload + ['expected_revision' => $context['revision'], 'intent' => 'draft'])->assertOk()->json('data');
        $this->assertSame(2, $draft['working']['version']);
        $context = $this->getJson($url.'/write-context')->assertOk()->json('data');
        $before = $this->fingerprint();
        $this->putJson($url, $payload + ['expected_revision' => $context['revision'], 'intent' => 'publish'])->assertConflict();
        $this->assertSame($before, $this->fingerprint());
        $published = $this->putJson($url, $payload + ['expected_revision' => $context['revision'], 'intent' => 'publish',
            'import_holds_reconciled' => true, 'reason' => 'Resolved each original import hold.'])->assertOk()->json('data');
        $this->assertSame('published', $published['working_state']);
        $this->assertSame(2, $published['published']['version']);
        $this->assertEquals($binding, DB::table('article_import_bindings')->find($binding->id));
        $this->assertEquals($original, DB::table('article_versions')->find($original->id));
        $receipt = AuditEvent::query()->where('action', 'admin.article.import_hold_reconciled')->sole();
        $this->assertSame($actor->id, $receipt->actor_user_id);
        $this->assertSame($actor->public_id, $receipt->actor_public_id);
        $this->assertSame('Resolved each original import hold.', $receipt->reason);
        $this->assertSame($hold['digest'], $receipt->after['binding_digest']);
        $this->assertSame($binding->target_content_hash, $receipt->after['original_hash']);
        $this->assertSame($published['working']['id'], $receipt->after['version_id']);
        $this->assertSame($published['working']['content_hash'], $receipt->after['content_hash']);
        $this->assertSame($hold['codes'], $receipt->after['holds']);
        $this->assertFalse(ArticleImport::publicationHeld((int) $binding->article_id, $published));
        $payload['translations']['fa']['body_html'] = '<p>Another version.</p>';
        $context = $this->getJson($url.'/write-context')->assertOk()->json('data');
        $newDraft = $this->putJson($url, $payload + ['expected_revision' => $context['revision'], 'intent' => 'draft'])->assertOk()->json('data');
        $this->assertTrue(ArticleImport::publicationHeld((int) $binding->article_id, $newDraft));
        $context = $this->getJson($url.'/write-context')->assertOk()->json('data');
        $before = $this->fingerprint();
        $this->putJson($url, $payload + ['expected_revision' => $context['revision'], 'intent' => 'publish'])->assertConflict();
        $this->assertSame($before, $this->fingerprint());
        $this->assertSame(1, AuditEvent::query()->where('action', 'admin.article.import_hold_reconciled')->count());
    }

    public function test_reconciled_schedule_uses_the_same_gate_and_failed_arming_rolls_back_receipt(): void
    {
        $this->travelTo(\Carbon\CarbonImmutable::parse('2026-11-20T08:00:00Z'));
        $actor = $this->signIn();
        config(['article_content.presentation_enabled' => true, 'article_content.scheduling_enabled' => true, 'article_content.publisher_enabled' => true]);
        $package = $this->package($actor);
        $this->importTerm($package);
        $article = $this->importArticle($package);
        $url = self::ARTICLES.'/'.$article['id'];
        $binding = DB::table('article_import_bindings')->where('kind', 'post')->first();
        $context = $this->getJson($url.'/write-context')->assertOk()->json('data');
        app(ArticleDuePublisher::class)->tick(); // The actual dedicated publisher must advertise readiness.
        $payload = ['slug' => $article['slug'], 'translations' => ['fa' => ['title' => 'Reviewed article',
            'body_html' => '<p>Reconciled content.</p>', 'seo' => []]],
            'intent' => 'schedule', 'import_holds_reconciled' => true, 'expected_revision' => $context['revision'],
            'presentation' => ['publication' => ['local_time' => '2026-11-19T12:00', 'timezone' => 'Asia/Tehran']]];
        $before = $this->fingerprint();
        $this->putJson($url, $payload)->assertConflict();
        $this->assertSame($before, $this->fingerprint());
        $payload['presentation']['publication']['local_time'] = '2026-11-21T12:00';
        $scheduled = $this->putJson($url, $payload)->assertOk()->json('data');
        $this->assertSame('armed', $scheduled['schedule']['status']);
        $this->assertSame(1, AuditEvent::query()->where('action', 'admin.article.import_hold_reconciled')->count());
        $this->assertEquals($binding, DB::table('article_import_bindings')->find($binding->id));
        $this->travelTo(new \DateTimeImmutable($scheduled['working']['presentation']['publication']['publish_at']));
        $this->assertSame(['published' => 1, 'blocked' => 0, 'skipped' => 0], app(ArticleDuePublisher::class)->tick());
        $this->assertDatabaseHas('articles', ['public_id' => $article['id'], 'published_version' => $scheduled['working']['version']]);
        $this->assertEquals($binding, DB::table('article_import_bindings')->find($binding->id));
    }

    public function test_duplicate_or_unknown_import_flags_remain_held_with_display_safe_context(): void
    {
        $actor = $this->signIn();
        $package = $this->package($actor);
        $this->importTerm($package);
        $article = $this->importArticle($package);
        $url = self::ARTICLES.'/'.$article['id'];
        $binding = DB::table('article_import_bindings')->where('kind', 'post')->first();
        // Synthetic fixture of a malformed retained binding. Never a production update.
        DB::table('article_import_bindings')->where('id', $binding->id)->update([
            'publication_holds' => json_encode(['unsupported_source_elements', 'unsupported_source_elements', 'unknown_future_flag'])]);
        $context = $this->getJson($url.'/write-context')->assertOk()->json('data');
        $this->assertFalse($context['import_publication_hold']['reconcilable']);
        $this->assertSame(['unsupported_source_elements'], $context['import_publication_hold']['codes']);
        $before = $this->fingerprint();
        $this->putJson($url, ['slug' => $article['slug'], 'translations' => ['fa' => ['title' => 'Reviewed',
            'body_html' => '<p>New body.</p>', 'seo' => []]], 'expected_revision' => $context['revision'],
            'intent' => 'publish', 'import_holds_reconciled' => true])->assertConflict();
        $this->assertSame($before, $this->fingerprint());
    }

    private function editorial(string $url, string $action, ?string $blocker = null)
    {
        $context = $this->getJson($url.'/action-context?action='.$action)->assertOk()->json('data');
        $this->assertSame($blocker === null ? [] : [$blocker], $context['blockers']);

        return $this->postJson($url.'/actions', ['action' => $action, 'expected_revision' => $context['revision'],
            'expected_version' => $context['current']['working']['version'], 'expected_hash' => $context['current']['working']['content_hash'],
            'reason' => 'Synthetic editorial action', 'confirmed' => true]);
    }

    public function test_schema_enforces_binding_target_shape_and_preserves_populated_rollback(): void
    {
        $package = $this->package($this->signIn());
        $this->importTerm($package);
        $binding = DB::table('article_import_bindings')->first();
        try {
            DB::table('article_import_bindings')->where('id', $binding->id)->update(['term_id' => null]);
            $this->fail('Expected refusal of a binding without a target.');
        } catch (QueryException) {
            $this->assertSame($binding->term_id, DB::table('article_import_bindings')->find($binding->id)->term_id);
        }
        $migration = require database_path('migrations/2026_11_19_000001_create_article_import_pilot_tables.php');
        try {
            $migration->down();
            $this->fail('Expected refusal of populated rollback.');
        } catch (RuntimeException $error) {
            $this->assertStringContainsString('Retain populated', $error->getMessage());
            $this->assertTrue(Schema::hasTable('article_import_items'));
        }
    }
}
