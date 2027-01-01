<?php

namespace Tests\Feature\Database;

use App\Models\User;
use App\Services\Content\ArticleAudienceIndex;
use App\Services\Content\ArticleContent;
use App\Services\Content\ArticleSnapshots;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Symfony\Component\HttpKernel\Exception\HttpException;
use Tests\Support\ArticleReadFixtures;
use Tests\Support\IsolatedArticleApplication;
use Tests\TestCase;
use UnexpectedValueException;

class ArticleAudienceIndexTest extends TestCase
{
    use ArticleReadFixtures;
    use IsolatedArticleApplication;
    use RefreshDatabase;

    private function audienceArticle(User $actor, string $language): object
    {
        $article = $this->articleFixture($actor, 'audience-'.$language);
        $content = app(ArticleContent::class);
        $prepared = $content->prepare(['audience_language' => $language, 'translations' => [
            'en' => ['title' => 'English', 'body_html' => '<p>English</p>'],
            'fa' => ['title' => 'Farsi', 'body_html' => '<p>Farsi</p>'],
            'ar' => ['title' => 'Arabic', 'body_html' => '<p>Arabic</p>'],
        ]]);
        DB::table('article_versions')->insert(['article_id' => $article->id, 'public_id' => strtolower((string) Str::ulid()),
            'version' => 2, 'schema_version' => 4, 'audience_language' => $language,
            'translations' => json_encode($prepared['translations'], JSON_THROW_ON_ERROR), 'health_catalog_version' => $prepared['health_catalog_version'],
            'health_references' => '[]', 'source_links' => '[]', 'content_hash' => $content->hash($prepared), 'actor_user_id' => $actor->id, 'recorded_at' => now()]);
        DB::table('articles')->where('id', $article->id)->update(['working_version' => 2]);

        return $this->publishFixture(DB::table('articles')->find($article->id), $actor);
    }

    private function published()
    {
        return DB::table('articles as a')->join('article_versions as v', fn ($join) => $join
            ->on('v.article_id', '=', 'a.id')->on('v.version', '=', 'a.published_version'))
            ->whereNull('a.archived_at')->orderBy('a.id');
    }

    public function test_attended_backfill_command_requires_exact_site_and_apply(): void
    {
        $actor = User::factory()->admin()->create();
        $this->audienceArticle($actor, 'ar');
        $site = config('settings.scope_keys.marketplace_site');
        $this->artisan('articles:audience-backfill', ['--site-key' => $site])->assertExitCode(1);
        $this->artisan('articles:audience-backfill', ['--apply' => true, '--site-key' => 'wrong-site'])->assertExitCode(1);
        $this->assertDatabaseCount('article_version_audience_index', 0);
        $this->artisan('articles:audience-backfill', ['--apply' => true, '--site-key' => $site])->assertExitCode(0);
        $this->assertDatabaseCount('article_version_audience_index', 2);
    }

    public function test_audience_scope_filters_before_pagination_and_respects_published_pins(): void
    {
        $actor = User::factory()->admin()->create();
        $legacy = $this->publishFixture($this->articleFixture($actor, 'legacy-bilingual'), $actor);
        $ar = $this->audienceArticle($actor, 'ar');
        $fa = $this->audienceArticle($actor, 'fa');
        $en = $this->audienceArticle($actor, 'en');
        $this->appendArticleFixture($ar, $actor, [], 'Unpublished replacement');
        $index = app(ArticleAudienceIndex::class);
        self::assertSame(8, $index->backfill());
        self::assertSame(8, $index->backfill());
        $index->requirePublishedReady();
        self::assertSame([$ar->public_id], $index->scope($this->published(), 'ar')->pluck('a.public_id')->all());
        $page = $index->scope($this->published()->select('a.public_id'), 'fa')->paginate(1);
        self::assertSame(2, $page->total());
        self::assertSame($legacy->public_id, $page->items()[0]->public_id);
        self::assertSame([$legacy->public_id, $fa->public_id], $index->scope($this->published(), 'fa')->pluck('a.public_id')->all());
        self::assertSame([$legacy->public_id, $en->public_id], $index->scope($this->published(), 'en')->pluck('a.public_id')->all());
        DB::table('articles')->where('id', $en->id)->update(['archived_at' => now()]);
        self::assertSame([$legacy->public_id], $index->scope($this->published(), 'en')->pluck('a.public_id')->all());
    }

    public function test_missing_or_stale_projection_refuses_the_entire_read_not_just_one_card(): void
    {
        $actor = User::factory()->admin()->create();
        $article = $this->audienceArticle($actor, 'ar');
        $index = app(ArticleAudienceIndex::class);
        try {
            $index->requirePublishedReady();
            self::fail('Expected readiness refusal.');
        } catch (HttpException $e) {
            self::assertSame(503, $e->getStatusCode());
        }
        $index->backfill();
        $index->requirePublishedReady();
        $row = DB::table('article_versions')->where('article_id', $article->id)->where('version', 2)->first();
        DB::table('article_version_audience_index')->where('article_version_id', $row->id)->update(['content_hash' => str_repeat('0', 64)]);
        try {
            $index->requirePublishedReady();
            self::fail('Expected stale hash refusal.');
        } catch (HttpException $e) {
            self::assertSame(503, $e->getStatusCode());
        }
        $this->expectException(UnexpectedValueException::class);
        $index->backfill();
    }

    public function test_final_snapshot_authorization_refuses_wrong_language_even_if_projection_is_tampered(): void
    {
        $actor = User::factory()->admin()->create();
        $article = $this->audienceArticle($actor, 'ar');
        $index = app(ArticleAudienceIndex::class);
        $index->backfill();
        $row = DB::table('article_versions')->where('article_id', $article->id)->where('version', 2)->first();
        DB::table('article_version_audience_index')->where('article_version_id', $row->id)->update(['audience_en' => true]);
        self::assertFalse($index->scope($this->published(), 'en')->where('a.id', $article->id)->exists());
        $snapshot = app(ArticleSnapshots::class)->version($row);
        $index->requireLanguage($snapshot, 'ar');
        try {
            $index->requireLanguage($snapshot, 'en');
            self::fail('Wrong language was allowed.');
        } catch (HttpException $e) {
            self::assertSame(404, $e->getStatusCode());
        }
    }
}
