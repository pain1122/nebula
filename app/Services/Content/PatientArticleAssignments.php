<?php

namespace App\Services\Content;

use App\Enums\UserRole;
use App\Models\Reservation;
use App\Models\ReservationStatus;
use App\Models\User;
use App\Services\AuditLogger;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

final class PatientArticleAssignments
{
    private const AUDIT_ACTION = 'doctor.patient.article_assignment.updated';

    public function __construct(private readonly PatientArticleRead $reader, private readonly AuditLogger $audit) {}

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

            return $this->update($request, $actor, $reservation, strtolower($articleId));
        }, attempts: 3);
    }

    private function update(Request $request, User $actor, Reservation $reservation, string $articleId): array
    {
        $body = $request->all();
        abort_unless($request->query() === [] && array_keys($body) === ['assigned'] && is_bool($body['assigned']), 422);
        $assigned = $body['assigned'];
        $receipt = ['data' => ['article_id' => $articleId, 'assigned' => $assigned]];
        $id = $assigned
            ? $this->reader->assignableArticleId($articleId)
            : DB::table('articles')->where('public_id', $articleId)->value('id');
        if ($id === null) {
            return $receipt;
        }

        $identity = ['patient_id' => $reservation->user_id, 'article_id' => $id];
        $entry = DB::table('patient_article_assignments')->where($identity);
        $before = $entry->lockForUpdate()->first() !== null;
        if ($before === $assigned) {
            return $receipt;
        }
        if ($assigned) {
            DB::table('patient_article_assignments')->insert($identity);
        } else {
            $entry->delete();
        }
        $this->audit->log($request, $actor, self::AUDIT_ACTION, $reservation, 'high',
            ['article_id' => $articleId, 'assigned' => $before], ['article_id' => $articleId, 'assigned' => $assigned]);

        return $receipt;
    }
}
