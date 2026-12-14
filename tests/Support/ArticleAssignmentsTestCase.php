<?php

namespace Tests\Support;

use App\Models\DoctorProfile;
use App\Models\DoctorVisitSlot;
use App\Models\DoctorWorkingWindow;
use App\Models\DoctorWorkplace;
use App\Models\Reservation;
use App\Models\ReservationStatus;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

abstract class ArticleAssignmentsTestCase extends TestCase
{
    use ArticleReadFixtures {
        articleFixture as protected;
        appendArticleFixture as protected;
    }
    use IsolatedArticleApplication;
    use RefreshDatabase;

    protected User $author;

    protected function setUp(): void
    {
        parent::setUp();

        config(['article_content.enabled' => true]);
        $this->author = User::factory()->admin()->create();
    }

    protected function visit(
        ?User $patient = null,
        ?DoctorProfile $doctor = null,
        ReservationStatus $status = ReservationStatus::Confirmed,
    ): Reservation {
        $doctor ??= DoctorProfile::factory()->create();
        $workplace = DoctorWorkplace::factory()->create(['doctor_profile_id' => $doctor->id]);
        $window = DoctorWorkingWindow::factory()->create(['doctor_workplace_id' => $workplace->id]);
        $slot = DoctorVisitSlot::factory()->create(['doctor_working_window_id' => $window->id]);

        return Reservation::factory()->create([
            'user_id' => ($patient ?? User::factory()->patient()->create())->id,
            'doctor_visit_slot_id' => $slot->id,
            'status' => $status->value,
            'hold_expires_at' => null,
        ]);
    }

    protected function published(string $slug = 'heart-health', string $title = 'Heart health'): object
    {
        return $this->publishFixture($this->articleFixture($this->author, $slug, title: $title), $this->author);
    }

    protected function path(Reservation $reservation, ?object $article = null): string
    {
        return '/api/doctor/reservations/'.$reservation->public_id.'/article-assignments'
            .($article === null ? '' : '/'.$article->public_id);
    }

    protected function assign(Reservation $reservation, object $article, bool $assigned = true): void
    {
        $this->actingAs($reservation->doctor->user, 'sanctum')
            ->putJson($this->path($reservation, $article), ['assigned' => $assigned])
            ->assertOk()->assertJsonPath('data.article_id', $article->public_id)->assertJsonPath('data.assigned', $assigned);
    }

    protected function assignments(User $patient): array
    {
        return DB::table('patient_article_assignments')->where('patient_id', $patient->id)
            ->orderBy('article_id')->pluck('article_id')->all();
    }
}
