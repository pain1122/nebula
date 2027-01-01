<?php

namespace Tests\Feature\Api;

use App\Models\User;
use App\Services\Content\SapibaEducationCatalog;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\Support\ArticleReadFixtures;
use Tests\Support\IsolatedArticleApplication;
use Tests\TestCase;

class PatientEducationReadTest extends TestCase
{
    use ArticleReadFixtures;
    use IsolatedArticleApplication;
    use RefreshDatabase;

    public function test_education_uses_its_own_category_placements_and_published_articles(): void
    {
        config(['article_content.enabled' => true]);
        $author = User::factory()->admin()->create();
        $education = $this->termFixture($author, 'tag', SapibaEducationCatalog::ARTICLE_TAG, 'Sapiba education');
        $selfcare = $this->termFixture($author, 'category', 'selfcare', 'Self-care');
        $oldChild = $this->termFixture($author, 'category', 'heart-disease', 'Regular cardiovascular', $selfcare);
        $child = $this->termFixture($author, 'category', 'sapiba-edu-heart-disease', 'Edu cardiovascular', $selfcare);
        $nested = $this->termFixture($author, 'category', 'sapiba-edu-recovery', 'Recovery', $child);
        $humanBody = $this->termFixture($author, 'category', 'sapiba-edu-human-body', 'Human body');
        $regular = $this->publishFixture($this->articleFixture($author, 'regular-reading', [$child], 'Regular reading'), $author);
        $edu = $this->publishFixture($this->articleFixture($author, 'edu-reading', [$education, $child, $humanBody], 'Edu reading'), $author);
        $this->articleFixture($author, 'edu-draft', [$education, $child], 'Unpublished education');
        $this->actingAs(User::factory()->patient()->create());

        $section = '/api/my/education/sections/selfcare';
        $this->getJson($section)->assertOk()->assertJsonCount(1, 'meta.education.children')
            ->assertJsonPath('meta.education.children.0.id', $child->public_id)->assertJsonCount(0, 'data')
            ->assertDontSee($oldChild->public_id)->assertHeader('Cache-Control', 'no-store, private');
        $this->getJson($section.'?category_id='.$child->public_id.'&language=fa')->assertOk()
            ->assertJsonPath('meta.education.trail.0.id', $child->public_id)
            ->assertJsonPath('meta.education.children.0.id', $nested->public_id)
            ->assertJsonPath('data.0.content_language', 'fa')->assertJsonPath('data.0.id', $edu->public_id)
            ->assertJsonCount(1, 'data')->assertDontSee('Unpublished education');
        $this->getJson($section.'?category_id='.$nested->public_id)->assertOk()
            ->assertJsonPath('meta.education.trail.0.id', $child->public_id)
            ->assertJsonPath('meta.education.trail.1.id', $nested->public_id);
        $this->getJson($section.'?category_id='.$oldChild->public_id)->assertNotFound();
        $this->getJson($section.'?category_id='.$humanBody->public_id)->assertNotFound();
        $this->getJson('/api/my/education/sections/human-body')->assertOk()->assertJsonPath('data.0.id', $edu->public_id);

        $this->getJson('/api/my/articles?category_id='.$child->public_id)->assertOk()->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $regular->public_id)->assertDontSee('Edu reading');
        $this->getJson('/api/my/article-taxonomies?kind=tag')->assertOk()->assertJsonCount(0, 'data');
        $this->getJson('/api/my/article-taxonomies?kind=category&options=1')->assertOk()
            ->assertJsonCount(1, 'data')->assertJsonPath('data.0.id', $child->public_id)
            ->assertDontSee($humanBody->public_id);
        $this->getJson('/api/my/articles/'.$edu->public_id)->assertNotFound();
        $this->getJson('/api/my/education/articles/'.$regular->public_id)->assertNotFound();
        $this->getJson('/api/my/education/articles/'.$edu->public_id)->assertOk()->assertJsonPath('data.title', 'Edu reading')
            ->assertJsonPath('data.body_html', '<p>Synthetic educational content.</p>');
    }

    public function test_staff_preview_uses_the_published_education_article_without_mixing_catalogues(): void
    {
        config(['article_content.enabled' => true]);
        $author = User::factory()->admin()->create();
        $marker = $this->termFixture($author, 'tag', SapibaEducationCatalog::ARTICLE_TAG);
        $category = $this->termFixture($author, 'category', 'surgery');
        $education = $this->publishFixture($this->articleFixture($author, 'education-preview', [$marker, $category]), $author);
        $related = $this->publishFixture($this->articleFixture($author, 'education-related', [$marker, $category]), $author);
        $regular = $this->publishFixture($this->articleFixture($author, 'regular-preview', [$category]), $author);
        $draft = $this->articleFixture($author, 'education-unpublished', [$marker, $category]);
        $path = '/api/my/articles/'.$education->public_id;
        $this->actingAs($author)->getJson($path.'?language=fa&include_related=1&source_thumbnails=1')->assertOk()
            ->assertJsonPath('data.id', $education->public_id)->assertJsonPath('data.content_language', 'fa')
            ->assertJsonCount(1, 'data.related.items')->assertJsonPath('data.related.items.0.id', $related->public_id);
        $this->getJson('/api/my/articles?language=fa')->assertOk()->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $regular->public_id);
        $this->getJson('/api/my/articles/'.$draft->public_id.'?language=fa')->assertNotFound();
        $this->actingAs(User::factory()->patient()->create())->getJson($path.'?language=fa')->assertNotFound();
        $this->getJson('/api/my/education/articles/'.$education->public_id.'?language=fa')->assertOk();
    }

    public function test_category_search_matches_only_published_education_articles_in_the_selected_category(): void
    {
        config(['article_content.enabled' => true]);
        $author = User::factory()->admin()->create();
        $marker = $this->termFixture($author, 'tag', SapibaEducationCatalog::ARTICLE_TAG);
        $root = $this->termFixture($author, 'category', 'selfcare');
        $category = $this->termFixture($author, 'category', 'sapiba-edu-heart', 'Heart', $root);
        $other = $this->termFixture($author, 'category', 'sapiba-edu-children', 'Children', $root);
        $title = '100% care_guide';
        $match = $this->publishFixture($this->articleFixture($author, 'edu-match', [$marker, $category], $title), $author);
        $related = $this->publishFixture($this->articleFixture($author, 'edu-wildcards', [$marker, $category], '100x careXguide'), $author);
        $this->publishFixture($this->articleFixture($author, 'edu-other-category', [$marker, $other], $title), $author);
        $this->publishFixture($this->articleFixture($author, 'ordinary-match', [$category], $title), $author);
        $this->articleFixture($author, 'edu-unpublished-match', [$marker, $category], $title);
        $this->actingAs(User::factory()->patient()->create());

        $section = '/api/my/education/sections/selfcare';
        $query = $section.'?category_id='.$category->public_id;
        $this->getJson($query.'&q='.rawurlencode('100% care_'))->assertOk()
            ->assertJsonPath('meta.pagination.total', 1)->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $match->public_id);
        $this->getJson($query.'&q=missing')->assertOk()->assertJsonCount(0, 'data');
        $this->getJson($section.'?q=care')->assertUnprocessable();
        $this->getJson($query.'&q='.str_repeat('a', 121))->assertUnprocessable();
        $this->getJson('/api/my/education/articles/'.$match->public_id.'?include_related=1&category_id='.$category->public_id)
            ->assertOk()->assertJsonCount(1, 'data.related.items')->assertJsonPath('data.related.items.0.id', $related->public_id);
    }

    public function test_additional_topics_reuses_categories_for_articles_outside_the_main_sections(): void
    {
        config(['article_content.enabled' => true]);
        $author = User::factory()->admin()->create();
        $marker = $this->termFixture($author, 'tag', SapibaEducationCatalog::ARTICLE_TAG);
        $selfcare = $this->termFixture($author, 'category', 'selfcare');
        $selfcareChild = $this->termFixture($author, 'category', 'sapiba-edu-heart', 'Heart', $selfcare);
        $surgery = $this->termFixture($author, 'category', 'surgery', 'General surgery');
        $recovery = $this->termFixture($author, 'category', 'sapiba-edu-recovery', 'Recovery', $surgery);
        $empty = $this->termFixture($author, 'category', 'sapiba-edu-empty');
        $included = $this->publishFixture($this->articleFixture($author, 'edu-recovery', [$marker, $recovery], 'Recovery guide'), $author);
        $uncategorized = $this->publishFixture($this->articleFixture($author, 'edu-no-category', [$marker]), $author);
        $dual = $this->publishFixture($this->articleFixture($author, 'edu-main-and-other', [$marker, $selfcareChild, $recovery]), $author);
        $this->publishFixture($this->articleFixture($author, 'ordinary-recovery', [$recovery]), $author);
        $this->articleFixture($author, 'unpublished-recovery', [$marker, $empty]);

        $path = '/api/my/education/sections/additional-topics';
        $this->getJson($path)->assertUnauthorized();
        $this->actingAs(User::factory()->patient()->create());
        $this->getJson($path)->assertOk()->assertHeader('Cache-Control', 'no-store, private')
            ->assertJsonCount(1, 'meta.education.children')->assertJsonPath('meta.education.children.0.id', $surgery->public_id)
            ->assertJsonCount(1, 'data')->assertJsonPath('data.0.id', $uncategorized->public_id);
        $this->getJson($path.'?category_id='.$surgery->public_id)->assertOk()->assertJsonCount(0, 'data')
            ->assertJsonPath('meta.education.children.0.id', $recovery->public_id);
        $this->getJson($path.'?category_id='.$recovery->public_id.'&q=Recovery')->assertOk()
            ->assertJsonPath('meta.education.trail.0.id', $surgery->public_id)
            ->assertJsonPath('meta.education.trail.1.id', $recovery->public_id)
            ->assertJsonCount(1, 'data')->assertJsonPath('data.0.id', $included->public_id);
        $this->getJson($path.'?category_id='.$selfcareChild->public_id)->assertNotFound();
        $this->getJson($path.'?category_id='.$empty->public_id)->assertNotFound();
        $this->getJson('/api/my/education/sections/selfcare?category_id='.$selfcareChild->public_id)->assertOk()
            ->assertJsonCount(1, 'data')->assertJsonPath('data.0.id', $dual->public_id);
    }

    public function test_leaf_sections_list_articles_and_reject_invalid_requests(): void
    {
        config(['article_content.enabled' => true]);
        $author = User::factory()->admin()->create();
        $marker = $this->termFixture($author, 'tag', SapibaEducationCatalog::ARTICLE_TAG);
        $root = $this->termFixture($author, 'category', 'sapiba-edu-followup');
        foreach (['First', 'Second'] as $label) {
            $this->publishFixture($this->articleFixture($author, 'edu-'.strtolower($label), [$marker, $root], $label), $author);
        }
        $section = '/api/my/education/sections/followup';
        $this->getJson($section)->assertUnauthorized();
        $this->actingAs(User::factory()->doctor()->create())->getJson($section)->assertForbidden();
        $this->actingAs(User::factory()->patient()->create())->getJson($section.'?per_page=1&page=2')->assertOk()
            ->assertJsonCount(0, 'meta.education.children')->assertJsonCount(1, 'data')
            ->assertJsonPath('meta.pagination.current_page', 2)->assertJsonPath('meta.pagination.total', 2);
        $this->getJson('/api/my/education/sections/staff')->assertNotFound();
        $this->getJson($section.'?per_page=25')->assertUnprocessable();
        $this->getJson($section.'?category_id[]=invalid')->assertUnprocessable();
        $this->getJson('/api/my/education/sections/pedu')->assertOk()->assertJsonCount(0, 'data');
    }

    public function test_local_education_cover_follows_the_source_binding_and_article_access(): void
    {
        config(['article_content.enabled' => true, 'article_content.sapiba_local_thumbnails_enabled' => true]);
        $admin = User::factory()->admin()->create();
        $marker = $this->termFixture($admin, 'tag', SapibaEducationCatalog::ARTICLE_TAG);
        $category = $this->termFixture($admin, 'category', 'sapiba-edu-followup');
        $article = $this->articleFixture($admin, 'education-cover', [$marker, $category]);
        $run = (string) Str::uuid();
        $hash = hash('sha256', 'education cover fixture');
        DB::table('article_import_runs')->insert([
            'id' => $run, 'actor_user_id' => $admin->id, 'source_instance' => 'sapiba-edu-wordpress',
            'initial_catalog_revision' => 0, 'created_at' => now(),
        ] + array_fill_keys(['package_sha256', 'export_set_hash', 'profile_hash', 'plan_hash', 'initial_target_snapshot_hash', 'initial_entities_hash'], $hash));
        DB::table('article_import_bindings')->insert([
            'source_instance' => 'sapiba-edu-wordpress', 'kind' => 'post', 'source_id' => 49478,
            'article_id' => $article->id, 'target_version' => 1, 'last_run_id' => $run,
            'publication_holds' => '[]', 'created_at' => now(), 'updated_at' => now(),
        ] + array_fill_keys(['source_hash', 'transform_hash', 'profile_hash', 'target_content_hash', 'target_state_hash'], $hash));

        $asset = strtolower((string) Str::ulid());
        $smaller = strtolower((string) Str::ulid());
        $smallBytes = "\xff\xd8\xff\xd9";
        $bytes = "\xff\xd8\0\xff\xd9";
        $directory = storage_path('app/private/sapiba-thumbnails');
        mkdir($directory, 0700, true);
        file_put_contents($directory.'/'.$asset.'.jpg', $bytes);
        file_put_contents($directory.'/'.$smaller.'.jpg', $smallBytes);
        file_put_contents($directory.'/edu-index.json', json_encode(['schema_version' => 1, 'files' => [$article->public_id => [
            'id' => $asset, 'source_id' => 49478, 'sha256' => hash('sha256', $bytes),
            'bytes' => strlen($bytes), 'width' => 400, 'height' => 600,
            'variants' => [[
                'id' => $smaller, 'sha256' => hash('sha256', $smallBytes),
                'bytes' => strlen($smallBytes), 'width' => 200, 'height' => 300,
            ]],
        ]]], JSON_THROW_ON_ERROR));

        try {
            $adminPath = '/api/admin/articles/'.$article->public_id;
            $this->actingAs($admin)->getJson($adminPath)->assertOk()->assertJsonPath('data.source_thumbnail_id', $asset)
                ->assertJsonPath('data.source_thumbnail_sizes.variants.0.id', $smaller);
            $this->getJson($adminPath.'/write-context')->assertOk()->assertJsonPath('data.current.source_thumbnail_id', $asset);
            $this->get($adminPath.'/source-thumbnail/'.$asset)->assertOk()->assertHeader('Content-Type', 'image/jpeg');
            $this->get($adminPath.'/source-thumbnail/'.$smaller)->assertOk()->assertHeader('Content-Type', 'image/jpeg');

            $this->app['auth']->forgetGuards();
            $this->actingAs(User::factory()->patient()->create());
            $courseArticle = '/api/my/education/articles/'.$article->public_id;
            $this->getJson($courseArticle)->assertNotFound();
            $this->getJson($adminPath.'/source-thumbnail/'.$asset)->assertForbidden();
            $this->getJson($adminPath.'/source-thumbnail/'.$smaller)->assertForbidden();

            $this->publishFixture($article, $admin);
            $media = $this->getJson('/api/my/education/sections/followup?language=fa')->assertOk()
                ->assertJsonPath('data.0.thumbnail.width', 400)->assertJsonMissingPath('data.0.thumbnail.variants')->json('data.0.thumbnail.content_path');
            $variant = $this->getJson($courseArticle.'?language=fa&cover_sizes=1')->assertOk()
                ->assertJsonPath('data.thumbnail.content_path', $media)
                ->assertJsonPath('data.thumbnail.variants.0.width', 200)
                ->assertJsonPath('data.thumbnail.variants.0.height', 300)->json('data.thumbnail.variants.0.content_path');
            $this->getJson('/api/my/education/sections/followup?language=fa&cover_sizes=1')->assertOk()
                ->assertJsonPath('data.0.thumbnail.variants.0.content_path', $variant);
            $this->assertSame($smallBytes, $this->get($variant)->assertOk()->streamedContent());
            $response = $this->get($media)->assertOk()->assertHeader('Content-Type', 'image/jpeg');
            $this->assertSame($bytes, $response->streamedContent());

            DB::table('article_import_bindings')->where('article_id', $article->id)->update(['source_id' => 49479]);
            $this->getJson($courseArticle)->assertOk()->assertJsonPath('data.thumbnail', null);
            $this->getJson($media)->assertNotFound();
            $this->getJson($variant)->assertNotFound();
        } finally {
            unlink($directory.'/'.$asset.'.jpg');
            unlink($directory.'/'.$smaller.'.jpg');
            unlink($directory.'/edu-index.json');
            rmdir($directory);
        }
    }
}
