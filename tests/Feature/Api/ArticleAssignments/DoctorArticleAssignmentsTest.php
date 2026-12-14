<?php

namespace Tests\Feature\Api\ArticleAssignments;

use App\Enums\AccountState;
use App\Models\AuditEvent;
use App\Models\ReservationStatus;
use App\Services\AuditLogger;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\DB;
use Mockery\MockInterface;
use RuntimeException;
use Tests\Support\ArticleAssignmentsTestCase;

final class DoctorArticleAssignmentsTest extends ArticleAssignmentsTestCase
{
    public function test_assigned_doctors_see_and_manage_the_same_recommendations_across_visits(): void
    {
        $visit = $this->visit();
        $completed = $this->visit($visit->user, $visit->doctor, ReservationStatus::Completed);
        $otherVisit = $this->visit($visit->user);
        $article = $this->published();
        $this->articleFixture($this->author, 'private-draft', title: 'PRIVATE Heart health');
        $this->published('activity', 'Activity');

        $this->actingAs($visit->doctor->user, 'sanctum')->getJson($this->path($visit).'?q=Heart&language=fa&per_page=1')
            ->assertOk()->assertHeader('Cache-Control', 'no-store, private')
            ->assertJsonCount(1, 'data')->assertJsonPath('meta.pagination.total', 1)
            ->assertJsonPath('data.0', ['id' => $article->public_id, 'title' => 'مقاله قلب', 'content_language' => 'fa', 'assigned' => false]);
        $this->getJson('/api/doctor/reservations/'.$visit->public_id.'/medical-requests')->assertOk();
        $this->assign($visit, $article);
        $this->assign($completed, $article);
        $this->assertSame([$article->id], $this->assignments($visit->user));
        $this->assertDatabaseCount('audit_events', 1);
        $this->getJson($this->path($completed).'?assigned=1')->assertOk()->assertJsonPath('data.0.assigned', true);
        $audit = AuditEvent::firstOrFail();
        $this->assertSame($visit->doctor->user_id, $audit->actor_user_id);
        $this->assertSame($visit->public_id, $audit->subject_public_id);
        $this->assertSame(['article_id' => $article->public_id, 'assigned' => true], $audit->after);

        $this->actingAs($otherVisit->doctor->user, 'sanctum')->getJson($this->path($otherVisit).'?assigned=1')
            ->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.id', $article->public_id)
            ->assertJsonPath('data.0.assigned', true);
        $this->assign($otherVisit, $article);
        $this->assertSame([$article->id], $this->assignments($visit->user));
        $this->assertDatabaseCount('audit_events', 1);
        $this->assign($otherVisit, $article, false);
        $this->assign($completed, $article, false);
        $this->getJson($this->path($visit).'?assigned=1')->assertOk()->assertJsonCount(0, 'data');
        $this->assertSame([], $this->assignments($visit->user));
        $this->assertDatabaseCount('audit_events', 2);
        $this->assertDatabaseHas('audit_events', [
            'actor_user_id' => $otherVisit->doctor->user_id,
            'subject_public_id' => $otherVisit->public_id,
            'action' => 'doctor.patient.article_assignment.updated',
        ]);
    }

    public function test_database_rejects_duplicate_patient_article_links(): void
    {
        $visit = $this->visit();
        $article = $this->published();
        $this->assign($visit, $article);

        $this->expectException(UniqueConstraintViolationException::class);
        DB::table('patient_article_assignments')->insert(['patient_id' => $visit->user_id, 'article_id' => $article->id]);
    }

    public function test_invalid_targets_and_parameters_are_refused_without_writes(): void
    {
        $visit = $this->visit();
        $pending = $this->visit($visit->user, $visit->doctor, ReservationStatus::Pending);
        $foreign = $this->visit();
        $draft = $this->articleFixture($this->author, 'private-draft');
        $article = $this->published();
        $this->getJson($this->path($visit))->assertUnauthorized();
        $this->actingAs($visit->doctor->user, 'sanctum');
        $this->getJson($this->path($foreign))->assertNotFound();
        $this->putJson($this->path($foreign, $article), ['assigned' => true])->assertNotFound();
        $this->getJson($this->path($pending))->assertConflict();
        $this->putJson($this->path($pending, $article), ['assigned' => true])->assertConflict();
        $this->putJson($this->path($visit, $draft), ['assigned' => true])->assertNotFound();
        $this->putJson($this->path($visit, $article), ['assigned' => 'true'])->assertUnprocessable();
        $this->putJson($this->path($visit, $article), ['assigned' => true, 'patient_id' => $foreign->user_id])
            ->assertUnprocessable();
        $this->getJson($this->path($visit).'?doctor_profile_id='.$foreign->doctor_profile_id)->assertUnprocessable();
        $this->getJson($this->path($visit).'?per_page=25')->assertUnprocessable();
        $this->getJson('/api/my/articles?assigned=1')->assertForbidden();

        DB::table('users')->where('id', $visit->user_id)->update(['account_state' => AccountState::Suspended->value]);
        $this->getJson($this->path($visit))->assertNotFound();
        $this->putJson($this->path($visit, $article), ['assigned' => true])->assertNotFound();
        $this->assertSame([], $this->assignments($visit->user));
        $this->assertDatabaseCount('audit_events', 0);
    }

    public function test_audit_failure_rolls_back_the_choice_and_returns_a_safe_error(): void
    {
        $visit = $this->visit();
        $article = $this->published();
        $this->mock(AuditLogger::class, function (MockInterface $audit): void {
            $audit->shouldReceive('log')->once()->andThrow(new RuntimeException('Private diagnostic'));
        });

        $this->actingAs($visit->doctor->user, 'sanctum')
            ->putJson($this->path($visit, $article), ['assigned' => true])
            ->assertServiceUnavailable()->assertHeader('Cache-Control', 'no-store, private')
            ->assertDontSee('Private diagnostic');
        $this->getJson($this->path($visit).'?assigned=1')->assertOk()->assertJsonCount(0, 'data');
        $this->assertSame([], $this->assignments($visit->user));
    }
}
