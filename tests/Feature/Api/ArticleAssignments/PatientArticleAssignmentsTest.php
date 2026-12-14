<?php

namespace Tests\Feature\Api\ArticleAssignments;

use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\Support\ArticleAssignmentsTestCase;

final class PatientArticleAssignmentsTest extends ArticleAssignmentsTestCase
{
    public function test_owner_sees_deduplicated_published_articles_and_cannot_make_assignments(): void
    {
        $visit = $this->visit();
        $otherDoctor = $this->visit($visit->user);
        $foreign = $this->visit();
        $article = $this->published();
        $otherArticle = $this->published('activity', 'Activity');
        $this->assign($visit, $article);
        $this->assign($otherDoctor, $article);
        $this->assign($foreign, $otherArticle);
        $this->appendArticleFixture($article, $this->author, title: 'UNPUBLISHED EDIT');

        $this->actingAs($visit->user, 'sanctum');
        $this->getJson('/api/my/articles?assigned=1&language=en')
            ->assertOk()->assertHeader('Cache-Control', 'no-store, private')
            ->assertJsonCount(1, 'data')->assertJsonPath('data.0.id', $article->public_id)
            ->assertJsonPath('data.0.title', 'Heart health')->assertJsonMissingPath('data.0.doctor_profile_id')
            ->assertDontSee('UNPUBLISHED EDIT');
        $this->getJson('/api/my/articles?assigned=1&patient_id='.$foreign->user_id)->assertUnprocessable();
        $this->getJson($this->path($visit))->assertForbidden();
        $this->putJson($this->path($visit, $article), ['assigned' => false])->assertForbidden();
        $this->getJson('/api/reservations/'.$visit->public_id.'/medical-requests')->assertOk();

        DB::table('articles')->where('id', $article->id)->update(['archived_at' => now()]);
        $this->getJson('/api/my/articles?assigned=1')->assertOk()->assertJsonCount(0, 'data');
        $this->getJson('/api/my/articles/'.$article->public_id)->assertNotFound();
        $this->assertSame([$article->id], $this->assignments($visit->user));
    }

    public function test_assignment_storage_unavailability_is_scoped_to_the_assignment_filter(): void
    {
        $this->published();
        Schema::drop('patient_article_assignments');
        $this->actingAs(User::factory()->patient()->create(), 'sanctum');
        $this->getJson('/api/my/articles?assigned=1')->assertServiceUnavailable();
        $this->getJson('/api/my/articles')->assertOk()->assertJsonCount(1, 'data');
    }
}
