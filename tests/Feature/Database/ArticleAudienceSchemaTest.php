<?php

namespace Tests\Feature\Database;

use App\Models\User;
use App\Services\Content\ArticleContent;
use App\Services\Content\ArticleSnapshots;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;
use RuntimeException;
use Tests\Support\ArticleReadFixtures;
use Tests\Support\IsolatedArticleApplication;
use Tests\TestCase;
use UnexpectedValueException;

class ArticleAudienceSchemaTest extends TestCase
{
    use ArticleReadFixtures;
    use IsolatedArticleApplication;
    use RefreshDatabase;

    private function migration(): object
    {
        return require database_path('migrations/2026_12_30_000002_add_article_version_audience_language.php');
    }

    private function version4(object $article, User $actor): object
    {
        $content = app(ArticleContent::class);
        $prepared = $content->prepare(['audience_language' => 'ar', 'translations' => [
            'en' => ['title' => 'English', 'body_html' => '<p>English article.</p>'],
            'ar' => ['title' => 'Arabic', 'body_html' => '<p>Arabic article.</p>'],
        ]]);
        $id = DB::table('article_versions')->insertGetId(['public_id' => strtolower((string) Str::ulid()),
            'article_id' => $article->id, 'version' => 2, 'schema_version' => 4, 'audience_language' => $prepared['audience_language'],
            'translations' => json_encode($prepared['translations'], JSON_THROW_ON_ERROR), 'health_catalog_version' => $prepared['health_catalog_version'],
            'health_references' => '[]', 'source_links' => '[]', 'content_hash' => $content->hash($prepared),
            'actor_user_id' => $actor->id, 'recorded_at' => now()]);

        return DB::table('article_versions')->find($id);
    }

    public function test_migration_is_additive_and_legacy_snapshot_hash_does_not_change(): void
    {
        $actor = User::factory()->admin()->create();
        $article = $this->articleFixture($actor);
        $reader = app(ArticleSnapshots::class);
        $before = DB::table('article_versions')->where('article_id', $article->id)->first();
        $snapshot = $reader->version($before);
        self::assertNull($before->audience_language);
        $this->migration()->down();
        self::assertFalse(Schema::hasColumn('article_versions', 'audience_language'));
        $this->migration()->up();
        $after = DB::table('article_versions')->find($before->id);
        self::assertEquals($before, $after);
        self::assertEquals($snapshot, $reader->version($after));
    }

    public function test_snapshot_binds_audience_without_removing_translations_and_rollback_refuses_history(): void
    {
        $actor = User::factory()->admin()->create();
        $article = $this->articleFixture($actor);
        $row = $this->version4($article, $actor);
        $snapshot = app(ArticleSnapshots::class)->version($row);
        self::assertSame(['en', 'ar'], $snapshot['publishable_languages']);
        self::assertSame(['ar'], $snapshot['audience_languages']);
        self::assertSame('ar', $snapshot['audience_language']);
        self::assertSame($row->content_hash, $snapshot['content_hash']);
        try {
            $this->migration()->down();
            self::fail('Migration must retain version-4 history.');
        } catch (RuntimeException) {
            self::assertTrue(Schema::hasColumn('article_versions', 'audience_language'));
            self::assertSame('ar', DB::table('article_versions')->find($row->id)->audience_language);
        }
    }

    public function test_tampering_with_selected_audience_invalidates_the_version_hash(): void
    {
        $actor = User::factory()->admin()->create();
        $article = $this->articleFixture($actor);
        $row = $this->version4($article, $actor);
        DB::table('article_versions')->where('id', $row->id)->update(['audience_language' => 'en']);
        $this->expectException(UnexpectedValueException::class);
        app(ArticleSnapshots::class)->version(DB::table('article_versions')->find($row->id));
    }

    public function test_legacy_snapshot_rejects_an_injected_audience_even_if_its_old_hash_matches(): void
    {
        $actor = User::factory()->admin()->create();
        $article = $this->articleFixture($actor);
        DB::table('article_versions')->where('article_id', $article->id)->update(['audience_language' => 'ar']);
        $this->expectException(UnexpectedValueException::class);
        app(ArticleSnapshots::class)->version(DB::table('article_versions')->where('article_id', $article->id)->first());
    }
}
