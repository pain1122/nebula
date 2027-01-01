<?php

namespace Tests\Feature\Api;

use App\Models\User;
use App\Services\Content\ArticleAudienceIndex;
use App\Services\Content\ArticleContent;
use App\Services\Content\ArticleSnapshots;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\Support\ArticleReadFixtures;
use Tests\Support\IsolatedArticleApplication;
use Tests\TestCase;

class PatientArticleAudienceReadTest extends TestCase
{
    use ArticleReadFixtures;
    use IsolatedArticleApplication;
    use RefreshDatabase;

    private function article(User $actor, string $language, string $slug, array $terms): object
    {
        $article = $this->articleFixture($actor, $slug, $terms);
        $content = app(ArticleContent::class);
        $snapshots = app(ArticleSnapshots::class);
        $prepared = $content->prepare(['audience_language' => $language, 'translations' => [
            'en' => ['title' => 'English retained '.$slug, 'body_html' => '<p>English</p>'],
            'fa' => ['title' => 'Farsi '.$slug, 'body_html' => '<p>Farsi</p>'],
            'ar' => ['title' => 'Arabic '.$slug, 'body_html' => '<p>Arabic</p>'],
        ]]);
        $references = [];
        $links = [];
        foreach ($terms as $term) {
            $version = DB::table('article_term_versions')->where('term_id', $term->id)->where('version', $term->current_version)->first();
            $references[] = $snapshots->term($term, $version);
            $links[$term->id] = $version->id;
        }
        usort($references, fn ($a, $b) => strcmp($a['id'], $b['id']));
        $id = DB::table('article_versions')->insertGetId(['article_id' => $article->id, 'public_id' => strtolower((string) Str::ulid()),
            'version' => 2, 'schema_version' => 4, 'audience_language' => $language,
            'translations' => json_encode($prepared['translations'], JSON_THROW_ON_ERROR), 'health_catalog_version' => $prepared['health_catalog_version'],
            'health_references' => '[]', 'source_links' => '[]', 'content_hash' => $content->hash($prepared, $references), 'actor_user_id' => $actor->id, 'recorded_at' => now()]);
        foreach ($links as $term => $version) {
            DB::table('article_version_terms')->insert(['article_version_id' => $id, 'term_id' => $term, 'term_version_id' => $version]);
        }
        DB::table('articles')->where('id', $article->id)->update(['working_version' => 2]);

        return $this->publishFixture(DB::table('articles')->find($article->id), $actor);
    }

    private function patient(bool $index = true): void
    {
        if ($index) {
            app(ArticleAudienceIndex::class)->backfill();
        }
        config(['article_content.enabled' => true, 'article_content.audience_enabled' => true]);
        $patient = User::factory()->create();
        $patient->assignRole('patient');
        $this->actingAs($patient);
    }

    public function test_presence_transition_reprojects_only_language_availability_without_rewriting_old_versions(): void
    {
        $author = User::factory()->admin()->create();
        $article = $this->article($author, 'ar', 'retained-multilingual', []);
        $this->patient();
        $version = DB::table('article_versions')->where('article_id', $article->id)->where('version', 2)->first();
        $url = '/api/my/articles/'.$article->public_id;
        $this->getJson($url.'?language=en')->assertNotFound();
        $index = app(ArticleAudienceIndex::class);
        $this->assertSame(['checked' => 1, 'changed' => 1, 'applied' => false], $index->reprojectTranslationPresence());
        $this->assertSame(['checked' => 1, 'changed' => 1, 'applied' => true], $index->reprojectTranslationPresence(true));
        $this->assertSame((array) $version, (array) DB::table('article_versions')->find($version->id));
        $this->assertSame(['checked' => 1, 'changed' => 0, 'applied' => true], $index->reprojectTranslationPresence(true));
        config(['article_content.translation_presence_enabled' => true]);
        foreach (['en', 'fa', 'ar'] as $language) {
            $this->getJson($url.'?language='.$language)->assertOk()->assertJsonPath('data.content_language', $language);
            $this->getJson('/api/my/articles?language='.$language)->assertOk()->assertJsonPath('meta.pagination.total', 1);
        }
    }

