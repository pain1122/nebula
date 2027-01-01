<?php

// Invoked exclusively by scripts/acceptance/production-plan.mjs on an internal network.
use App\Http\Controllers\Api\Admin\ProductionPlanController;
use App\Models\HospitalProvisioningRun as Run;
use App\Models\MarketplaceHospital;
use App\Models\TenantInstance;
use App\Models\User;
use App\Services\HospitalAdministration;
use App\Services\Provisioning\HospitalProvisioning;
use App\Services\Provisioning\PlanExecutionQueue;
use App\Services\Provisioning\ProductionAuthority;
use App\Services\Provisioning\ProductionReservation;
use App\Services\SiteAppearanceContract;
use App\Services\TenantRegistryService;
use Illuminate\Http\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Spatie\Permission\Models\Role;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;

function ensureProof(bool $ok, string $why): void
{
    if (!$ok) {
        throw new RuntimeException($why);
    }
}

$id = getenv('PROOF_ID');
ensureProof(PHP_SAPI === 'cli' && getcwd() === '/proof' && preg_match('/^cp-proof-[a-f0-9]{14}$/D', $id)
    && gethostname() === $id.'-app' && getenv('DB_HOST') === $id.'-db'
    && getenv('DB_DATABASE') === 'plan_proof' && getenv('DB_USERNAME') === 'proof' && !file_exists('.env'), 'Wrong sandbox');
require 'vendor/autoload.php';
$app = require 'bootstrap/app.php';
$app->useEnvironmentPath('/proof/absent');
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();
ensureProof(config('database.default') === 'mysql' && config('database.connections.mysql.host') === $id.'-db'
    && !config('database.connections.mysql.url') && !config('database.connections.mysql.unix_socket'), 'Wrong connection');
$identity = DB::selectOne('SELECT DATABASE() AS db, @@hostname AS host, @@server_uuid AS uuid');
ensureProof($identity->db === 'plan_proof' && $identity->host === $id.'-db', 'Wrong MySQL');
$op = $argv[1] ?? '';
$operator = ['first_name'=>'Synthetic','last_name'=>'Operator','email'=>'manager@example.test'];
config(['hospital_provisioning.base_domain'=>'central.example.test']);
if ($op === 'init') {
    ensureProof(DB::selectOne('SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema=DATABASE()')->n === 0, 'Not empty');
    foreach (['database/migrations','database/migrations/patient-access','database/migrations/production-plan','database/migrations/production-shared-central'] as $dir) {
        ensureProof(Artisan::call('migrate', ['--force'=>true, '--path'=>[$dir]]) === 0, 'Migration failed');
    }
    ensureProof(DB::table('migrations')->count() === 45, 'Ledger count');
    Role::findOrCreate('root-admin','sanctum');
    Role::findOrCreate('admin','sanctum');
    foreach (['a','b','staff'] as $name) {
        User::factory()->create(['email'=>$name.'@example.test'])->syncRoles([$name === 'staff' ? 'admin' : 'root-admin']);
    }
    $pins = ['deployment_id'=>(string) Str::uuid(),'app_hostname'=>gethostname(),'app_name'=>'PlanProof',
        'central_host'=>'central.example.test','database'=>$identity->db,'mysql_hostname'=>$identity->host,
        'server_uuid'=>$identity->uuid,'projection_schema'=>'public_projection',
        'operator_email_sha256'=>hash('sha256',$operator['email']), 'ledger_sha256'=>ProductionAuthority::LEDGER];
    foreach (['engine_id','app_image','gateway_image','panel_manifest','mysql_image','redis_image'] as $field) {
        $pins[$field.'_sha256'] = hash('sha256', $id.$field);
    }
    $panelProof = getenv('PROOF_PANEL_MANIFEST_SHA256');
    if (is_string($panelProof) && $panelProof !== '') {
        ensureProof(in_array($panelProof,['34c88d5df306da7f106039ff9e240c4cbba35a8ed947c9be3a177c84ab357874','3299c5bc2e710d8238bff744f7bdc8186c6407bfed8ee03ce1ab7b1bc019f150'],true), 'Unexpected approved panel digest');
        $pins['panel_manifest_sha256']=$panelProof;
    }
    foreach (['production-plan'=>'one','second'=>'two','bad-db'=>'one','bad-host'=>'one','bad-server'=>'one','bad-projection'=>'one'] as $file=>$label) {
        $data=$pins + ['target_host'=>$label.'.central.example.test'];
        if ($file === 'bad-db') $data['database']='foreign_owner';
        if ($file === 'bad-host') $data['mysql_hostname']='other';
        if ($file === 'bad-server') $data['server_uuid']=(string) Str::uuid();
        if ($file === 'bad-projection') $data['projection_schema']=$identity->db;
        file_put_contents('/run/checkupino/'.$file.'.json', json_encode($data, JSON_THROW_ON_ERROR));
    }
    echo "PASS init\n";
    exit;
}

