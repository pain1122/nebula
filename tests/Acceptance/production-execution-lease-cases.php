<?php

// Included only inside the disposable native production-plan harness after B1.
use App\Models\HospitalProvisioningRun as ExecutionRun;
use App\Models\TenantInstance as ExecutionTenant;
use App\Services\Provisioning\HospitalProvisioning as ExecutionProvisioning;
use App\Services\Provisioning\ProductionExecutionLease;
use App\Services\Provisioning\ProductionPreflight as InspectionWorker;
use Illuminate\Support\Carbon as ExecutionClock;
use Illuminate\Support\Facades\DB as ExecutionDB;
use Illuminate\Support\Str as ExecutionStr;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface as ExecutionHttp;

$run = ExecutionRun::sole();
$plan = $run->execution_plan;
$events = $run->events;
ensureProof(end($events)['code'] === 'preflight_release', 'No released inspection');
$start = ExecutionClock::parse(end($events)['at'])->startOfSecond();
ExecutionClock::setTestNow($start);
$worker = app(ProductionExecutionLease::class);
$token = bin2hex(random_bytes(32));
$approval = [
    'purpose' => 'production-execution-lease-v1', 'stage' => ProductionExecutionLease::STAGE,
    'issued_at' => $start->getTimestamp(), 'worker_id' => (string) ExecutionStr::uuid(),
    'token_sha256' => hash('sha256', $token), 'generation' => count($events),
    'run_id' => $run->public_id, 'plan_sha256' => $run->execution_plan_sha256,
    'tenant_id' => $plan['tenant_id'], 'namespace' => $plan['namespace'], 'authority' => $plan['authority'],
    'preflight_approval_sha256' => end($events)['approval_sha256'],
    'layout_sha256' => hash('sha256', 'qualified-layout'), 'inventory_sha256' => hash('sha256', 'fresh-negative-inventory'),
    'gateway_config_sha256' => hash('sha256', 'reviewed-gateway'), 'port' => 28100,
];
$pin = fn(array $a) => config(['production_plan.execution_approval_sha256' => ExecutionProvisioning::planDigest($a)]);
$deny = function (string $action, array $a, string $credential, int $status) use ($worker) {
    try { $worker->handle($action, $a, $credential); }
    catch (ExecutionHttp $e) {
        ensureProof($e->getStatusCode() === $status, 'Unexpected execution refusal '.$action.' '.$e->getStatusCode());
        return;
    }
    throw new RuntimeException('Unexpected execution admission: '.$action);
};
$wrapped = function (callable $fn) {
    ExecutionDB::beginTransaction();
    try { $fn(); } finally { ExecutionDB::rollBack(); }
};
$deny('claim', $approval, $token, 404);
config(['production_plan.execution_lease' => true]);
$deny('claim', $approval, $token, 403);
$pin($approval);
$deny('install', $approval, $token, 403);
$deny('claim', $approval, bin2hex(random_bytes(32)), 403);
$deny('authorize', $approval, $token, 409);
foreach ([
    'purpose' => 'production-preflight-v1', 'stage' => 'start-database',
    'issued_at' => $start->getTimestamp() - 120, 'generation' => 99,
    'namespace' => 'foreign', 'tenant_id' => 'foreign', 'plan_sha256' => hash('sha256','wrong'),
    'preflight_approval_sha256' => hash('sha256','wrong'), 'inventory_sha256' => str_repeat('0',64),
    'layout_sha256' => 'invalid', 'gateway_config_sha256' => 'invalid', 'port' => 28080, 'unknown' => 'extra',
] as $field => $value) {
    $bad = array_replace($approval, [$field => $value]);
    $pin($bad); $deny('claim', $bad, $token, 409);
}
$bad = $approval; $bad['authority']['database'] = 'foreign'; $pin($bad); $deny('claim',$bad,$token,409);
$pin($approval);
$wrapped(function () use ($actor,$deny,$approval,$token) {
    ExecutionDB::table('model_has_roles')->where('model_id',$actor->id)->delete();
    $deny('claim',$approval,$token,403);
});
$wrapped(function () use ($run,$deny,$approval,$token) {
    ExecutionTenant::whereKey($run->tenant_instance_id)->update(['state'=>'active']);
    $deny('claim',$approval,$token,409);
});
$wrapped(function () use ($run,$deny,$approval,$token) {
    ExecutionRun::whereKey($run->id)->update(['events'=>json_encode([['code'=>'production_reserved','at'=>now()->toIso8601String()]])]);
    $deny('claim',$approval,$token,409);
});
ExecutionDB::statement("CREATE TRIGGER reject_execution_audit BEFORE INSERT ON audit_events FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='proof execution rollback'");
try { $worker->handle('claim',$approval,$token); throw new RuntimeException('Audit failure ignored'); }
catch (Illuminate\Database\QueryException $e) { ensureProof(str_contains($e->getMessage(),'proof execution rollback'),'Unexpected audit failure'); }
finally { ExecutionDB::statement('DROP TRIGGER reject_execution_audit'); }
$run->refresh();
ensureProof(!$run->claim_hash && !$run->lease_until && $run->events === $events, 'Audit failure changed reservation');