    public function test_patient_routes_filter_before_count_search_category_and_related(): void
    {
        $author = User::factory()->admin()->create();
        $sharedTerm = $this->termFixture($author, 'category', 'shared-category', 'Shared');
        $faTerm = $this->termFixture($author, 'category', 'farsi-only', 'Farsi');
        $ar = $this->article($author, 'ar', 'arabic-first', [$sharedTerm]);
        $ar2 = $this->article($author, 'ar', 'arabic-second', [$sharedTerm]);
        $this->article($author, 'en', 'english-first', [$sharedTerm]);
        $fa = $this->article($author, 'fa', 'farsi-first', [$faTerm]);
        $this->patient();
        $this->getJson('/api/my/articles?language=ar&per_page=1')->assertOk()
            ->assertJsonPath('meta.pagination.total', 2)->assertJsonCount(1, 'data')->assertJsonPath('data.0.content_language', 'ar');
        $this->getJson('/api/my/articles?language=ar&q=English%20retained')->assertOk()->assertJsonPath('meta.pagination.total', 0);
        $this->getJson('/api/my/articles?language=ar&category_id='.$faTerm->public_id)->assertOk()->assertJsonPath('meta.pagination.total', 0);
        $this->getJson('/api/my/article-taxonomies?kind=category&language=ar')->assertOk()->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $sharedTerm->public_id);
        $this->getJson('/api/my/article-taxonomies?kind=category&language=ar&options=1')->assertOk()->assertJsonCount(1, 'data');
        $this->getJson('/api/my/articles/'.$ar->public_id.'?language=fa')->assertNotFound();
        $this->getJson('/api/my/articles/'.$fa->public_id.'?language=ar')->assertNotFound();
        $this->getJson('/api/my/articles/'.$ar->public_id.'?language=ar&include_related=1')->assertOk()
            ->assertJsonPath('data.content_language', 'ar')->assertJsonPath('data.fallback_used', false)
            ->assertJsonCount(1, 'data.related.items')->assertJsonPath('data.related.items.0.id', $ar2->public_id);
        $this->getJson('/api/my/articles?language=de')->assertUnprocessable();
        $pin = DB::table('article_versions')->where('article_id', $ar->id)->where('version', 2)->value('public_id');
        $this->getJson('/api/my/articles/'.$ar->public_id.'/documents?version_id='.$pin.'&language=ar')->assertOk()->assertJsonCount(0, 'data');
        $this->getJson('/api/my/articles/'.$ar->public_id.'/documents?version_id='.$pin.'&language=en')->assertNotFound();
    }

    public function test_approved_projection_switches_real_patient_labels_without_translation_of_the_article(): void
    {
        $author = User::factory()->rootAdmin()->create();
        $category = $this->termFixture($author, 'category', 'localized-label-proof');
        DB::table('article_term_versions')->where('term_id', $category->id)->update(['labels' => json_encode(['fa' => 'Original Farsi label'], JSON_THROW_ON_ERROR)]);
        $version = DB::table('article_term_versions')->where('term_id', $category->id)->first();
        $ar = $this->article($author, 'ar', 'arabic-label-projection', [$category]);
        app(\App\Services\Content\ArticleDisplayLabels::class)->importApproved([[
            'term_id' => $category->public_id, 'term_version_id' => $version->public_id,
            'source_sha256' => hash('sha256', $version->labels), 'status' => 'approved', 'en' => 'English label', 'ar' => 'Arabic label',
        ]], $author);
        $this->patient();
        config(['article_content.localized_labels_enabled' => true]);
        foreach (['en' => 'English label', 'fa' => 'Original Farsi label', 'ar' => 'Arabic label'] as $locale => $label) {
            $query = '&language=ar&label_language='.$locale;
            $this->getJson('/api/my/article-taxonomies?kind=category'.$query)->assertOk()->assertJsonPath('data.0.label', $label);
            $this->getJson('/api/my/article-taxonomies?kind=category&options=1'.$query)->assertOk()->assertJsonPath('data.0.label', $label);
            $this->getJson('/api/my/articles?per_page=1'.$query)->assertOk()->assertJsonPath('data.0.content_language', 'ar')
                ->assertJsonPath('data.0.categories.0.label', $label)->assertJsonPath('data.0.title', 'Arabic arabic-label-projection');
        }
        $this->getJson('/api/my/article-taxonomies?kind=category&language=ar&label_language=en&q=English%20label')->assertOk()->assertJsonCount(1, 'data');
        $reader = app(\App\Services\Content\PatientArticleRead::class);
        $saved = [['id' => $category->public_id, 'labels' => ['fa' => 'Original Farsi label']]];
        self::assertSame('English label', $reader->savedRecommendationCategories($saved, 'ar', 'en')[0]['label']);
        $historical = [['id' => $category->public_id, 'labels' => ['fa' => 'Different historical source']]];
        self::assertSame('Different historical source', $reader->savedRecommendationCategories($historical, 'ar', 'en')[0]['label']);
        $this->getJson('/api/my/articles/'.$ar->public_id.'?language=en&label_language=ar')->assertNotFound();
    }

    public function test_panel_label_language_changes_metadata_without_changing_article_audience(): void
    {
        $author = User::factory()->admin()->create();
        $category = $this->termFixture($author, 'category', 'label-proof', 'English label');
        $ar = $this->article($author, 'ar', 'arabic-label-proof', [$category]);
        $labels = json_decode(DB::table('article_term_versions')->where('term_id', $category->id)->value('labels'), true, flags: JSON_THROW_ON_ERROR);
        $this->patient();
        foreach (['en', 'fa'] as $labelLanguage) {
            $query = '?language=ar&label_language='.$labelLanguage;
            $this->getJson('/api/my/articles'.$query)->assertOk()->assertJsonPath('meta.pagination.total', 1)
                ->assertJsonPath('data.0.content_language', 'ar')->assertJsonPath('data.0.categories.0.label', $labels[$labelLanguage]);
            $this->getJson('/api/my/articles/'.$ar->public_id.$query)->assertOk()->assertJsonPath('data.content_language', 'ar')
                ->assertJsonPath('data.categories.0.label', $labels[$labelLanguage]);
            $this->getJson('/api/my/article-taxonomies?kind=category&options=1&language=ar&label_language='.$labelLanguage)
                ->assertOk()->assertJsonPath('data.0.label', $labels[$labelLanguage]);
        }
        $this->getJson('/api/my/articles?language=ar&label_language=de')->assertUnprocessable();
        $this->getJson('/api/my/articles/'.$ar->public_id.'?language=en&label_language=ar')->assertNotFound();
    }

    public function test_education_tree_and_direct_detail_respect_audience_while_legacy_remains_bilingual(): void
    {
        $author = User::factory()->admin()->create();
        $root = $this->termFixture($author, 'category', 'sapiba-edu-pedu', 'Patient education');
        $arTerm = $this->termFixture($author, 'category', 'sapiba-edu-ar-child', 'Arabic', $root);
        $faTerm = $this->termFixture($author, 'category', 'sapiba-edu-fa-child', 'Farsi', $root);
        $tag = $this->termFixture($author, 'tag', 'sapiba-education', 'Education');
        $ar = $this->article($author, 'ar', 'arabic-education', [$arTerm, $tag]);
        $this->article($author, 'fa', 'farsi-education', [$faTerm, $tag]);
        $legacy = $this->publishFixture($this->articleFixture($author, 'legacy-bilingual'), $author);
        $this->patient();
        $this->getJson('/api/my/education/sections/pedu?language=ar')->assertOk()
            ->assertJsonCount(1, 'meta.education.children')->assertJsonPath('meta.education.children.0.id', $arTerm->public_id);
        $this->getJson('/api/my/education/sections/pedu?language=ar&category_id='.$faTerm->public_id)->assertNotFound();
        $this->getJson('/api/my/education/sections/pedu?language=ar&category_id='.$arTerm->public_id)->assertOk()
            ->assertJsonPath('meta.pagination.total', 1)->assertJsonPath('data.0.id', $ar->public_id);
        $this->getJson('/api/my/education/articles/'.$ar->public_id.'?language=fa')->assertNotFound();
        $this->getJson('/api/my/education/articles/'.$ar->public_id.'?language=ar')->assertOk();
        $this->getJson('/api/my/articles/'.$legacy->public_id.'?language=fa')->assertOk();
        $this->getJson('/api/my/articles/'.$legacy->public_id.'?language=en')->assertOk();
        $this->getJson('/api/my/articles/'.$legacy->public_id.'?language=ar')->assertNotFound();
    }

    public function test_bookmarks_are_language_scoped_without_losing_saved_history(): void
    {
        $author = User::factory()->admin()->create();
        $ar = $this->article($author, 'ar', 'arabic-saved', []);
        $this->patient();
        $base = '/api/my/article-bookmarks';
        $url = $base.'/'.$ar->public_id;
        $this->putJson($url, ['saved' => true, 'language' => 'en'])->assertNotFound();
        $this->assertDatabaseCount('patient_article_bookmarks', 0);
        $this->putJson($url, ['saved' => true, 'language' => 'ar'])->assertOk();
        $this->getJson($base.'?language=ar')->assertOk()->assertJsonPath('data.article_ids', [$ar->public_id]);
        $this->getJson($base.'?language=fa')->assertOk()->assertJsonPath('data.article_ids', []);
        $this->getJson('/api/my/articles?bookmarked=1&language=fa')->assertOk()->assertJsonPath('meta.pagination.total', 0);
        $this->getJson('/api/my/articles?bookmarked=1&language=ar')->assertOk()->assertJsonPath('meta.pagination.total', 1);
        $this->assertDatabaseCount('patient_article_bookmarks', 1);
        $this->putJson($url, ['saved' => false, 'language' => 'fa'])->assertOk();
        $this->assertDatabaseCount('patient_article_bookmarks', 0);
    }

    public function test_unindexed_published_version_refuses_patient_read(): void
    {
        $author = User::factory()->admin()->create();
        $this->article($author, 'ar', 'arabic-first', []);
        $this->patient(index: false);
        $this->getJson('/api/my/articles?language=ar')->assertStatus(503);
    }
}
