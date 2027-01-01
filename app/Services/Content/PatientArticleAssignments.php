<?php

namespace App\Services\Content;

use App\Enums\UserRole;
use App\Models\Reservation;
use App\Models\ReservationStatus;
use App\Models\User;
use App\Services\AuditLogger;
use App\Services\HospitalAdministration;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

final class PatientArticleAssignments
{
    public const ONBOARDING_LIMIT = 24;

    public function __construct(
        private readonly PatientArticleRead $reader,
        private readonly AuditLogger $audit,
        private readonly HospitalAdministration $staff,
    ) {}

    public function handle(Request $request, string $reservationId, ?string $articleId = null): array
    {
        return $this->reader->withPublishedCatalog(function () use ($request, $reservationId, $articleId) {
            $actor = User::query()->whereKey($request->user()->getAuthIdentifier())->lockForUpdate()->first();
            abort_unless($actor !== null && $actor->permitsAuthentication(), 403);
            abort_unless($actor->roles()->sharedLock()->pluck('name')->all() === [UserRole::Doctor->value], 403);
            $doctor = $actor->doctorProfile()->sharedLock()->first();
            abort_unless($doctor !== null, 404);

            $reservation = Reservation::query()->where('public_id', strtolower($reservationId))
                ->where('doctor_profile_id', $doctor->id)->sharedLock()->first();
            abort_unless($reservation !== null, 404);
            abort_unless(in_array($reservation->status, [ReservationStatus::Confirmed, ReservationStatus::Completed], true), 409);
            // Serialize changes to the patient's shared list across doctors and visits.
            $patient = User::query()->whereKey($reservation->user_id)->lockForUpdate()->first();
            abort_unless($patient !== null && $patient->permitsAuthentication()
                && $patient->roles()->sharedLock()->pluck('name')->all() === [UserRole::Patient->value], 404);
            abort_unless(Schema::hasTable('patient_article_assignments'), 503);

            if ($articleId === null) {
                return $this->reader->assignmentOptions($request, $patient->id);
            }

            return $this->update($request, $actor, $patient, strtolower($articleId), $reservation);
        }, attempts: 3);
    }

    public function forStaff(Request $request, ?string $patientId, ?string $articleId): array
    {
        return $this->reader->withPublishedCatalog(function () use ($request, $patientId, $articleId) {
            $actor = $this->staff->actor($request->user(), lock: true);
            abort_unless(Schema::hasTable('patient_article_assignments'), 503);
            if ($patientId === null) {
                return $this->reader->assignmentOptions($request, null);
            }

            $patient = User::query()->where('public_id', $patientId)->lockForUpdate()->first();
            abort_unless($patient !== null && $patient->permitsAuthentication()
                && $patient->roles()->sharedLock()->pluck('name')->all() === [UserRole::Patient->value], 404);

            return $articleId === null
                ? $this->reader->assignmentOptions($request, $patient->id)
                : $this->update($request, $actor, $patient, strtolower($articleId));
        }, attempts: 3);
    }

    /** The caller holds the catalog lock and is creating this patient in the same transaction. */
    public function assignOnboardingArticles(Request $request, User $actor, User $patient, array $articleIds): void
    {
        abort_unless(Schema::hasTable('patient_article_assignments'), 503);
        foreach ($articleIds as $articleId) {
            $this->setAssignment($request, $actor, $patient, strtolower($articleId), true);
        }
    }

    private function update(Request $request, User $actor, User $patient, string $articleId, ?Reservation $reservation = null): array
    {
        $body = $request->all();
        abort_unless($request->query() === [] && array_keys($body) === ['assigned'] && is_bool($body['assigned']), 422);
        $assigned = $body['assigned'];
        $this->setAssignment($request, $actor, $patient, $articleId, $assigned, $reservation);

        return ['data' => ['article_id' => $articleId, 'assigned' => $assigned]];
    }

    private function setAssignment(Request $request, User $actor, User $patient, string $articleId, bool $assigned, ?Reservation $reservation = null): void
    {
        $codec=app(ArticleSourceIdentity::class);
        if (!$codec->enabled()) abort_unless(preg_match('/\A'.ArticleSourceIdentity::ULID.'\z/i',$articleId),404);
        if ($codec->enabled()) {
            try{$ref=$codec->decode($articleId);}catch(\InvalidArgumentException){abort(404);}
            if ($ref['source']==='central') {
                $identity=['user_id'=>$patient->id,'kind'=>'assignment','article_public_id'=>$ref['id']];
                $entry=DB::table('patient_shared_article_refs')->where($identity);
                $before=$entry->lockForUpdate()->first()!==null;
                if ($assigned) $this->reader->requireSharedAssignable($ref['id']);
                if ($before===$assigned) return;
                if ($assigned) DB::table('patient_shared_article_refs')->insert($identity+['created_at'=>now(),'updated_at'=>now()]);
                else $entry->delete();
                $action=$reservation?'doctor.patient.article_assignment.updated':'admin.patient.article_assignment.updated';
                $this->audit->log($request,$actor,$action,$reservation??$patient,'high',
                    ['article_id'=>$articleId,'assigned'=>$before],['article_id'=>$articleId,'assigned'=>$assigned]);
                return;
            }
            $articleId=$ref['id'];
        }
        $id = $assigned
            ? $this->reader->assignableArticleId($articleId)
            : DB::table('articles')->where('public_id', $articleId)->value('id');
        if ($id === null) {
            return;
        }

        $identity = ['patient_id' => $patient->id, 'article_id' => $id];
        $entry = DB::table('patient_article_assignments')->where($identity);
        $before = $entry->lockForUpdate()->first() !== null;
        if ($before === $assigned) {
            return;
        }
        if ($assigned) {
            DB::table('patient_article_assignments')->insert($identity);
        } else {
            $entry->delete();
        }
        $action = $reservation ? 'doctor.patient.article_assignment.updated' : 'admin.patient.article_assignment.updated';
        $this->audit->log($request, $actor, $action, $reservation ?? $patient, 'high',
            ['article_id' => $codec->encode('local',$articleId), 'assigned' => $before], ['article_id' => $codec->encode('local',$articleId), 'assigned' => $assigned]);
    }
}
