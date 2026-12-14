<?php

namespace Tests\Feature\Api\ArticleAssignments;

use App\Models\User;
use Tests\Support\ArticleAssignmentsTestCase;

final class RootAdminArticleAssignmentsTest extends ArticleAssignmentsTestCase
{
    public function test_root_admin_cannot_use_clinical_assignment_or_owner_routes(): void
    {
        $visit = $this->visit();
        $article = $this->published();
        $this->assign($visit, $article);

        $this->actingAs(User::factory()->rootAdmin()->create(), 'sanctum');
        $this->getJson($this->path($visit).'?assigned=1')
            ->assertForbidden()->assertJsonMissingPath('data.0');
        $this->putJson($this->path($visit, $article), ['assigned' => false])->assertForbidden();
        $this->getJson('/api/my/articles?assigned=1')->assertForbidden();
        $this->getJson('/api/doctor/reservations/'.$visit->public_id.'/medical-requests')->assertForbidden();
        $this->assertSame([$article->id], $this->assignments($visit->user));
        $this->assertDatabaseCount('audit_events', 1);
    }
}
