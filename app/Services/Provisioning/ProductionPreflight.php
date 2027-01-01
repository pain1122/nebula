<?php

namespace App\Services\Provisioning;

use App\Models\HospitalProvisioningRun as Run;
use App\Models\User;
use App\Services\AuditLogger;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/** CLI only. A lease authorizes inspection, never installation or activation. */
final class ProductionPreflight
{
    public function __construct(
        private ProductionAuthority $authority,
        private ProductionReservation $reservation,
        private AuditLogger $audit,
    ) {}

    public function handle(string $action, array $approval, #[\SensitiveParameter] string $token): array
    {
        abort_unless(PHP_SAPI === 'cli' && config('production_plan.preflight') === true, 404);
        $pin = config('production_plan.approval_sha256');
        abort_unless(in_array($action, ['claim', 'inspect', 'release'], true)
            && is_string($pin) && hash_equals($pin, HospitalProvisioning::planDigest($approval))
            && preg_match('/\A[0-7][0-9a-hjkmnp-tv-z]{25}\z/', $approval['run_id'] ?? '')
            && Str::isUuid($approval['worker_id'] ?? '')
            && preg_match('/\A[a-f0-9]{64}\z/', $token)
            && hash_equals(hash('sha256', $token), $approval['token_sha256'] ?? ''), 403);

        // Check the actual writer before looking up any actor, then again under lock.
        $this->authority->forWorker();
        return DB::transaction(function () use ($action, $approval, $pin, $token) {
            $query = Run::where('public_id', $approval['run_id'])->where('mode', ProductionReservation::MODE);
            $actorId = (clone $query)->value('actor_id');
            $actor = User::lockForUpdate()->find($actorId);
            abort_unless($actor && $actor->permitsAuthentication()
                && $actor->roles()->where('name', 'root-admin')->where('guard_name', 'sanctum')->lockForUpdate()->first(), 403);
            $run = $query->lockForUpdate()->firstOrFail();
            $source = $this->authority->forWorker();
            $plan = $run->execution_plan;
            abort_unless(is_array($plan) && ($plan['installation'] ?? null) === 'production'
                && ($plan['version'] ?? null) === 3 && $plan['actor'] === $actor->public_id
                && $run->domain === $source['target_host'] && $run->idempotency_key === $plan['idempotency_key']
                && $run->execution_plan_sha256 === ($approval['plan_sha256'] ?? null)
                && HospitalProvisioning::planDigest($plan) === $run->execution_plan_sha256
                && HospitalProvisioning::planDigest($source) === HospitalProvisioning::planDigest($plan['authority']), 409);
            $intent = array_intersect_key($plan, array_flip([
                'installation', 'version', 'authority', 'actor', 'operator', 'domain', 'idempotency_key',
                'appearance_sha256', 'hospital_details_sha256',
            ]));
            $this->reservation->assertLockedOwner($run, $actor, $intent);

            $events = $run->events;
            abort_if(ProductionExecutionLease::blocksInspection($events), 409);
            $issued = $approval['issued_at'] ?? null;
            $now = now()->getTimestamp();
            abort_unless(is_int($issued) && $issued <= $now && $now < $issued + 120, 409);
            // An independently approved, complete negative inventory. No adoption in b1.
            $expected = [
                'purpose' => 'production-preflight-v1', 'issued_at' => $issued,
                'worker_id' => $approval['worker_id'], 'token_sha256' => hash('sha256', $token),
                'run_id' => $run->public_id, 'plan_sha256' => $run->execution_plan_sha256,
                'tenant_id' => $plan['tenant_id'], 'namespace' => $plan['namespace'], 'authority' => $source,
                'generation' => count($events) - ($action === 'claim' ? 0 : 1),
                'vacant' => array_fill_keys([
                    'project', 'containers', 'networks', 'volumes', 'database', 'database_user',
                    'storage', 'cache', 'app_key_slot', 'catalog_reader', 'media_grant_slot',
                ], true),
            ];
            abort_unless(hash_equals($pin, HospitalProvisioning::planDigest($expected)), 409);
            $binding = hash('sha256', $pin.':'.$token);
            $deadline = $run->lease_until?->getTimestamp();
            $operation = $action;
            if ($action === 'claim') {
                abort_unless(($deadline === null && $run->claim_hash === null)
                    || ($deadline !== null && $deadline <= $issued && is_string($run->claim_hash)), 409);
                if ($deadline !== null) {
                    $operation = 'recover';
                }
                $run->claim_hash = $binding;
                $run->lease_until = now()->setTimestamp($issued + 120);
            } else {
                abort_unless($deadline === $issued + 120 && $deadline > $now
                    && hash_equals($binding, $run->claim_hash ?? ''), 409);
                if ($action === 'release') {
                    $run->claim_hash = $run->lease_until = null;
                }
            }
            if ($action !== 'inspect') {
                $events[] = ['code' => 'preflight_'.$operation, 'approval_sha256' => $pin, 'at' => now()->toIso8601String()];
                $run->events = $events;
                $run->save();
                $this->audit->log(request: request(), actor: null, action: 'hospital.production.preflight',
                    subject: $run, riskLevel: 'high', before: null, after: [
                        'id' => $run->public_id, 'operation' => $operation, 'approval_sha256' => $pin,
                        'plan_sha256' => $run->execution_plan_sha256,
                    ]);
            }
            return [
                'run_id' => $run->public_id, 'plan_sha256' => $run->execution_plan_sha256,
                'namespace' => $plan['namespace'], 'tenant_id' => $plan['tenant_id'],
                'operation' => $operation, 'expires_at' => $run->lease_until?->getTimestamp(),
            ];
        }, 3);
    }
}
