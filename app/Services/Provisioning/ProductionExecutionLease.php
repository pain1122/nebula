<?php

namespace App\Services\Provisioning;

use App\Models\HospitalProvisioningRun as Run;
use App\Models\User;
use App\Services\AuditLogger;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * CLI-only, distinct approvals for private files and subsequent private runtime.
 * No filesystem, Docker, database creation, grants, or activation takes place here.
 * Once authorized, the reservation remains frozen until a separately qualified
 * native receipt/recovery protocol resolves the stage. Expiry is not a retry permit.
 */
final class ProductionExecutionLease
{
    public const STAGE = 'materialize-private-files';
    public const EVENT_PREFIX = 'execution_private_files_';
    private const TTL = 120;

    public function __construct(
        private ProductionAuthority $authority,
        private ProductionReservation $reservation,
        private AuditLogger $audit,
    ) {}

    private static function digest(mixed $value): bool
    {
        return is_string($value) && preg_match('/\A[a-f0-9]{64}\z/', $value)
            && $value !== str_repeat('0', 64);
    }

    // Inspection may not reclaim an execution fence even after its deadline.
    public static function blocksInspection(array $events): bool
    {
        foreach (array_reverse($events) as $event) {
            $code = $event['code'] ?? '';
            if (is_string($code) && str_starts_with($code, self::EVENT_PREFIX)) {
                return $code !== self::EVENT_PREFIX.'abandoned';
            }
        }
        return false;
    }

