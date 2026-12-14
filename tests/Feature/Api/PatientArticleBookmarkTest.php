<?php

namespace Tests\Feature\Api;

use App\Models\AuditEvent;
use App\Models\Reservation;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use RuntimeException;
use Tests\Support\ArticleReadFixtures;
use Tests\Support\IsolatedArticleApplication;
use Tests\TestCase;

class PatientArticleBookmarkTest extends TestCase
{
    use ArticleReadFixtures;
    use IsolatedArticleApplication;
    use RefreshDatabase;

    private function fixture(): array
    {
        config(['article_content.enabled' => true]);
        $author = User::factory()->admin()->create();
        $article = $this->publishFixture($this->articleFixture($author), $author);
        $patient = User::factory()->create();
        $patient->assignRole('patient');
        $this->actingAs($patient);

        return [$patient, $article, $author];
    }

    public function test_absolute_save_is_idempotent_and_owner_scoped_with_metadata_audit(): void
    {
        [$patient, $article] = $this->fixture();
        $url = '/api/my/article-bookmarks/'.$article->public_id;
        $this->putJson($url, ['saved' => true])->assertOk()->assertHeader('Cache-Control', 'no-store, private')->assertJsonPath('data.saved', true);
        $this->putJson($url, ['saved' => true])->assertOk();
        $this->assertDatabaseCount('patient_article_bookmarks', 1);
        $this->assertDatabaseCount('audit_events', 1);
        $audit = AuditEvent::firstOrFail();
        $this->assertSame(['saved' => false], $audit->before);
        $this->assertSame(['saved' => true], $audit->after);
        $this->getJson('/api/my/article-bookmarks')->assertOk()->assertJsonPath('data.owner_id', $patient->id)
            ->assertJsonPath('data.article_ids', [$article->public_id]);
        $other = User::factory()->create();
        $other->assignRole('patient');
        $this->actingAs($other)->getJson('/api/my/article-bookmarks')->assertOk()->assertJsonPath('data.article_ids', []);
        $this->getJson('/api/my/articles?bookmarked=1')->assertOk()->assertJsonCount(0, 'data');
        $this->putJson($url, ['saved' => false])->assertOk();
        $this->assertDatabaseCount('patient_article_bookmarks', 1);
        $this->actingAs($patient)->putJson($url, ['saved' => false])->assertOk();
        $this->putJson($url, ['saved' => false])->assertOk();
        $this->assertDatabaseCount('patient_article_bookmarks', 0);
        $this->assertDatabaseCount('audit_events', 2);
    }

    public function test_saved_archive_combines_publication_search_category_and_paging_without_draft_leaks(): void
    {
        [$patient, $article, $author] = $this->fixture();
        $category = $this->termFixture($author, 'category');
        $second = $this->publishFixture($this->articleFixture($author, 'second', [$category], 'Published second'), $author);
        foreach ([$article, $second] as $row) {
            $this->putJson('/api/my/article-bookmarks/'.$row->public_id, ['saved' => true])->assertOk();
        }
        $this->appendArticleFixture($second, $author, [], 'PRIVATE DRAFT');
        $query = '/api/my/articles?bookmarked=1&category_id='.$category->public_id.'&q=Published&per_page=1';
        $this->getJson($query)->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.id', $second->public_id)
            ->assertJsonPath('data.0.title', 'Published second')->assertDontSee('PRIVATE DRAFT');
        DB::table('articles')->where('id', $second->id)->update(['archived_at' => now()]);
        $this->getJson($query)->assertOk()->assertJsonCount(0, 'data');
        $this->putJson('/api/my/article-bookmarks/'.$second->public_id, ['saved' => true])->assertNotFound();
        $this->putJson('/api/my/article-bookmarks/'.$second->public_id, ['saved' => false])->assertOk();
        $this->assertDatabaseCount('patient_article_bookmarks', 1);
    }

    public function test_drafts_unknown_fields_and_non_boolean_values_cannot_create_bookmarks(): void
    {
        [, $article, $author] = $this->fixture();
        $draft = $this->articleFixture($author, 'unpublished');
        $this->putJson('/api/my/article-bookmarks/'.$draft->public_id, ['saved' => true])->assertNotFound();
        $url = '/api/my/article-bookmarks/'.$article->public_id;
        foreach ([['saved' => 'true'], ['saved' => true, 'user_id' => 42], [], ['saved' => null]] as $body) {
            $this->putJson($url, $body)->assertUnprocessable();
        }
        $this->getJson('/api/my/article-bookmarks?user_id=42')->assertUnprocessable();
        $this->assertDatabaseCount('patient_article_bookmarks', 0);
        $this->assertDatabaseCount('audit_events', 0);
    }

