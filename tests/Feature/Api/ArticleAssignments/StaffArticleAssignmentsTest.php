<?php

namespace Tests\Feature\Api\ArticleAssignments;

use App\Models\User;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Support\ArticleAssignmentsTestCase;

final class StaffArticleAssignmentsTest extends ArticleAssignmentsTestCase
{
    private const ACCOUNTS = '/api/admin/clinical-accounts';

    public static function staffRoles(): array
    {
        return [['admin'], ['root-admin']];
    }

    #[DataProvider('staffRoles')]
    public function test_staff_create_and_update_the_list_seen_by_the_patient_and_doctors(string $role): void
    {
        $staff = User::factory()->create();
        $staff->assignRole($role);
        $first = $this->published();
        $second = $this->published('second', 'Activity');
        $draft = $this->articleFixture($this->author, 'draft');

        $this->actingAs($staff, 'sanctum')->withHeader('Origin', 'http://localhost:3000');
        $this->getJson(self::ACCOUNTS.'/article-options')->assertOk()->assertJsonCount(2, 'data')
            ->assertJsonPath('data.0.assigned', false)->assertJsonMissing(['id' => $draft->public_id]);

        $body = $this->patientPayload();
        $this->postJson(self::ACCOUNTS, [...$body, 'article_ids' => [$first->public_id, strtoupper($first->public_id)]])
            ->assertUnprocessable();
        $this->postJson(self::ACCOUNTS, [...$body, 'article_ids' => [$first->public_id, $draft->public_id]])
            ->assertNotFound();
        $this->assertDatabaseMissing('users', ['email' => $body['email']]);
        $this->assertDatabaseCount('patient_article_assignments', 0);
        $this->assertDatabaseCount('audit_events', 0);

        $patientId = $this->postJson(self::ACCOUNTS, [...$body, 'article_ids' => [$first->public_id]])
            ->assertOk()->json('data.user.public_id');
        $patient = User::where('public_id', $patientId)->firstOrFail();
        $profilePath = '/api/admin/users/'.$patient->id;
        $profileRevision = $this->getJson($profilePath)->assertOk()->json('data.user.revision');
        $path = self::ACCOUNTS.'/'.$patientId.'/article-assignments';
        $this->getJson($path.'?assigned=1')->assertOk()->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $first->public_id);
        $this->putJson($path.'/'.$second->public_id, ['assigned' => true])->assertOk();
        $this->putJson($path.'/'.$second->public_id, ['assigned' => true])->assertOk();
        $this->putJson($path.'/'.$first->public_id, ['assigned' => false])->assertOk();
        $this->assertSame([$second->id], $this->assignments($patient));
        $this->assertDatabaseHas('audit_events', [
            'action' => 'admin.patient.article_assignment.updated',
            'actor_user_id' => $staff->id,
            'subject_public_id' => $patientId,
        ]);
        $this->assertDatabaseCount('audit_events', 4);
        $this->getJson($profilePath)->assertOk()->assertJsonPath('data.user.revision', $profileRevision);
        $this->withSession(['auth.password_confirmed_at' => now()->timestamp])
            ->putJson($profilePath, [
                'first_name' => 'Updated',
                'last_name' => 'Patient',
                'role' => 'patient',
                'patient_status' => 'trial',
                'expected_revision' => $profileRevision,
            ])->assertOk()->assertJsonPath('data.user.first_name', 'Updated');

        $visit = $this->visit($patient);
        $this->actingAs($visit->doctor->user, 'sanctum')->getJson($this->path($visit).'?assigned=1')
            ->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.id', $second->public_id);
        $this->actingAs($patient, 'sanctum')->getJson('/api/my/articles?assigned=1')
            ->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.id', $second->public_id);
    }

    public function test_staff_options_refuse_other_roles_and_non_patient_targets(): void
    {
        $doctor = User::factory()->doctor()->create();
        $path = self::ACCOUNTS.'/'.$doctor->public_id.'/article-assignments';
        $this->getJson(self::ACCOUNTS.'/article-options')->assertUnauthorized();
        $this->actingAs($doctor, 'sanctum')->getJson(self::ACCOUNTS.'/article-options')->assertForbidden();
        $this->actingAs(User::factory()->patient()->create(), 'sanctum')->getJson($path)->assertForbidden();
        $this->actingAs($this->author, 'sanctum')->getJson($path)->assertNotFound();
        $this->assertDatabaseCount('patient_article_assignments', 0);
    }

    private function patientPayload(): array
    {
        return [
            'role' => 'patient',
            'first_name' => 'Synthetic',
            'last_name' => 'Patient',
            'email' => 'assignment-onboarding@example.test',
            'phone' => '09000000175',
            'NID' => '1234567893',
            'birth_date' => '1990-01-01',
            'confirmed' => true,
            'expected_revision' => $this->getJson(self::ACCOUNTS.'/create-context')->assertOk()->json('data.revision'),
        ];
    }
}