    public function handle(string $action, array $approval, #[\SensitiveParameter] string $token, ?array $proof = null): array
    {
        abort_unless(PHP_SAPI === 'cli' && config('production_plan.execution_lease') === true, 404);
        if ($action === 'record') abort_unless(config('production_plan.private_files_receipt') === true, 404);
        $runtime = in_array($action, ['runtime-claim','runtime-check','runtime-record'], true);
        if ($runtime) abort_unless(config('production_plan.private_runtime') === true, 404);
        $shared = in_array($action, ['shared-check','shared-record','shared-revoke'], true);
        if ($shared) abort_unless(config('production_plan.shared_catalog') === true, 404);
        $pin = config($shared ? 'production_plan.shared_approval_sha256'
            : ($runtime ? 'production_plan.runtime_approval_sha256' : 'production_plan.execution_approval_sha256'));
        abort_unless(($shared || $runtime || in_array($action, ['claim', 'authorize', 'abandon', 'record'], true))
            && (in_array($action, ['record','runtime-record','shared-record'], true) === is_array($proof))
            && self::digest($pin) && hash_equals($pin, HospitalProvisioning::planDigest($approval))
            && is_string($approval['run_id'] ?? null)
            && preg_match('/\A[0-7][0-9a-hjkmnp-tv-z]{25}\z/', $approval['run_id'])
            && is_string($approval['worker_id'] ?? null) && Str::isUuid($approval['worker_id'])
            && preg_match('/\A[a-f0-9]{64}\z/', $token)
            && self::digest($approval['token_sha256'] ?? null)
            && hash_equals(hash('sha256', $token), $approval['token_sha256']), 403);
        $this->authority->forExecution();
        return DB::transaction(function () use ($action, $approval, $pin, $token, $proof) {
            // Same actor -> run -> tenant/hospital lock order as reservation/preflight.
            $query = Run::where('public_id', $approval['run_id'])->where('mode', ProductionReservation::MODE);
            $actor = User::lockForUpdate()->find((clone $query)->value('actor_id'));
            abort_unless($actor && $actor->permitsAuthentication()
                && $actor->roles()->where('name', 'root-admin')->where('guard_name', 'sanctum')->lockForUpdate()->first(), 403);
            $run = $query->lockForUpdate()->firstOrFail();
            $source = $this->authority->forExecution();
            $plan = $run->execution_plan;
            abort_unless(is_array($plan) && ($plan['installation'] ?? null) === 'production'
                && ($plan['version'] ?? null) === 3 && ($plan['actor'] ?? null) === $actor->public_id
                && $run->domain === $source['target_host'] && $run->idempotency_key === ($plan['idempotency_key'] ?? null)
                && $run->execution_plan_sha256 === ($approval['plan_sha256'] ?? null)
                && HospitalProvisioning::planDigest($plan) === $run->execution_plan_sha256
                && HospitalProvisioning::planDigest($source) === HospitalProvisioning::planDigest($plan['authority']), 409);
            $intent = array_intersect_key($plan, array_flip([
                'installation', 'version', 'authority', 'actor', 'operator', 'domain', 'idempotency_key',
                'appearance_sha256', 'hospital_details_sha256',
            ]));
            $this->reservation->assertLockedOwner($run, $actor, $intent);
            if (str_starts_with($action, 'shared-')) {
                return $this->sharedLocked($run,$plan,$action,$approval,$pin,$proof);
            }
            if (str_starts_with($action, 'runtime-')) {
                return $this->runtimeLocked($run, $plan, $action, $approval, $pin, $token, $proof);
            }
            $events = $run->events;
            $issued = $approval['issued_at'] ?? null;
            $now = now()->getTimestamp();
            abort_unless(is_int($issued), 409);
            $deadline = $issued + self::TTL;
            abort_unless($issued <= $now && ($action === 'record' || $now < $deadline)
                && is_int($approval['port'] ?? null) && $approval['port'] >= 28100 && $approval['port'] <= 28199
                && self::digest($approval['preflight_approval_sha256'] ?? null)
                && self::digest($approval['layout_sha256'] ?? null)
                && self::digest($approval['inventory_sha256'] ?? null)
                && self::digest($approval['gateway_config_sha256'] ?? null), 409);
            $generation = $action === 'record' ? ($approval['generation'] ?? null) : count($events) - ($action === 'claim' ? 0 : 1);
            abort_unless(is_int($generation) && $generation >= 1 && $generation <= count($events), 409);
            $release = $events[$generation - 1] ?? [];
            $releasedAt = strtotime($release['at'] ?? '');
            abort_unless(($release['code'] ?? null) === 'preflight_release'
                && ($release['approval_sha256'] ?? null) === $approval['preflight_approval_sha256']
                && $releasedAt !== false && $releasedAt <= $issued && $issued <= $releasedAt + self::TTL, 409);
            $expected = [
                'purpose' => 'production-execution-lease-v1', 'stage' => self::STAGE,
                'issued_at' => $issued, 'worker_id' => $approval['worker_id'],
                'token_sha256' => hash('sha256', $token), 'generation' => $generation,
                'run_id' => $run->public_id, 'plan_sha256' => $run->execution_plan_sha256,
                'tenant_id' => $plan['tenant_id'], 'namespace' => $plan['namespace'], 'authority' => $source,
                'preflight_approval_sha256' => $release['approval_sha256'],
                'layout_sha256' => $approval['layout_sha256'], 'inventory_sha256' => $approval['inventory_sha256'],
                'gateway_config_sha256' => $approval['gateway_config_sha256'], 'port' => $approval['port'],
            ];
            abort_unless(hash_equals($pin, HospitalProvisioning::planDigest($expected)), 409);
            $binding = hash('sha256', 'execution-private-files:'.$pin.':'.$token);
            if ($action === 'record') return $this->recordLocked($run,$plan,$approval,$pin,$binding,$proof,$generation,$issued,$deadline,$now);
            $last = $events[count($events) - 1] ?? [];
            if ($action === 'claim') {
                abort_unless(!self::blocksInspection($events) && $run->claim_hash === null && $run->lease_until === null, 409);
                $run->claim_hash = $binding;
                $run->lease_until = now()->setTimestamp($deadline);
                $event = 'claimed';
                $operation = 'claimed';
            } else {
                abort_unless(($last['code'] ?? null) === self::EVENT_PREFIX.'claimed'
                    && ($last['approval_sha256'] ?? null) === $pin
                    && $run->lease_until?->getTimestamp() === $deadline
                    && hash_equals($binding, $run->claim_hash ?? ''), 409);
                $event = $action === 'authorize' ? 'authorized' : 'abandoned';
                $operation = $event;
                if ($action === 'abandon') {
                    $run->claim_hash = $run->lease_until = null;
                }
            }
            $events[] = ['code' => self::EVENT_PREFIX.$event, 'approval_sha256' => $pin,
                'layout_sha256' => $approval['layout_sha256'], 'inventory_sha256' => $approval['inventory_sha256'],
                'gateway_config_sha256' => $approval['gateway_config_sha256'], 'port' => $approval['port'], 'at' => now()->toIso8601String()];
            $run->events = $events;
            $run->save();
            $receipt = [
                'operation' => $operation, 'stage' => self::STAGE,
                'run_id' => $run->public_id, 'plan_sha256' => $run->execution_plan_sha256,
                'tenant_id' => $plan['tenant_id'], 'namespace' => $plan['namespace'],
                'approval_sha256' => $pin, 'layout_sha256' => $approval['layout_sha256'],
                'inventory_sha256' => $approval['inventory_sha256'], 'gateway_config_sha256' => $approval['gateway_config_sha256'],
                'port' => $approval['port'], 'generation' => count($events), 'expires_at' => $run->lease_until?->getTimestamp(),
            ];
            $this->audit->log(request: request(), actor: null, action: 'hospital.production.execution_lease',
                subject: $run, riskLevel: 'high', before: null, after: $receipt);
            return $receipt;
        }, 3);
    }

    /** One private attachment. Only a separately pinned readback creates a media grant. */
    private function sharedLocked(Run $run, array $plan, string $action, array $a, string $pin, ?array $proof): array
    {
        $events = $run->events;
        $g = $a['generation'] ?? null;
        $issued = $a['issued_at'] ?? null;
        $now = now()->getTimestamp();
        $revoke = ($a['stage'] ?? null) === 'revoke-shared-catalog';
        $tenant = $plan['tenant_id'];
        abort_unless(is_int($g) && $g >= 2 && is_int($issued) && $issued <= $now && $now < $issued+600
            && $run->claim_hash === null && $run->lease_until === null
            && in_array($a['stage'] ?? null, ['attach-shared-catalog','revoke-shared-catalog'], true)
            && ($action === 'shared-check' || $revoke === ($action === 'shared-revoke'))
            && self::digest($a['binding_sha256'] ?? null) && self::digest($a['media_sha256'] ?? null), 409);
        $runtime = $events[$g-1] ?? [];
        abort_unless(($runtime['code'] ?? null) === 'private_runtime_verified'
            && $runtime['proof_sha256'] === ($a['runtime_sha256'] ?? null)
            && $runtime['proof_sha256'] === HospitalProvisioning::planDigest($runtime['readback'])
            && $runtime['readback']['plan_sha256'] === $run->execution_plan_sha256
            && $runtime['readback']['generation'] === $g-1 && $runtime['readback']['active'] === false
            && $runtime['readback']['shared'] === false && $issued >= strtotime($runtime['at']), 409);

        $grant = DB::table('shared_catalog_media_grants')->where('tenant_id',$tenant)->lockForUpdate()->first();
        $prior = $events[$g] ?? [];
        $attached = ($prior['code'] ?? '') === 'private_catalog_verified';
        $revoked = ($events[count($events)-1]['code'] ?? '') === 'private_catalog_revoked';
        if ($revoked) {
            abort_unless($revoke && end($events)['binding_sha256'] === $a['binding_sha256']
                && (!$grant || ($grant->revoked_at && $grant->token_sha256 === $a['media_sha256'])),409);
        } elseif ($attached) {
            abort_unless(count($events) === $g+1 && $prior['binding_sha256'] === $a['binding_sha256']
                && ($revoke || $prior['approval_sha256'] === $pin) && $grant && !$grant->revoked_at
                && $grant->token_sha256 === $a['media_sha256'],409);
        } else {
            abort_unless(count($events) === $g && !$grant,409);
        }

        $source = $plan['authority'];
        $sql = \App\Services\Content\SharedCatalogViews::statements($source['database'],$source['projection_schema']);
        $result = ['operation'=>$action,'approval_sha256'=>$pin,'runtime_sha256'=>$runtime['proof_sha256'],
            'plan_sha256'=>$run->execution_plan_sha256,'run_id'=>$run->public_id,'generation'=>$g];
        if ($action === 'shared-check') return $result + ['statements'=>$sql,'attached'=>$attached,'revoked'=>$revoked];
        if ($revoke) {
            if ($revoked) return $result;
            if ($grant) DB::table('shared_catalog_media_grants')->where('tenant_id',$tenant)
                ->update(['revoked_at'=>now(),'updated_at'=>now()]);
            $events[] = ['code'=>'private_catalog_revoked','approval_sha256'=>$pin,
                'binding_sha256'=>$a['binding_sha256'],'at'=>now()->toIso8601String()];
        } else {
            $digest = HospitalProvisioning::planDigest($proof);
            $at = $proof['verified_at'] ?? null;
            abort_unless(config('production_plan.shared_receipt_sha256') === $digest,403);
            abort_unless(is_int($at) && $at >= $issued && $at <= $now,409);
            $expected = ['operation'=>'private_catalog_verified','run_id'=>$run->public_id,'tenant_id'=>$tenant,
                'plan_sha256'=>$run->execution_plan_sha256,'runtime_sha256'=>$runtime['proof_sha256'],
                'approval_sha256'=>$pin,'binding_sha256'=>$a['binding_sha256'],'verified_at'=>$at,
                'statements_sha256'=>HospitalProvisioning::planDigest($sql),'schema_count'=>41,'views'=>11,
                'reader'=>$plan['catalog_reader'],'read_only'=>true,'media_status'=>404,'active'=>false];
            foreach (['resource_sha256','projection_sha256','owner_sha256'] as $field) {
                abort_unless(self::digest($proof[$field] ?? null),409);
                $expected[$field]=$proof[$field];
            }
            abort_unless(HospitalProvisioning::planDigest($expected) === $digest,409);
            $result['proof_sha256']=$digest;
            if ($attached) {
                abort_unless($prior['proof_sha256'] === $digest,409);
                return $result;
            }
            DB::table('shared_catalog_media_grants')->insert(['tenant_id'=>$tenant,'token_sha256'=>$a['media_sha256'],
                'created_at'=>now(),'updated_at'=>now()]);
            $events[] = ['code'=>'private_catalog_verified','approval_sha256'=>$pin,'proof_sha256'=>$digest,
                'binding_sha256'=>$a['binding_sha256'],'readback'=>$expected,'at'=>now()->toIso8601String()];
        }
        $run->events=$events;
        $run->save();
        $this->audit->log(request:request(),actor:null,action:'hospital.production.catalog',subject:$run,
            riskLevel:'high',before:null,after:$result);
        return $result;
    }

    /** One fenced runtime operation. No local queue, public route or activation. */
    private function runtimeLocked(Run $run, array $plan, string $action, array $a, string $pin,
        #[\SensitiveParameter] string $token, ?array $proof): array
    {
        $events = $run->events;
        $n = count($events);
        $g = $a['generation'] ?? null;
        $issued = $a['issued_at'] ?? null;
        $now = now()->getTimestamp();
        abort_unless(is_int($g) && $g >= 3 && $g <= $n && is_int($issued) && $issued > 0
            && $issued <= $now && self::digest($a['inventory_sha256'] ?? null), 409);
        $deadline = $issued + 600;
        $i = $g - 1;
        while ($i > 0 && ($events[$i]['code'] ?? null) === 'private_runtime_claimed') --$i;
        $files = $events[$i];
        $authorized = $events[$i - 1] ?? [];
        abort_unless($files['code'] === self::EVENT_PREFIX.'recorded'
            && ($authorized['code'] ?? null) === self::EVENT_PREFIX.'authorized'
            && $files['approval_sha256'] === $authorized['approval_sha256']
            && $issued >= strtotime($files['at']) && self::digest($files['proof_sha256']), 409);
        $expected = [
            'stage'=>'install-private-runtime', 'worker_id'=>$a['worker_id'], 'issued_at'=>$issued,
            'generation'=>$g, 'run_id'=>$run->public_id, 'plan_sha256'=>$run->execution_plan_sha256,
            'token_sha256'=>hash('sha256',$token), 'files_sha256'=>$files['proof_sha256'],
            'inventory_sha256'=>$a['inventory_sha256'], 'recover'=>$i !== $g - 1,
        ];
        abort_unless(hash_equals($pin, HospitalProvisioning::planDigest($expected)), 409);
        $binding = hash('sha256', 'private-runtime:'.$pin.':'.$token);
        $result = ['run_id'=>$run->public_id, 'plan_sha256'=>$run->execution_plan_sha256,
            'stage'=>$expected['stage'], 'approval_sha256'=>$pin, 'files_sha256'=>$files['proof_sha256'],
            'generation'=>$g+1, 'expires_at'=>$deadline, 'operation'=>$action];
        if ($action === 'runtime-claim') {
            $previous = $events[$g-1];
            abort_unless($n === $g && $now < $issued + 120, 409);
            if ($expected['recover']) {
                abort_unless($run->lease_until?->getTimestamp() === $previous['expires_at']
                    && $issued >= $previous['expires_at'] && self::digest($run->claim_hash)
                    && $previous['token_sha256'] !== $a['token_sha256'], 409);
            } else {
                abort_unless($run->lease_until === null && $run->claim_hash === null, 409);
            }
            $run->claim_hash = $binding;
            $run->lease_until = now()->setTimestamp($deadline);
            $events[] = ['code'=>'private_runtime_claimed','approval_sha256'=>$pin,
                'token_sha256'=>$a['token_sha256'],'inventory_sha256'=>$a['inventory_sha256'],
                'expires_at'=>$deadline,'at'=>now()->toIso8601String()];
        } else {
            $claim = $events[$g] ?? [];
            abort_unless(($claim['code'] ?? null) === 'private_runtime_claimed'
                && $claim['approval_sha256'] === $pin && $claim['expires_at'] === $deadline, 409);
            if ($action === 'runtime-record') {
                $digest = HospitalProvisioning::planDigest($proof);
                abort_unless(config('production_plan.runtime_receipt_sha256') === $digest, 403);
                $result['proof_sha256'] = $digest;
                if ($n === $g+2 && $events[$g+1]['code'] === 'private_runtime_verified') {
                    abort_unless($events[$g+1]['proof_sha256'] === $digest && $run->lease_until === null
                        && $run->claim_hash === null, 409);
                    return array_replace($result, ['operation'=>'already-recorded']);
                }
            }
            abort_unless($n === $g+1 && $now < $deadline && $run->lease_until?->getTimestamp() === $deadline
                && hash_equals($binding, $run->claim_hash ?? ''), 409);
            if ($action === 'runtime-check') return $result;

            $time = $proof['verified_at'] ?? null;
            abort_unless(is_int($time) && $time >= strtotime($claim['at']) && $time <= $now, 409);
            $verified = [
                'operation'=>'private_runtime_verified','run_id'=>$run->public_id,'tenant_id'=>$plan['tenant_id'],
                'plan_sha256'=>$run->execution_plan_sha256,'files_sha256'=>$files['proof_sha256'],
                'approval_sha256'=>$pin,'generation'=>$g+1,'port'=>$authorized['port'],
                'verified_at'=>$time,'panel_manifest_sha256'=>$files['panel_manifest_sha256'],
                'appearance_sha256'=>$plan['appearance_sha256'],'schema_count'=>40,'operators'=>1,
                'patients'=>0,'shared'=>false,'active'=>false,
            ];
            foreach (['resource','owner','gateway'] as $field) {
                $key = $field.'_sha256';
                abort_unless(self::digest($proof[$key] ?? null), 409);
                $verified[$key] = $proof[$key];
            }
            abort_unless(hash_equals($digest, HospitalProvisioning::planDigest($verified)), 409);
            $events[] = ['code'=>'private_runtime_verified','proof_sha256'=>$digest,
                'approval_sha256'=>$pin,'at'=>now()->toIso8601String(),'readback'=>$verified];
            $run->claim_hash = $run->lease_until = null;
        }
        $run->events = $events;
        $run->save();
        $this->audit->log(request:request(), actor:null, action:'hospital.production.runtime',
            subject:$run, riskLevel:'high', before:null, after:$result);
        return $result;
    }

    /** Record separately pinned native readback; no activation or next-stage dispatch. */
    private function recordLocked(Run $run, array $plan, array $approval, string $pin, string $binding, array $proof,
        int $generation, int $issued, int $deadline, int $now): array
    {
        $proofPin = config('production_plan.private_files_receipt_sha256');
        abort_unless(self::digest($proofPin) && hash_equals($proofPin, HospitalProvisioning::planDigest($proof)), 403);
        $fields = ['operation','stage','run_id','tenant_id','namespace','plan_sha256','approval_sha256','layout_sha256',
            'inventory_sha256','gateway_config_sha256','compose_sha256','panel_manifest_sha256','panel_files','panel_bytes',
            'environment_receipt_sha256','artifacts_receipt_sha256','generation','expires_at','port','verified_at'];
        abort_unless(count($proof) === count($fields) && !array_diff($fields,array_keys($proof))
            && $proof['operation'] === 'verified' && $proof['stage'] === self::STAGE
            && $proof['approval_sha256'] === $pin && $proof['run_id'] === $run->public_id
            && $proof['tenant_id'] === $plan['tenant_id'] && $proof['namespace'] === $plan['namespace']
            && $proof['plan_sha256'] === $run->execution_plan_sha256
            && $proof['panel_manifest_sha256'] === $plan['authority']['panel_manifest_sha256']
            && $proof['layout_sha256'] === $approval['layout_sha256']
            && $proof['inventory_sha256'] === $approval['inventory_sha256']
            && $proof['gateway_config_sha256'] === $approval['gateway_config_sha256']
            && $proof['port'] === $approval['port'] && $proof['generation'] === $generation + 2
            && $proof['expires_at'] === $deadline && is_int($proof['verified_at'])
            && $proof['verified_at'] >= $issued && $proof['verified_at'] < $deadline && $proof['verified_at'] <= $now
            && is_int($proof['panel_files']) && $proof['panel_files'] >= 1 && $proof['panel_files'] <= 4096
            && is_int($proof['panel_bytes']) && $proof['panel_bytes'] >= 1 && $proof['panel_bytes'] <= 268435456
            && self::digest($proof['compose_sha256']) && self::digest($proof['environment_receipt_sha256'])
            && self::digest($proof['artifacts_receipt_sha256']), 409);
        $events = $run->events;
        $authorized = $events[$generation + 1] ?? [];
        $authorizedAt = strtotime($authorized['at'] ?? '');
        abort_unless(($authorized['code'] ?? null) === self::EVENT_PREFIX.'authorized'
            && ($authorized['approval_sha256'] ?? null) === $pin && $authorizedAt !== false
            && $proof['verified_at'] >= $authorizedAt, 409);
        $last = $events[count($events)-1] ?? [];
        $result = ['operation'=>'recorded','stage'=>self::STAGE,'run_id'=>$run->public_id,
            'tenant_id'=>$plan['tenant_id'],'namespace'=>$plan['namespace'],'plan_sha256'=>$run->execution_plan_sha256,
            'approval_sha256'=>$pin,'proof_sha256'=>$proofPin,'generation'=>$generation+3];
        // Same independently pinned receipt is an idempotent readback, never a retry.
        if (count($events) === $generation + 3 && ($last['code'] ?? null) === self::EVENT_PREFIX.'recorded') {
            abort_unless(($last['approval_sha256'] ?? null) === $pin && ($last['proof_sha256'] ?? null) === $proofPin
                && $run->claim_hash === null && $run->lease_until === null, 409);
            return array_replace($result,['operation'=>'already-recorded']);
        }
        abort_unless(count($events) === $generation + 2 && ($last['code'] ?? null) === self::EVENT_PREFIX.'authorized'
            && $now < $deadline && $run->lease_until?->getTimestamp() === $deadline
            && hash_equals($binding, $run->claim_hash ?? ''), 409);
        $events[] = ['code'=>self::EVENT_PREFIX.'recorded','approval_sha256'=>$pin,'proof_sha256'=>$proofPin,
            'gateway_config_sha256'=>$proof['gateway_config_sha256'],'compose_sha256'=>$proof['compose_sha256'],
            'panel_manifest_sha256'=>$proof['panel_manifest_sha256'],'panel_files'=>$proof['panel_files'],'panel_bytes'=>$proof['panel_bytes'],
            'environment_receipt_sha256'=>$proof['environment_receipt_sha256'],'artifacts_receipt_sha256'=>$proof['artifacts_receipt_sha256'],
            'verified_at'=>$proof['verified_at'],'at'=>now()->toIso8601String()];
        $run->events=$events; $run->claim_hash=$run->lease_until=null; $run->save();
        $this->audit->log(request: request(), actor: null, action: 'hospital.production.private_files_verified',
            subject: $run, riskLevel: 'high', before: null, after: $result);
        return $result;
    }
}
