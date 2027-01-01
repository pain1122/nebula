<?php

// Included only inside the guarded disposable production-plan proof.
use App\Models\HospitalProvisioningRun as Run;
use App\Models\TenantInstance;
use App\Services\Provisioning\HospitalProvisioning;
use App\Services\Provisioning\ProductionPreflight;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;

ensureProof(isset($expect, $actor) && getenv('PROOF_ID').'-app' === gethostname(), 'Wrong test harness');
$expect(201, 'reserve');
$run = Run::sole();
$plan = $run->execution_plan;
$worker = app(ProductionPreflight::class);
$start = now()->startOfSecond();
Carbon::setTestNow($start);
$token = bin2hex(random_bytes(32));
$approval = [
    'purpose'=>'production-preflight-v1', 'worker_id'=>(string) Str::uuid(),
    'issued_at'=>$start->getTimestamp(), 'token_sha256'=>hash('sha256',$token), 'generation'=>count($run->events),
    'run_id'=>$run->public_id, 'plan_sha256'=>$run->execution_plan_sha256,
    'tenant_id'=>$plan['tenant_id'], 'namespace'=>$plan['namespace'], 'authority'=>$plan['authority'],
    'vacant'=>array_fill_keys(['project','containers','networks','volumes','database','database_user',
        'storage','cache','app_key_slot','catalog_reader','media_grant_slot'],true),
];
$pin = fn(array $a)=>config(['production_plan.approval_sha256'=>HospitalProvisioning::planDigest($a)]);
$deny = function (string $action,array $a,string $credential,int $status) use ($worker) {
    try { $worker->handle($action,$a,$credential); }
    catch (HttpExceptionInterface $ex) {
        ensureProof($ex->getStatusCode()===$status, 'Unexpected rejection '.$ex->getStatusCode().' for '.$action);
        return;
    }
    throw new RuntimeException('Unexpected admission '.$action);
};
$deny('claim',$approval,$token,404);
config(['production_plan.preflight'=>true]);
$deny('claim',$approval,$token,403);
$pin($approval);
$deny('install',$approval,$token,403);
$deny('claim',$approval,bin2hex(random_bytes(32)),403);
foreach (['namespace','tenant_id','plan_sha256','issued_at','generation','vacant','unknown'] as $key) {
    $wrong = $approval;
    $wrong[$key] = match($key) {
        'issued_at'=>$start->getTimestamp()-120, 'generation'=>99,
        'vacant'=>array_replace($approval['vacant'], ['volumes'=>false]), default=>'foreign',
    };
    $pin($wrong);
    $deny('claim',$wrong,$token,409);
}
foreach (['engine_id_sha256','app_image_sha256','panel_manifest_sha256','mysql_image_sha256',
    'redis_image_sha256','gateway_image_sha256','target_host','app_hostname','database','server_uuid'] as $key) {
    $wrong=$approval;
    $wrong['authority'][$key]=hash('sha256','different');
    $pin($wrong);
    $deny('claim',$wrong,$token,409);
}
$pin($approval);
$rollback = function (callable $fn) {
    DB::beginTransaction();
    try { $fn(); } finally { DB::rollBack(); }
};
$rollback(function () use ($actor,$deny,$approval,$token) {
    DB::table('model_has_roles')->where('model_id',$actor->id)->delete();
    $deny('claim',$approval,$token,403);
});
$rollback(function () use ($run,$deny,$approval,$token) {
    TenantInstance::whereKey($run->tenant_instance_id)->update(['state'=>'active']);
    $deny('claim',$approval,$token,409);
});
$rollback(function () use ($run,$plan,$deny,$approval,$token,$pin) {
    $plan['namespace']='foreign';
    $approval['plan_sha256']=HospitalProvisioning::planDigest($plan);
    Run::whereKey($run->id)->update(['execution_plan'=>json_encode($plan),'execution_plan_sha256'=>$approval['plan_sha256']]);
    $pin($approval);
    $deny('claim',$approval,$token,409);
});
$pin($approval);
$before=$run->execution_plan_sha256;
ensureProof($worker->handle('claim',$approval,$token)['operation']==='claim','Claim');
$deny('claim',$approval,$token,409);
$deny('release',$approval,bin2hex(random_bytes(32)),403);
$info=$worker->handle('inspect',$approval,$token);
ensureProof(!array_intersect(['operator','authority','token','appearance'],array_keys($info)), 'Inspection disclosure');
$rollback(function () use ($actor,$deny,$approval,$token) {
    DB::table('users')->where('id',$actor->id)->update(['account_state'=>'suspended']);
    $deny('inspect',$approval,$token,403);
});
$next=$approval;
$next['generation']++;
$newToken=bin2hex(random_bytes(32));
$next['worker_id']=(string) Str::uuid();
$next['token_sha256']=hash('sha256',$newToken);
$pin($next);
$deny('claim',$next,$newToken,409);
$pin($approval);
Carbon::setTestNow($start->copy()->addSeconds(121));
$deny('inspect',$approval,$token,409);
$next['issued_at']=now()->getTimestamp();
$pin($next);
ensureProof($worker->handle('claim',$next,$newToken)['operation']==='recover','Recovery');
$deny('release',$next,$token,403);
$worker->handle('release',$next,$newToken);
$deny('claim',$next,$newToken,409);
$deny('inspect',$next,$newToken,409);
$run->refresh();
ensureProof(!$run->claim_hash && !$run->lease_until && $run->status==='reserved'
    && !$run->stages && $before===$run->execution_plan_sha256
    && TenantInstance::sole()->state==='disabled' && !DB::table('marketplace_hospitals')->where('is_active',true)->exists()
    && !DB::table('jobs')->exists(), 'Reservation changed or work queued');
ensureProof(DB::table('audit_events')->where('action','hospital.production.preflight')->count()===3,'Lease audit');
Carbon::setTestNow();
if ($op==='preflight') echo "PASS preflight\n";