// The expired claim is frozen, not recoverable by B1. Roll back this test transaction.
$wrapped(function () use ($worker,$approval,$token,$deny,$start,$run,$plan) {
    ensureProof($worker->handle('claim',$approval,$token)['operation']==='claimed','Claim before expiry');
    ExecutionClock::setTestNow($start->copy()->addSeconds(121));
    $deny('authorize',$approval,$token,409);
    $freshToken=bin2hex(random_bytes(32));
    $fresh = [
        'purpose'=>'production-preflight-v1','worker_id'=>(string) ExecutionStr::uuid(),
        'issued_at'=>now()->getTimestamp(),'token_sha256'=>hash('sha256',$freshToken),
        'generation'=>count($run->fresh()->events),'run_id'=>$run->public_id,
        'plan_sha256'=>$run->execution_plan_sha256,'tenant_id'=>$plan['tenant_id'],
        'namespace'=>$plan['namespace'],'authority'=>$plan['authority'],
        'vacant'=>array_fill_keys(['project','containers','networks','volumes','database','database_user',
            'storage','cache','app_key_slot','catalog_reader','media_grant_slot'],true),
    ];
    config(['production_plan.approval_sha256'=>ExecutionProvisioning::planDigest($fresh)]);
    try { app(InspectionWorker::class)->handle('claim',$fresh,$freshToken); throw new RuntimeException('B1 reclaimed execution fence'); }
    catch (ExecutionHttp $e) { ensureProof($e->getStatusCode()===409,'B1 refusal after expiry'); }
    ExecutionClock::setTestNow($start);
});

// Abandonment before dispatch clears the lease but requires a fresh independent inspection.
$wrapped(function () use ($worker,$approval,$token,$deny,$run) {
    $claim=$worker->handle('claim',$approval,$token);
    ensureProof($claim['operation']==='claimed' && $worker->handle('abandon',$approval,$token)['operation']==='abandoned','Safe abandonment');
    $deny('authorize',$approval,$token,409);
    $run->refresh();
    ensureProof(!$run->lease_until && !$run->claim_hash && !ProductionExecutionLease::blocksInspection($run->events),'Abandonment fence');
});

$claim=$worker->handle('claim',$approval,$token);
ensureProof($claim['operation']==='claimed' && $claim['expires_at']===$start->getTimestamp()+120,'Claim receipt');
$deny('claim',$approval,$token,409);
$wrapped(function () use ($actor,$deny,$approval,$token) {
    ExecutionDB::table('users')->where('id',$actor->id)->update(['account_state'=>'suspended']);
    $deny('authorize',$approval,$token,403);
});
// Two separately bootstrapped native PHP workers, both contend on the same MySQL
// reservation with the same approved one-use dispatch token. Neither receives a
// shell command, and the proof token goes over stdin only.
$children=[];
for ($i=0;$i<2;$i++) {
    $proc=proc_open([PHP_BINARY, __DIR__.'/production-plan.php', 'execution-lease-concurrent'],
        [0=>['pipe','r'],1=>['pipe','w'],2=>['pipe','w']],$pipes);
    ensureProof(is_resource($proc),'Concurrent worker launch failed');
    $children[]=[$proc,$pipes];
}
foreach ($children as [$proc,$pipes]) {
    fwrite($pipes[0],json_encode(['approval'=>$approval,'token'=>$token],JSON_THROW_ON_ERROR));
    fclose($pipes[0]);
}
$results=[];
foreach ($children as [$proc,$pipes]) {
    $out=stream_get_contents($pipes[1]); $err=stream_get_contents($pipes[2]);
    fclose($pipes[1]); fclose($pipes[2]);
    ensureProof(proc_close($proc)===0,'Concurrent worker failed');
    $results[]=json_decode($out,true,8,JSON_THROW_ON_ERROR);
}
$statuses=array_column($results,'status'); sort($statuses);
ensureProof($statuses===[200,409],'One-use concurrency boundary');
$permit=($results[0]['status']===200?$results[0]:$results[1])['receipt'];

ensureProof($permit['operation']==='authorized' && $permit['stage']===ProductionExecutionLease::STAGE
    && $permit['layout_sha256']===$approval['layout_sha256'] && $permit['inventory_sha256']===$approval['inventory_sha256']
    && $permit['gateway_config_sha256']===$approval['gateway_config_sha256']
    && !array_intersect(['token','token_sha256','authority','operator','appearance'],array_keys($permit)),'Permit scope');
$deny('authorize',$approval,$token,409);
$deny('abandon',$approval,$token,409);
$deny('claim',$approval,$token,409);
ExecutionClock::setTestNow($start->copy()->addSeconds(121));
$fresh = array_replace($approval,['issued_at'=>now()->getTimestamp(),'generation'=>count($run->fresh()->events)]);
$pin($fresh); $deny('claim',$fresh,$token,409);
$run->refresh();
ensureProof($run->claim_hash && $run->lease_until && ProductionExecutionLease::blocksInspection($run->events)
    && $run->status==='reserved' && $run->stages===[] && $run->execution_plan_sha256===$approval['plan_sha256']
    && ExecutionTenant::sole()->state==='disabled' && !ExecutionDB::table('marketplace_hospitals')->where('is_active',true)->exists()
    && !ExecutionDB::table('jobs')->exists(), 'Execution fence mutated resources or activated owner');
ensureProof(ExecutionDB::table('audit_events')->where('action','hospital.production.execution_lease')->count()===2,'Execution audit count');
ExecutionClock::setTestNow();
echo "PASS execution-lease\n";