    public function test_roles_and_current_account_state_are_checked_before_private_reads_or_writes(): void
    {
        [$patient, $article] = $this->fixture();
        foreach (['doctor', 'admin', 'root-admin'] as $role) {
            $user = User::factory()->create();
            $user->assignRole($role);
            $this->actingAs($user)->getJson('/api/my/article-bookmarks')->assertForbidden();
            $this->putJson('/api/my/article-bookmarks/'.$article->public_id, ['saved' => true])->assertForbidden();
        }
        $this->actingAs($patient);
        $patient->assignRole('admin');
        $this->getJson('/api/my/article-bookmarks')->assertForbidden();
        $this->assertDatabaseCount('patient_article_bookmarks', 0);
        $this->assertDatabaseCount('audit_events', 0);
    }

    public function test_audit_failure_rolls_back_membership_without_clearing_immutable_guards(): void
    {
        [, $article] = $this->fixture();
        $refuse = true;
        AuditEvent::creating(function () use (&$refuse): void {
            if ($refuse) {
                throw new RuntimeException('Synthetic audit failure');
            }
        });
        try {
            $this->putJson('/api/my/article-bookmarks/'.$article->public_id, ['saved' => true])->assertStatus(503);
            $this->assertDatabaseCount('patient_article_bookmarks', 0);
            $this->assertDatabaseCount('audit_events', 0);
        } finally {
            $refuse = false;
        }
    }

    public function test_populated_rollback_refuses_and_missing_schema_does_not_break_general_reading(): void
    {
        [, $article] = $this->fixture();
        $migration = require database_path('migrations/2026_11_17_000001_create_patient_article_bookmarks_table.php');
        $this->putJson('/api/my/article-bookmarks/'.$article->public_id, ['saved' => true])->assertOk();
        try {
            $migration->down();
            $this->fail('Populated rollback must refuse.');
        } catch (RuntimeException $error) {
            $this->assertStringContainsString('Populated bookmarks', $error->getMessage());
        }
        $this->assertDatabaseCount('patient_article_bookmarks', 1);
        $this->putJson('/api/my/article-bookmarks/'.$article->public_id, ['saved' => false])->assertOk();
        $migration->down();
        $this->assertFalse(Schema::hasTable('patient_article_bookmarks'));
        $this->getJson('/api/my/articles')->assertOk()->assertJsonCount(1, 'data');
        $this->getJson('/api/my/articles?bookmarked=1')->assertStatus(503);
        $this->getJson('/api/my/article-bookmarks')->assertStatus(503);
        $migration->up();
    }

    public function test_reservation_date_link_filters_only_the_current_owner(): void
    {
        [$patient] = $this->fixture();
        $own = Reservation::factory()->create(['user_id' => $patient->id]);
        $other = Reservation::factory()->create();
        $this->getJson('/api/my/reservations?reservation='.$own->public_id)->assertOk()
            ->assertJsonCount(1, 'data.data')->assertJsonPath('data.data.0.public_id', $own->public_id);
        $this->getJson('/api/my/reservations?reservation='.$other->public_id)->assertOk()->assertJsonCount(0, 'data.data');
        $this->getJson('/api/my/reservations?reservation=42')->assertUnprocessable();
    }

    public function test_guest_and_stale_patient_authority_cannot_read_or_save(): void
    {
        config(['article_content.enabled' => true]);
        $this->getJson('/api/my/article-bookmarks')->assertUnauthorized();
        [$patient, $article] = $this->fixture();
        $patient->load('roles');
        DB::table('users')->where('id', $patient->id)->update(['account_state' => 'suspended']);
        $this->getJson('/api/my/article-bookmarks')->assertForbidden();
        $this->putJson('/api/my/article-bookmarks/'.$article->public_id, ['saved' => true])->assertForbidden();
        $this->assertDatabaseCount('patient_article_bookmarks', 0);
    }
}
