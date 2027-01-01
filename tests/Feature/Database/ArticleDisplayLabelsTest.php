<?php

namespace Tests\Feature\Database;

use App\Models\User;
use App\Services\Content\ArticleDisplayLabels;
use App\Services\Content\ArticleSnapshots;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\Support\ArticleReadFixtures;
use Tests\Support\IsolatedArticleApplication;
use Tests\TestCase;
use UnexpectedValueException;

class ArticleDisplayLabelsTest extends TestCase
{
    use ArticleReadFixtures;
    use IsolatedArticleApplication;
    use RefreshDatabase;

    public function test_reviewed_labels_augment_only_the_exact_version_without_changing_hash_or_history(): void
    {
        $actor = User::factory()->rootAdmin()->create();
        $term = $this->termFixture($actor);
        DB::table('article_term_versions')->where('term_id', $term->id)->update(['labels' => json_encode(['fa' => 'Persian source'], JSON_THROW_ON_ERROR)]);
        $version = DB::table('article_term_versions')->where('term_id', $term->id)->first();
        $article = $this->articleFixture($actor, terms: [$term]);
        $row = DB::table('article_versions')->where('article_id', $article->id)->first();
        $reader = app(ArticleSnapshots::class);
        $before = $reader->version($row);
        $entry = ['term_id' => $term->public_id, 'term_version_id' => $version->public_id,
            'source_sha256' => hash('sha256', $version->labels), 'status' => 'approved', 'en' => 'Heart health', 'ar' => 'Arabic label'];
        $labels = app(ArticleDisplayLabels::class);
        self::assertSame(2, $labels->importApproved([$entry], $actor));
        self::assertSame(0, $labels->importApproved([$entry], $actor));
        self::assertEquals($before, $reader->version($row));
        config(['article_content.localized_labels_enabled' => true]);
        $after = $reader->version($row);
        self::assertSame($before['content_hash'], $after['content_hash']);
        self::assertEquals($before['taxonomy'][0]['labels'], $after['taxonomy'][0]['labels']);
        self::assertSame('Heart health', $after['taxonomy'][0]['display_labels']->en);
        self::assertSame('Arabic label', $after['taxonomy'][0]['display_labels']->ar);
        self::assertEquals($version, DB::table('article_term_versions')->find($version->id));
        self::assertEquals($row, DB::table('article_versions')->find($row->id));
        $term = $this->appendTermFixture($term, $actor, true);
        $new = DB::table('article_term_versions')->where('term_id', $term->id)->where('version', 2)->first();
        self::assertArrayNotHasKey('display_labels', $reader->termResource($reader->term($term, $new)));
        self::assertSame(1, DB::table('audit_events')->where('action', 'admin.article_term.localized_label_imported')->count());
        $this->expectException(UnexpectedValueException::class);
        $labels->importApproved([array_replace($entry, ['en' => 'Changed label'])], $actor);
    }

    public function test_draft_or_stale_source_manifest_rolls_back_every_entry(): void
    {
        $actor = User::factory()->rootAdmin()->create();
        $term = $this->termFixture($actor);
        $version = DB::table('article_term_versions')->where('term_id', $term->id)->first();
        $entry = ['term_id' => $term->public_id, 'term_version_id' => $version->public_id,
            'source_sha256' => hash('sha256', $version->labels), 'status' => 'approved', 'ar' => 'Arabic label'];
        try {
            app(ArticleDisplayLabels::class)->importApproved([$entry, array_replace($entry, ['status' => 'draft'])], $actor);
            self::fail('Draft was accepted');
        } catch (UnexpectedValueException) {
            self::assertSame(0, DB::table('article_term_localized_labels')->count());
            self::assertSame(0, DB::table('audit_events')->where('action', 'admin.article_term.localized_label_imported')->count());
        }
        $this->expectException(UnexpectedValueException::class);
        app(ArticleDisplayLabels::class)->importApproved([array_replace($entry, ['source_sha256' => str_repeat('0', 64)])], $actor);
    }
}
