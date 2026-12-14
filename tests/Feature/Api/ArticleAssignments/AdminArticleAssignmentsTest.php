<?php

namespace Tests\Feature\Api\ArticleAssignments;

use App\Models\User;
use Tests\Support\ArticleAssignmentsTestCase;

final class AdminArticleAssignmentsTest extends ArticleAssignmentsTestCase
{
    public function test_admin_cannot_read_or_impersonate_a_doctors_assignment(): void
    {
        $visit = $this->visit();
        $article = $this->published();

        $this->actingAs(User::factory()->admin()->create(), 'sanctum');
        $this->getJson($this->path($visit))->assertForbidden()->assertJsonMissingPath('data.0');
        $this->putJson($this->path($visit, $article), ['assigned' => true, 'doctor_profile_id' => $visit->doctor_profile_id])
            ->assertForbidden();
        $this->getJson('/api/my/articles?assigned=1&patient_id='.$visit->user_id)->assertForbidden();
        $this->getJson('/api/doctor/reservations/'.$visit->public_id.'/medical-requests')->assertForbidden();
        $this->assertSame([], $this->assignments($visit->user));
        $this->assertDatabaseCount('audit_events', 0);
    }
}