$path = ProductionAuthority::FILE;
$who = $op === 'race' ? $argv[2] : 'a';
$actor = User::where('email',$who.'@example.test')->firstOrFail();
$payload = [
    'operator'=>$operator,'operator_confirmed'=>true,
    'idempotency_key'=>$op === 'race' ? $argv[3] : (string) Str::uuid(),
    'subdomain'=>explode('.',json_decode(file_get_contents($path),true)['target_host'])[0],
    'appearance'=>array_fill_keys(SiteAppearanceContract::LOCALIZED, ['en'=>'','fa'=>'']),
];
$payload['appearance']['name']['en']='Proof hospital';
$payload['appearance']['name']['fa']='بیمارستان نمونه';
$payload['appearance']['name']['ar']='مستشفى';
$url = 'https://central.example.test/api/admin/hospital-provisioning/production-plans';
$request = Request::create($url, 'POST', $payload);
$request->headers->set('Accept','application/json');
$request->setLaravelSession(app('session.store'));
$request->session()->put('auth.password_confirmed_at',time());
$app->instance('request', $request);
$request->setUserResolver(fn()=>$actor);
$controller = app(ProductionPlanController::class);
$service = app(ProductionReservation::class);
function statusOf(callable $fn): int
{
    try { return $fn()->getStatusCode(); }
    catch (HttpExceptionInterface $e) { return $e->getStatusCode(); }
    catch (ValidationException $e) { return $e->status; }
}
$invoke = fn()=>statusOf(fn()=>$controller($request, $service));
$expect = function (int $wanted, string $step) use ($invoke) {
    $got=$invoke();
    ensureProof($got===$wanted, "$step expected $wanted got $got");
};
ensureProof(!config('production_plan.enabled'), 'Default-on');
if ($op==='reject') $expect(404,'disabled');
config(['production_plan.enabled'=>true, 'production_plan.descriptor_sha256'=>hash_file('sha256',$path)]);
if (in_array($op,['preflight','execution-lease'],true)) {
    require __DIR__.'/production-preflight-cases.php';
    if ($op==='execution-lease') require __DIR__.'/production-execution-lease-cases.php';
    exit;
}
if ($op==='environment-plan') {
    // Native plan and real B1 service receipt, entirely in the isolated proof DB.
    $expect(201,'reserve for native environment bridge');
    $run=Run::sole(); $plan=$run->execution_plan; $token=bin2hex(random_bytes(32));
    $approval=[
        'purpose'=>'production-preflight-v1','issued_at'=>now()->getTimestamp(),
        'worker_id'=>(string) Str::uuid(),'token_sha256'=>hash('sha256',$token),
        'run_id'=>$run->public_id,'plan_sha256'=>$run->execution_plan_sha256,
        'tenant_id'=>$plan['tenant_id'],'namespace'=>$plan['namespace'],'authority'=>$plan['authority'],
        'generation'=>count($run->events),
        'vacant'=>array_fill_keys(['project','containers','networks','volumes','database','database_user',
            'storage','cache','app_key_slot','catalog_reader','media_grant_slot'],true),
    ];
    config(['production_plan.preflight'=>true,'production_plan.approval_sha256'=>HospitalProvisioning::planDigest($approval)]);
    $worker=app(App\Services\Provisioning\ProductionPreflight::class);
    $worker->handle('claim',$approval,$token);
    $receipt=$worker->handle('inspect',$approval,$token);
    $worker->handle('release',$approval,$token);
    echo json_encode(['plan'=>$plan,'inspection'=>$receipt,'preflight_approval_sha256'=>HospitalProvisioning::planDigest($approval),
        'generation'=>count($run->fresh()->events)],JSON_THROW_ON_ERROR)."\n";
    exit;
}
if ($op==='environment-authorize') {
    // Test-only stdin boundary, no user data. Real production service enforces the
    // canonical independent approval, actual DB identity, ownership and one-use lease.
    $input=json_decode(stream_get_contents(STDIN),true,8,JSON_THROW_ON_ERROR);
    config(['production_plan.execution_lease'=>true,
        'production_plan.execution_approval_sha256'=>HospitalProvisioning::planDigest($input['approval'])]);
    $worker=app(App\Services\Provisioning\ProductionExecutionLease::class);
    $worker->handle('claim',$input['approval'],$input['token']);
    $receipt=$worker->handle('authorize',$input['approval'],$input['token']);
    echo json_encode($receipt,JSON_THROW_ON_ERROR)."\n";
    exit;
}
if ($op==='environment-record') {
    $input=json_decode(stream_get_contents(STDIN),true,8,JSON_THROW_ON_ERROR);
    $approval=$input['approval'];$token=$input['token'];$proof=$input['proof'];
    $worker=app(App\Services\Provisioning\ProductionExecutionLease::class);
    config(['production_plan.execution_lease'=>true,'production_plan.execution_approval_sha256'=>HospitalProvisioning::planDigest($approval)]);
    $deny=function (array $candidate,int $status)use($worker,$approval,$token){
        try{$worker->handle('record',$approval,$token,$candidate);}
        catch(HttpExceptionInterface $e){ensureProof($e->getStatusCode()===$status,'Unexpected record rejection');return;}
        throw new RuntimeException('Unexpected record admission');
    };
    $deny($proof,404);
    config(['production_plan.private_files_receipt'=>true]);
    $deny($proof,403);
    $pin=fn(array $value)=>config(['production_plan.private_files_receipt_sha256'=>HospitalProvisioning::planDigest($value)]);
    $pin($proof);
    foreach(['namespace'=>'foreign','stage'=>'start-db','operation'=>'claimed','generation'=>99,'gateway_config_sha256'=>hash('sha256','wrong'),
        'panel_manifest_sha256'=>hash('sha256','wrong'),'panel_files'=>0,'panel_bytes'=>0,'verified_at'=>$approval['issued_at']-1,
        'environment_receipt_sha256'=>'invalid','artifacts_receipt_sha256'=>str_repeat('0',64),'extra'=>'untrusted'] as $key=>$value){
        $bad=array_replace($proof,[$key=>$value]);$pin($bad);$deny($bad,409);
    }
    $pin($proof);$run=Run::sole();$before=$run->events;
    Illuminate\Support\Carbon::setTestNow(Illuminate\Support\Carbon::createFromTimestamp($proof['expires_at']+1));
    $deny($proof,409);
    Illuminate\Support\Carbon::setTestNow();
    DB::beginTransaction();
    try{DB::table('model_has_roles')->where('model_id',$actor->id)->delete();$deny($proof,403);}
    finally{DB::rollBack();}
    DB::statement("CREATE TRIGGER reject_private_receipt_audit BEFORE INSERT ON audit_events FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='proof receipt rollback'");
    try{$worker->handle('record',$approval,$token,$proof);throw new RuntimeException('Audit failure ignored');}
    catch(Illuminate\Database\QueryException $e){ensureProof(str_contains($e->getMessage(),'proof receipt rollback'),'Unexpected audit failure');}
    finally{DB::statement('DROP TRIGGER reject_private_receipt_audit');}
    $run->refresh();ensureProof($run->events===$before&&$run->claim_hash&&$run->lease_until,'Audit failure changed execution fence');
    $receipt=$worker->handle('record',$approval,$token,$proof);
    ensureProof($receipt['operation']==='recorded'&&$receipt['proof_sha256']===HospitalProvisioning::planDigest($proof),'Receipt identity');
    $run->refresh();
    ensureProof(!$run->claim_hash&&!$run->lease_until&&$run->status==='reserved'&&$run->stages===[]
        &&TenantInstance::sole()->state==='disabled'&&!DB::table('marketplace_hospitals')->where('is_active',true)->exists()
        &&!DB::table('jobs')->exists()&&App\Services\Provisioning\ProductionExecutionLease::blocksInspection($run->events),'Receipt activated or reopened owner');
    Illuminate\Support\Carbon::setTestNow(Illuminate\Support\Carbon::createFromTimestamp($proof['expires_at']+1));
    ensureProof($worker->handle('record',$approval,$token,$proof)['operation']==='already-recorded','Exact late readback not idempotent');
    $bad=$proof;$bad['compose_sha256']=hash('sha256','different');$pin($bad);$deny($bad,409);
    ensureProof(DB::table('audit_events')->where('action','hospital.production.private_files_verified')->count()===1,'Receipt audit repeated');
    Illuminate\Support\Carbon::setTestNow();
    $pin($proof);
    // Exercise the runtime authority only. A synthetic proof must never persist as a real install.
    DB::beginTransaction();
    try {
        $runtimeToken=bin2hex(random_bytes(32));
        $runtime=['stage'=>'install-private-runtime','worker_id'=>(string)Illuminate\Support\Str::uuid(),
            'issued_at'=>now()->getTimestamp(),'generation'=>count($run->events),'run_id'=>$run->public_id,
            'plan_sha256'=>$run->execution_plan_sha256,'token_sha256'=>hash('sha256',$runtimeToken),
            'files_sha256'=>$receipt['proof_sha256'],'inventory_sha256'=>hash('sha256','empty inventory'),'recover'=>false];
        $approve=fn($a)=>config(['production_plan.runtime_approval_sha256'=>HospitalProvisioning::planDigest($a)]);
        $approve($runtime);
        ensureProof(statusOf(fn()=>$worker->handle('runtime-claim',$runtime,$runtimeToken))===404,'Default runtime enabled');
        config(['production_plan.private_runtime'=>true]);
        foreach(['stage'=>'other','files_sha256'=>hash('sha256','wrong'),'recover'=>true,'generation'=>1] as $key=>$value){
            $bad=array_replace($runtime,[$key=>$value]);$approve($bad);
            ensureProof(statusOf(fn()=>$worker->handle('runtime-claim',$bad,$runtimeToken))===409,'Bad claim accepted');
        }
        $approve($runtime);
        $claim=$worker->handle('runtime-claim',$runtime,$runtimeToken);
        ensureProof($claim['generation']===$runtime['generation']+1,'Runtime generation');
        ensureProof(statusOf(fn()=>$worker->handle('runtime-claim',$runtime,$runtimeToken))===409,'Repeated claim');
        ensureProof(statusOf(fn()=>$worker->handle('runtime-check',$runtime,bin2hex(random_bytes(32))))===403,'Wrong token');
        $worker->handle('runtime-check',$runtime,$runtimeToken);
        $newToken=bin2hex(random_bytes(32));
        $recovery=array_replace($runtime,['generation'=>$claim['generation'],'recover'=>true,
            'inventory_sha256'=>hash('sha256','partial inventory'),'token_sha256'=>hash('sha256',$newToken)]);
        $approve($recovery);
        ensureProof(statusOf(fn()=>$worker->handle('runtime-claim',$recovery,$newToken))===409,'Early recovery');
        Illuminate\Support\Carbon::setTestNow(Illuminate\Support\Carbon::createFromTimestamp($claim['expires_at']+1));
        $approve($runtime);
        ensureProof(statusOf(fn()=>$worker->handle('runtime-check',$runtime,$runtimeToken))===409,'Stale check');
        $recovery['issued_at']=now()->getTimestamp();
        $approve($recovery);
        $second=$worker->handle('runtime-claim',$recovery,$newToken);
        $readback=['operation'=>'private_runtime_verified','run_id'=>$run->public_id,'tenant_id'=>$proof['tenant_id'],
            'plan_sha256'=>$run->execution_plan_sha256,'files_sha256'=>$receipt['proof_sha256'],
            'approval_sha256'=>$second['approval_sha256'],'generation'=>$second['generation'],'port'=>$proof['port'],
            'verified_at'=>now()->getTimestamp(),'panel_manifest_sha256'=>$proof['panel_manifest_sha256'],
            'appearance_sha256'=>$run->execution_plan['appearance_sha256'],'schema_count'=>40,'operators'=>1,
            'patients'=>0,'shared'=>false,'active'=>false,'owner_sha256'=>hash('sha256','owner'),
            'gateway_sha256'=>hash('sha256','gateway'),'resource_sha256'=>hash('sha256','resources')];
        $record=fn($value)=>$worker->handle('runtime-record',$recovery,$newToken,$value);
        ensureProof(statusOf(fn()=>$record($readback))===403,'Missing independent pin');
        $bad=array_replace($readback,['active'=>true]);
        config(['production_plan.runtime_receipt_sha256'=>HospitalProvisioning::planDigest($bad)]);
        ensureProof(statusOf(fn()=>$record($bad))===409,'Activation accepted');
        config(['production_plan.runtime_receipt_sha256'=>HospitalProvisioning::planDigest($readback)]);
        ensureProof($record($readback)['operation']==='runtime-record' && $record($readback)['operation']==='already-recorded','Record mismatch');
        $run->refresh();
        ensureProof(!$run->claim_hash&&!$run->lease_until&&$run->status==='reserved'&&$run->stages===[]
            && TenantInstance::sole()->state==='disabled'&&!DB::table('jobs')->exists()
            && DB::table('audit_events')->where('action','hospital.production.runtime')->count()===3,'Runtime side effects');
        $linkToken=bin2hex(random_bytes(32));
        $link=['stage'=>'attach-shared-catalog','worker_id'=>(string)Illuminate\Support\Str::uuid(),
            'run_id'=>$run->public_id,'plan_sha256'=>$run->execution_plan_sha256,'issued_at'=>now()->getTimestamp(),
            'generation'=>count($run->events),'token_sha256'=>hash('sha256',$linkToken),
            'runtime_sha256'=>HospitalProvisioning::planDigest($readback),
            'binding_sha256'=>hash('sha256','bound reader'),'media_sha256'=>hash('sha256','private token')];
        $approveLink=fn($a)=>config(['production_plan.shared_approval_sha256'=>HospitalProvisioning::planDigest($a)]);
        $approveLink($link);
        ensureProof(statusOf(fn()=>$worker->handle('shared-check',$link,$linkToken))===404,'Shared default on');
        config(['production_plan.shared_catalog'=>true]);
        foreach(['generation'=>1,'runtime_sha256'=>hash('sha256','other'),'issued_at'=>1] as $k=>$v){
            $bad=array_replace($link,[$k=>$v]);$approveLink($bad);
            ensureProof(statusOf(fn()=>$worker->handle('shared-check',$bad,$linkToken))===409,'Wrong runtime binding');
        }
        $approveLink($link);
        $catalog=$worker->handle('shared-check',$link,$linkToken);
        ensureProof(count($catalog['statements'])===11 && !$catalog['attached']
            && !DB::table('shared_catalog_media_grants')->exists(),'Premature media grant');
        $verified=['operation'=>'private_catalog_verified','run_id'=>$run->public_id,'tenant_id'=>$readback['tenant_id'],
            'plan_sha256'=>$run->execution_plan_sha256,'runtime_sha256'=>$link['runtime_sha256'],
            'approval_sha256'=>$catalog['approval_sha256'],'binding_sha256'=>$link['binding_sha256'],
            'verified_at'=>now()->getTimestamp(),'statements_sha256'=>HospitalProvisioning::planDigest($catalog['statements']),
            'schema_count'=>41,'views'=>11,'reader'=>$run->execution_plan['catalog_reader'],'read_only'=>true,
            'media_status'=>404,'active'=>false,'resource_sha256'=>hash('sha256','new app'),
            'projection_sha256'=>hash('sha256','projection'),'owner_sha256'=>hash('sha256','owner readback')];
        $seal=fn($v)=>$worker->handle('shared-record',$link,$linkToken,$v);
        ensureProof(statusOf(fn()=>$seal($verified))===403,'Unpinned catalog receipt');
        foreach(['active'=>true,'media_status'=>200,'read_only'=>false,'schema_count'=>40,'views'=>12,'reader'=>'other'] as $k=>$v){
            $bad=array_replace($verified,[$k=>$v]);
            config(['production_plan.shared_receipt_sha256'=>HospitalProvisioning::planDigest($bad)]);
            ensureProof(statusOf(fn()=>$seal($bad))===409,'Unsafe catalog receipt');
        }
        config(['production_plan.shared_receipt_sha256'=>HospitalProvisioning::planDigest($verified)]);
        $seal($verified);$seal($verified);
        ensureProof(DB::table('shared_catalog_media_grants')->where('tenant_id',$readback['tenant_id'])
            ->where('token_sha256',$link['media_sha256'])->whereNull('revoked_at')->count()===1,'Media grant mismatch');
        $revoke=array_replace($link,['stage'=>'revoke-shared-catalog']);
        $approveLink($revoke);
        $worker->handle('shared-revoke',$revoke,$linkToken);
        $worker->handle('shared-revoke',$revoke,$linkToken);
        $approveLink($link);
        ensureProof(statusOf(fn()=>$seal($verified))===409,'Reopened revoked catalog');
        ensureProof(!DB::table('shared_catalog_media_grants')->whereNull('revoked_at')->exists()
            && TenantInstance::sole()->state==='disabled' && Run::sole()->status==='reserved'
            && DB::table('audit_events')->where('action','hospital.production.catalog')->count()===2,'Unsafe catalog side effects');
    } finally {
        Illuminate\Support\Carbon::setTestNow();
        DB::rollBack();
    }
    echo json_encode($receipt,JSON_THROW_ON_ERROR)."\n";
    exit;
}
if ($op==='execution-lease-concurrent') {
    // This branch is reachable only after the native harness's isolated DB/host checks.
    $input=json_decode(stream_get_contents(STDIN),true,8,JSON_THROW_ON_ERROR);
    config(['production_plan.execution_lease'=>true,
        'production_plan.execution_approval_sha256'=>HospitalProvisioning::planDigest($input['approval'])]);
    Illuminate\Support\Carbon::setTestNow(Illuminate\Support\Carbon::createFromTimestamp($input['approval']['issued_at']));
    try {
        $receipt=app(App\Services\Provisioning\ProductionExecutionLease::class)->handle('authorize',$input['approval'],$input['token']);
        echo json_encode(['status'=>200,'receipt'=>$receipt],JSON_THROW_ON_ERROR)."\n";
    } catch (HttpExceptionInterface $e) {
        echo json_encode(['status'=>$e->getStatusCode()],JSON_THROW_ON_ERROR)."\n";
    }
    exit;
}
if ($op==='race') {
    $slot=$argv[4];
    ensureProof(in_array($slot,['left','right'],true),'Invalid race participant');
    $barrier='/tmp/'.$payload['subdomain'].'-';
    touch($barrier.$slot);
    $other=$barrier.($slot==='left'?'right':'left');
    $end=microtime(true)+30;
    while (!is_file($other) && microtime(true)<$end) usleep(5000);
    ensureProof(is_file($other),'Other participant never became ready');
    echo $invoke()."\n";
    exit;
}
if ($op==='identity') {
    $expect(409, 'foreign identity');
} elseif ($op==='reject') {
    $route=app('router')->getRoutes()->match($request);
    ensureProof(!array_diff(['auth:sanctum','account.active','role:root-admin,sanctum','password.confirmed.recent'], $route->middleware()), 'Route authority');
    foreach (['settings.hospital_site'=>true,'settings.scope_keys.marketplace_site'=>'other','app.name'=>'other',
        'app.url'=>'https://elsewhere.example.test','app.env'=>'local','app.debug'=>true,
        'production_plan.descriptor_sha256'=>str_repeat('a',64),'hospital_provisioning.execute_plans'=>true] as $key=>$bad) {
        $old=config($key); config([$key=>$bad]); $expect(in_array($key,['app.url','app.name','production_plan.descriptor_sha256','hospital_provisioning.execute_plans'])?409:404,$key); config([$key=>$old]);
    }
    $request->headers->set('host','other.example.test'); $expect(409,'request host');
    $request->headers->set('host','central.example.test');
    $request->setUserResolver(fn()=>User::where('email','staff@example.test')->firstOrFail());
    $expect(403,'staff'); $request->setUserResolver(fn()=>$actor);
    $request->session()->put('auth.password_confirmed_at',time()-config('auth.high_authority_password_timeout')-1);
    $expect(423,'stale'); $request->session()->put('auth.password_confirmed_at',time());
    $actor->load('roles');
    DB::transaction(function () use ($actor,$expect) {
        $pivot = DB::table('model_has_roles')->where('model_id',$actor->id);
        $row = (array)$pivot->first(); $pivot->delete(); $expect(403,'revoked'); $pivot->insert($row);
    });
    foreach (['execution_plan'=>[],'connection'=>'mysql','fail_stage'=>'validate','subdomain'=>'another',
        'operator_confirmed'=>false,'operator'=>array_replace($operator,['email'=>'foreign@example.test'])] as $field=>$value) {
        $request->replace(array_replace($payload,[$field=>$value])); $expect(422,$field);
    }
    $request->replace($payload);
    $otp=DB::table('migrations')->where('migration','2026_12_24_000001_create_patient_access_otp_tables')->sole();
    DB::table('migrations')->where('id',$otp->id)->delete();
    $expect(409,'missing exact OTP migration');
    DB::table('migrations')->insert((array)$otp);
    DB::statement('RENAME TABLE patient_access_otp_challenges TO patient_access_otp_challenges_proof_missing');
    try { $expect(409,'missing OTP schema despite ledger'); }
    finally { DB::statement('RENAME TABLE patient_access_otp_challenges_proof_missing TO patient_access_otp_challenges'); }
    $grant=DB::table('migrations')->where('migration','2026_12_31_000003_create_shared_catalog_media_grants')->sole();
    DB::table('migrations')->where('id',$grant->id)->delete();
    $expect(409,'missing exact central shared grant migration');
    DB::table('migrations')->insert((array)$grant);
    DB::statement('RENAME TABLE shared_catalog_media_grants TO shared_catalog_media_grants_proof_missing');
    try { $expect(409,'missing grant schema despite ledger'); }
    finally { DB::statement('RENAME TABLE shared_catalog_media_grants_proof_missing TO shared_catalog_media_grants'); }
    ensureProof(!Schema::hasTable('patient_shared_article_refs'), 'Owner references unexpectedly in central schema');
    DB::statement('CREATE TABLE patient_shared_article_refs (id BIGINT PRIMARY KEY)');
    try { $expect(409,'owner-only schema contaminates central authority'); }
    finally { DB::statement('DROP TABLE patient_shared_article_refs'); }
    $migration=DB::table('migrations')->orderByDesc('id')->first();
    DB::table('migrations')->where('id',$migration->id)->update(['migration'=>'unexpected']);
    $expect(409,'wrong ledger');
    DB::table('migrations')->where('id',$migration->id)->update(['migration'=>$migration->migration]);
    $rollback = function (callable $test) {
        DB::beginTransaction();
        try { $test(); } finally { DB::rollBack(); }
    };
    $rollback(function () use ($expect) {
        MarketplaceHospital::create(['slug'=>'ONE','name'=>'Existing']);
        $expect(409,'directory collision');
    });
    $rollback(function () use ($expect) {
        TenantInstance::create(['display_name'=>'Existing','domain'=>'ONE.central.example.test']);
        $expect(409,'registry collision');
    });
    $rollback(function () use ($url,$payload,$actor,$request,$controller,$service) {
        $upload=Request::create($url, 'POST', $payload, [], ['logo'=>UploadedFile::fake()->image('proof.png',6,6)]);
        $upload->setUserResolver(fn()=>$actor);
        $upload->setLaravelSession($request->session());
        ensureProof($controller($upload, $service)->getStatusCode()===201,'Logo admission failed');
        ensureProof(str_starts_with(Run::firstOrFail()->appearance['logo_url'],'sha256:'),'Logo pin missing');
    });
    DB::statement("CREATE TRIGGER reject_audit BEFORE INSERT ON audit_events FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='proof audit rollback'");
    try { $invoke(); throw new RuntimeException('Audit failure ignored'); }
    catch (Illuminate\Database\QueryException $e) { ensureProof(str_contains($e->getMessage(),'proof audit rollback'),'Wrong audit failure'); }
    DB::statement('DROP TRIGGER reject_audit');
    ensureProof(!Run::exists() && !TenantInstance::exists() && !MarketplaceHospital::exists(),'Side effect after refusal');
} elseif ($op==='verify') {
    $n=$argv[2]==='first'?1:2;
    ensureProof(Run::count()===$n && TenantInstance::count()===$n && MarketplaceHospital::count()===$n && User::count()===3,'Owner counts');
    ensureProof(!TenantInstance::where('state','!=','disabled')->exists() && !MarketplaceHospital::where('is_active',true)->exists(),'Activation');
    ensureProof(DB::table('audit_events')->where('action','hospital.production.reserved')->count()===$n,'Audit count');
    $run=Run::where('domain',$payload['subdomain'].'.central.example.test')->firstOrFail();
    $root=User::findOrFail($run->actor_id);
    $request->setUserResolver(fn()=>$root);
    $request->merge(['idempotency_key'=>$run->idempotency_key]);
    $expect(200,'replay');
    $request->merge(['hospital_details'=>['province'=>'changed']]); $expect(409,'payload mismatch');
    $request->replace(array_replace($payload,['idempotency_key'=>$run->idempotency_key]));
    $request->setUserResolver(fn()=>User::where('id','!=',$root->id)->where('email','!=','staff@example.test')->firstOrFail());
    $expect(409,'foreign root');
    $request->setUserResolver(fn()=>$root);
    $readController=app(\App\Http\Controllers\Api\Admin\HospitalProvisioningController::class);
    $readRequest=Request::create('https://central.example.test/api/admin/hospital-provisioning','GET');
    $readRequest->setUserResolver(fn()=>$root);
    $readService=app(HospitalProvisioning::class);
    $result=$readController->index($readRequest,$readService)->getData(true)['data'];
    ensureProof($result['mode']==='production_plan' && $result['target_subdomain']===$payload['subdomain'] && count($result['runs'])===1,'Production panel scope');
    $display=$result['runs'][0];
    ensureProof($display['id']===$run->public_id && $display['status']==='reserved' && $display['mode']==='production_plan'
        && $display['plan_sha256']===$run->execution_plan_sha256 && $display['stages']['validate']['status']==='complete'
        && !array_intersect(['execution_plan','claim_hash','actor_id','appearance','events'],array_keys($display)), 'Production panel escaped metadata');
    ensureProof($readController->show($readRequest,$run->public_id,$readService)->getData(true)['data']['id']===$run->public_id,'Plan panel detail');
    $safeLogs=$readController->logs($readRequest,$run->public_id,$readService)->getData(true)['data']['events'];
    ensureProof(count($safeLogs)===1 && $safeLogs[0]['code']==='production_reserved' && count($safeLogs[0])===3,'Sanitized plan logs');
    $readRequest->setUserResolver(fn()=>User::where('email','staff@example.test')->firstOrFail());
    ensureProof(statusOf(fn()=>$readController->index($readRequest,$readService))===403,'Staff production panel accepted');
    $tenant=TenantInstance::findOrFail($run->tenant_instance_id);
    $hospital=MarketplaceHospital::findOrFail($tenant->marketplace_hospital_id);
    ensureProof(ProductionReservation::protects($tenant->id),'Unprotected reservation');
    ensureProof(statusOf(fn()=>app(TenantRegistryService::class)->update($request,$root,$tenant,['state'=>'active'],'proof'))===409,'Registry guard');
    $directory=app(HospitalAdministration::class);
    $edit=Request::create($url,'PUT',array_replace($hospital->only(HospitalAdministration::FIELDS),[
        'expected_revision'=>$directory->revision($root,$hospital),'is_active'=>true,'confirmed'=>true,
    ]));
    $edit->setUserResolver(fn()=>$root);
    ensureProof(statusOf(fn()=>$directory->save($edit,$hospital))===409,'Directory guard');
    $plan=$run->execution_plan;
    ensureProof($plan['version']===3 && $plan['installation']==='production' && $run->stages===[] && !$run->claim_hash
        && $plan['hospital_id']===$hospital->public_id && $plan['tenant_id']===$tenant->public_id
        && $plan['database']!==$identity->db && $plan['actor']===$root->public_id,'Owner pin');
    $audit=DB::table('audit_events')->where('subject_public_id',$run->public_id)->where('action','hospital.production.reserved')->sole();
    ensureProof(json_decode($audit->after,true)['plan_sha256']===$run->execution_plan_sha256 && !str_contains($audit->after,$operator['email']),'Audit scope');
    foreach (['installation'=>'local','version'=>2,'database'=>'other','tenant_id'=>'other'] as $field=>$bad) {
        DB::beginTransaction();
        $altered=array_replace($plan,[$field=>$bad]);
        $run->update(['execution_plan'=>$altered,'execution_plan_sha256'=>HospitalProvisioning::planDigest($altered)]);
        $expect(409,'tampered '.$field);
        DB::rollBack(); $run->refresh();
    }
    ensureProof(!HospitalProvisioning::planningEnabled() && !PlanExecutionQueue::enabled() && !app(HospitalProvisioning::class)->tick(), 'Worker enabled');
    try { app(PlanExecutionQueue::class)->claim($run->public_id); throw new RuntimeException('Claim admitted'); }
    catch (RuntimeException $e) { ensureProof($e->getMessage()==='Plan execution disabled.', 'Unexpected claim'); }
    ensureProof(DB::table('jobs')->count()===0 && Run::where('status','!=','reserved')->count()===0,'Jobs enqueued');
    // Native synthetic immutable catalog receipt, followed by distinct protected/public/disable approvals. No real owner or route.
    DB::beginTransaction();
    try {
        $activation=app(\App\Services\Provisioning\ProductionActivation::class);
        $run->refresh();$plan=$run->execution_plan;
        $shared=['plan_sha256'=>$run->execution_plan_sha256,'tenant_id'=>$plan['tenant_id'],'read_only'=>true,'schema_count'=>41,'active'=>false];
        $events=$run->events;$events[]=['code'=>'private_catalog_verified','proof_sha256'=>HospitalProvisioning::planDigest($shared),'readback'=>$shared,'at'=>now()->toIso8601String()];
        $run->events=$events;$run->save();
        DB::table('shared_catalog_media_grants')->insert(['tenant_id'=>$plan['tenant_id'],'token_sha256'=>str_repeat('a',64),'created_at'=>now(),'updated_at'=>now()]);
        config(['production_plan.execution_lease'=>true]);
        $make=function(string $op)use($run,$shared){$run->refresh();$events=$run->events;$token=bin2hex(random_bytes(32));
            $approval=['purpose'=>'production-activation-v1','operation'=>$op,'run_id'=>$run->public_id,'plan_sha256'=>$run->execution_plan_sha256,
                'generation'=>count($events),'previous_sha256'=>HospitalProvisioning::planDigest(end($events)),'shared_sha256'=>HospitalProvisioning::planDigest($shared),
                'issued_at'=>time(),'token_sha256'=>hash('sha256',$token),'host_proof_sha256'=>hash('sha256','synthetic '.$op)];
            config(['production_activation.approval_sha256'=>HospitalProvisioning::planDigest($approval)]);return [$approval,$token];};
        $refuse=function(callable $fn,int $status){try{$fn();throw new RuntimeException('Activation unexpectedly accepted');}catch(HttpExceptionInterface $e){ensureProof($e->getStatusCode()===$status,'Unexpected activation refusal');}};
        [$a,$t]=$make('protect');$refuse(fn()=>$activation->handle('protect',$a,$t),404);
        config(['production_activation.enabled'=>true]);
        [$early,$et]=$make('publish');$refuse(fn()=>$activation->handle('publish',$early,$et),409);
        [$a,$t]=$make('protect');$bad=$a;$bad['host_proof_sha256']=hash('sha256','tampered');$refuse(fn()=>$activation->handle('protect',$bad,$t),403);
        $out=$activation->handle('protect',$a,$t);ensureProof($out['registry_state']==='active' && !$out['directory_active'],'Protected transition');
        ensureProof($tenant->refresh()->state==='active' && !$hospital->refresh()->is_active && $run->refresh()->status==='protected_active','Protected isolation');
        $readRequest->setUserResolver(fn()=>$root);ensureProof($readController->show($readRequest,$run->public_id,$readService)->getData(true)['data']['status']==='protected_active','Protected panel state');
        ensureProof($activation->handle('protect',$a,$t)['operation']==='already-recorded','Exact protect replay');
        [$publish,$pt]=$make('publish');$out=$activation->handle('publish',$publish,$pt);ensureProof($out['directory_active']===true && $hospital->refresh()->is_active && $run->refresh()->status==='production_live','Final public directory transition');
        ensureProof($readController->show($readRequest,$run->public_id,$readService)->getData(true)['data']['status']==='production_live','Public panel state');
        [$disable,$dt]=$make('disable');$out=$activation->handle('disable',$disable,$dt);ensureProof($tenant->refresh()->state==='disabled' && !$hospital->refresh()->is_active && $run->refresh()->status==='reserved','Safe disable');
        ensureProof($readController->show($readRequest,$run->public_id,$readService)->getData(true)['data']['status']==='reserved','Disabled panel state');
        ensureProof(DB::table('shared_catalog_media_grants')->where('tenant_id',$plan['tenant_id'])->count()===1,'Grant history retained');
        ensureProof(DB::table('audit_events')->where('action','hospital.production.activation')->count()===3,'Activation audit/replay count');
    }finally{DB::rollBack();config(['production_activation.enabled'=>false,'production_plan.execution_lease'=>false]);}
} else { throw new RuntimeException('Unknown operation'); }
echo 'PASS '.$op."\n";
