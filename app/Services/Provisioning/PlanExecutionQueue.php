<?php

namespace App\Services\Provisioning;

use App\Models\HospitalProvisioningRun;
use App\Models\MarketplaceHospital;
use App\Models\TenantInstance;
use App\Services\SiteLogo;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use RuntimeException;

/** Only the explicitly selected plan may be claimed. No Docker or shell access in PHP. */
final class PlanExecutionQueue
{
    public static function enabled(): bool
    {
        return PHP_SAPI === 'cli' && HospitalProvisioning::planningEnabled()
            && config('hospital_provisioning.execute_plans') === true;
    }

    private function guard(): void
    {
        if (!self::enabled()) throw new RuntimeException('Plan execution disabled.');
    }

    private function event(array $events, string $stage, string $code): array
    {
        $events[]=['stage'=>$stage,'code'=>$code,'at'=>now()->toIso8601String()];
        return array_slice($events,-96);
    }

    // Must be evaluated again under lock at claim and before each privileged operation.
    private function validated(HospitalProvisioningRun $run): array
    {
        $actor=\App\Models\User::with("roles")->whereKey($run->actor_id)->lockForUpdate()->first();
        if (!$actor || !$actor->permitsAuthentication() || !$actor->isRootAdmin()) throw new RuntimeException("Plan requester authority revoked.");
        $plan=$run->execution_plan;
        $tenant=TenantInstance::whereKey($run->tenant_instance_id)->lockForUpdate()->firstOrFail();
        $hospital=MarketplaceHospital::whereKey($tenant->marketplace_hospital_id)->lockForUpdate()->firstOrFail();
        $namespace='cp_h_'.strtolower($run->public_id);
        $label=explode('.',$run->domain)[0];
        if (!is_array($plan) || $run->mode!=='plan' || !is_string($run->execution_plan_sha256) ||
            !hash_equals($run->execution_plan_sha256,HospitalProvisioning::planDigest($plan)) ||
            !ProvisioningPlan::validLabel($label) || $run->domain!==$label.'.checkupino.ir' ||
            $tenant->state!=='disabled' || $tenant->domain!==$run->domain || $hospital->slug!==$label ||
            $hospital->is_active || $hospital->archived_at!==null || !preg_match('/\Acp_h_[0-7][0-9a-hjkmnp-tv-z]{25}\z/',$namespace)) {
            throw new RuntimeException('Plan owner mismatch.');
        }
        $expected=['version'=>1,'installation'=>'local','run_id'=>$run->public_id,'tenant_id'=>$tenant->public_id,
            'hospital_id'=>$hospital->public_id,'domain'=>$run->domain,'namespace'=>$namespace,'database'=>$namespace,
            'database_user'=>$namespace,'storage'=>$namespace,'cache'=>$namespace,
            'operator'=>$plan['operator']??null,'appearance_sha256'=>HospitalProvisioning::planDigest($run->appearance),
            'hospital_details_sha256'=>HospitalProvisioning::planDigest($run->hospital_details),
            'request_sha256'=>$run->fingerprint];
        if (($plan['version']??null)===2) {
            if(config('hospital_provisioning.shared_catalog')!==true)throw new RuntimeException('Shared provisioning is disabled.');
            $expected['version']=2;$expected['shared_catalog']=HospitalProvisioning::sharedDescriptor($tenant->public_id);
        }
        if (!hash_equals(HospitalProvisioning::planDigest($expected),$run->execution_plan_sha256) ||
            !is_array($plan['operator']??null) || array_diff(array_keys($plan['operator']),['first_name','last_name','email']) ||
            !filter_var($plan['operator']['email']??null,FILTER_VALIDATE_EMAIL)) throw new RuntimeException('Plan payload mismatch.');
        return $plan;
    }

    public function claim(string $id): ?array
    {
        $this->guard();
        if (!preg_match('/\A[0-7][0-9a-hjkmnp-tv-z]{25}\z/i',$id)) throw new RuntimeException('Invalid plan id.');
        return DB::transaction(function () use ($id) {
            $run=HospitalProvisioningRun::where('public_id',$id)->where('mode','plan')->lockForUpdate()->firstOrFail();
            $plan=$this->validated($run);
            $stages=$run->stages;
            if ($run->status==='execution_running' && $run->lease_until?->isPast()) {
                $stage=collect($stages)->search(fn($s)=>$s['status']==='running');
                if (!is_string($stage)) throw new RuntimeException('Invalid running stage.');
                $stages[$stage]['status']='failed'; $stages[$stage]['code']='worker_interrupted'; $stages[$stage]['finished_at']=now()->toIso8601String();
                $run->update(['status'=>'execution_failed','stages'=>$stages,'lease_until'=>null,'claim_hash'=>null,
                    'events'=>$this->event($run->events,$stage,'worker_interrupted')]);
                return null;
            }
            if (!in_array($run->status,['planned','execution_queued'],true)) return null;
            $stage=null;
            foreach(ProvisioningPlan::STAGES as $key) {
                if (($stages[$key]['status']??null)==='complete' || ($key==='shared_content' && ($stages[$key]['status']??null)==='deferred' && $plan['version']===1)) continue;
                if (($stages[$key]['status']??null)==='queued') $stage=$key;
                break;
            }
            if ($stage===null || $stage==='validate') throw new RuntimeException('Invalid stage progression.');
            if($plan['version']===2&&in_array($stage,['routing','verify'],true)&&(($stages['shared_content']['status']??null)!=='complete'||!preg_match('/\A[a-f0-9]{64}\z/',$stages['shared_content']['receipt_sha256']??'')))throw new RuntimeException('Shared catalog receipt missing.');
            $token=bin2hex(random_bytes(32));
            $stages[$stage]['status']='running'; $stages[$stage]['attempts']++;
            $stages[$stage]['started_at']=now()->toIso8601String(); $stages[$stage]['finished_at']=null;
            $run->update(['status'=>'execution_running','stages'=>$stages,'claim_hash'=>hash('sha256',$token),
                'lease_until'=>now()->addMinutes(10),'events'=>$this->event($run->events,$stage,'local_started')]);
            return ['id'=>$id,'stage'=>$stage,'token'=>$token,'plan'=>$plan,'plan_sha256'=>$run->execution_plan_sha256,
                'appearance'=>$stage==='application'?$run->appearance:null,'hospital_details'=>$stage==='application'?$run->hospital_details:null];
        },3);
    }

    /** A null claim alone is never proof the selected infrastructure plan finished. */
    public function infraReady(string $id): bool
    {
        $this->guard();
        if (!preg_match('/\A[0-7][0-9a-hjkmnp-tv-z]{25}\z/i',$id)) throw new RuntimeException('Invalid plan id.');
        return DB::transaction(function () use ($id) {
            $run=HospitalProvisioningRun::where('public_id',$id)->where('mode','plan')->lockForUpdate()->firstOrFail();
            $this->validated($run);
            if ($run->status!=='infra_ready'||$run->lease_until!==null||$run->claim_hash!==null||!is_string($run->local_url)) return false;
            if($run->execution_plan['version']===2&&!DB::table('shared_catalog_media_grants')->where('tenant_id',$run->execution_plan['tenant_id'])->whereNull('revoked_at')->exists())return false;
            foreach(ProvisioningPlan::STAGES as $stage) {
                $status=$run->stages[$stage]['status']??null;
                if ($status!=='complete'&&!($stage==='shared_content'&&$status==='deferred'&&$run->execution_plan['version']===1))return false;
                if($stage==='shared_content'&&$run->execution_plan['version']===2&&!preg_match('/\A[a-f0-9]{64}\z/',$run->stages[$stage]['receipt_sha256']??''))return false;
            }
            return true;
        },3);
    }
    /** Explicit rollback is permitted only before any gateway exposure. */
    public function claimCleanup(string $id): ?array
    {
        $this->guard();
        if (!preg_match('/\A[0-7][0-9a-hjkmnp-tv-z]{25}\z/i',$id)) throw new RuntimeException('Invalid plan id.');
        return DB::transaction(function () use ($id) {
            $run=HospitalProvisioningRun::where("public_id",$id)->where("mode","plan")->lockForUpdate()->firstOrFail();
            $plan=$this->validated($run);
            if (($run->stages["routing"]["attempts"]??1)!==0 || $run->local_url!==null) throw new RuntimeException("Refusing cleanup after routing exposure.");
            if ($run->status==="cleanup_running" && $run->lease_until?->isPast()) $run->update(["status"=>"execution_failed","claim_hash"=>null,"lease_until"=>null]);
            if ($run->status!=="execution_failed") return null;
            $token=bin2hex(random_bytes(32));
            $run->update(["status"=>"cleanup_running","claim_hash"=>hash("sha256",$token),"lease_until"=>now()->addMinutes(10),"events"=>$this->event($run->events,"validate","cleanup_started")]);
            return ["id"=>$id,"stage"=>"cleanup","token"=>$token,"plan"=>$plan,"plan_sha256"=>$run->execution_plan_sha256,"appearance"=>null,"hospital_details"=>null];
        },3);
    }
    private function claimed(array $input): HospitalProvisioningRun
    {
        $id=$input['id']??null; $stage=$input['stage']??null; $token=$input['token']??null;
        if (!is_string($id)||!preg_match('/\A[0-7][0-9a-hjkmnp-tv-z]{25}\z/i',$id) ||
            !is_string($stage)||!in_array($stage,[...ProvisioningPlan::STAGES,'cleanup'],true) ||
            !is_string($token)||!preg_match('/\A[a-f0-9]{64}\z/',$token)) throw new RuntimeException('Invalid claim.');
        $run=HospitalProvisioningRun::where('public_id',$id)->where('mode','plan')->lockForUpdate()->firstOrFail();
        $this->validated($run);
        $stageAccepted=$stage==='cleanup' ? $run->status==='cleanup_running' && ($run->stages['routing']['attempts']??1)===0 && $run->local_url===null : $run->status==='execution_running' && ($run->stages[$stage]['status']??null)==='running';
        if (!$stageAccepted||
            !$run->lease_until||$run->lease_until->isPast()||!hash_equals((string)$run->claim_hash,hash('sha256',$token))) throw new RuntimeException('Stale claim.');
        return $run;
    }

    public function check(array $input): bool
    {
        $this->guard();
        return DB::transaction(fn()=> (bool)$this->claimed($input),3);
    }

    public function logo(array $input): string
    {
        $this->guard();
        return DB::transaction(function () use($input) {
            $run=$this->claimed($input);
            if (($input['stage']??null)!=='application'||!in_array($input['field']??null,['logo_url','logo_dark_url','icon_url'],true)) throw new RuntimeException('Invalid logo field.');
            $ref=$run->appearance[$input['field']]??'';
            if (!preg_match('/\Asha256:([a-f0-9]{64})\z/',$ref,$m)) throw new RuntimeException('Not a staged logo.');
            $bytes=Storage::disk('local')->get(app(SiteLogo::class)->path('provisioning:'.$run->public_id,$m[1]));
            if (!is_string($bytes)||strlen($bytes)>10000000||!hash_equals($m[1],hash('sha256',$bytes))) throw new RuntimeException('Invalid staged logo.');
            return base64_encode($bytes);
        },3);
    }

    /** Grant only the exact plan owner, under the active pre-routing database lease. */
    public function sharedGrant(array $input): bool
    {
        $this->guard();
        return DB::transaction(function()use($input){
            $run=$this->claimed($input);$plan=$run->execution_plan;
            $hash=$input['token_sha256']??null;
            if($input['stage']!=='database'||$plan['version']!==2||!is_string($hash)||!preg_match('/\A[a-f0-9]{64}\z/',$hash))throw new RuntimeException('Invalid grant request.');
            $grant=DB::table('shared_catalog_media_grants')->where('tenant_id',$plan['tenant_id'])->lockForUpdate()->first();
            if($grant!==null&&(!hash_equals($grant->token_sha256,$hash)&&$grant->revoked_at===null))throw new RuntimeException('Existing shared grant differs.');
            if($grant===null)DB::table('shared_catalog_media_grants')->insert(['tenant_id'=>$plan['tenant_id'],'token_sha256'=>$hash,'created_at'=>now(),'updated_at'=>now()]);
            elseif($grant->revoked_at!==null) DB::table('shared_catalog_media_grants')->where('tenant_id',$plan['tenant_id'])->update(['token_sha256'=>$hash,'revoked_at'=>null,'updated_at'=>now()]);
            return true;
        },3);
    }

    public function revokeShared(array $input): bool
    {
        $this->guard();
        return DB::transaction(function()use($input){
            $run=$this->claimed($input);
            if($input['stage']!=='cleanup'||$run->execution_plan['version']!==2)throw new RuntimeException('Invalid grant cleanup.');
            DB::table('shared_catalog_media_grants')->where('tenant_id',$run->execution_plan['tenant_id'])->whereNull('revoked_at')->update(['revoked_at'=>now(),'updated_at'=>now()]);
            return true;
        },3);
    }

    private function expectedShared(HospitalProvisioningRun $run): array
    {
        $plan=$run->execution_plan;
        if($plan['version']!==2||!DB::table('shared_catalog_media_grants')->where('tenant_id',$plan['tenant_id'])->whereNull('revoked_at')->exists())throw new RuntimeException('Shared grant unavailable.');
        $state=DB::table('article_catalog_state')->where('id',1)->sharedLock()->first();
        if($state===null)throw new RuntimeException('Central catalog unavailable.');
        $sample=DB::table('articles as a')->join('article_versions as v',fn($join)=>$join->on('v.article_id','=','a.id')->on('v.version','=','a.published_version'))
            ->join('article_version_audience_index as x',fn($join)=>$join->on('x.article_version_id','=','v.id')->on('x.content_hash','=','v.content_hash'))
            ->whereNull('a.archived_at')->where(fn($q)=>$q->where('x.audience_en',true)->orWhere('x.audience_fa',true)->orWhere('x.audience_ar',true))
            ->orderBy('a.public_id')->first(['a.public_id as article','v.public_id as version','v.content_hash','x.audience_en','x.audience_fa','x.audience_ar']);
        if($sample===null)throw new RuntimeException('No eligible central publication to verify.');
        return ['plan_sha256'=>$run->execution_plan_sha256,'tenant_id'=>$plan['tenant_id'],'reader'=>$plan['shared_catalog']['reader'],
            'projection_schema'=>$plan['shared_catalog']['projection_schema'],'article'=>$sample->article,'version'=>$sample->version,
            'content_hash'=>$sample->content_hash,'language'=>$sample->audience_en?'en':($sample->audience_fa?'fa':'ar')];
    }

    public function sharedExpected(array $input): array
    {
        $this->guard();
        return DB::transaction(function()use($input){
            $run=$this->claimed($input);
            if($input['stage']!=='shared_content')throw new RuntimeException('Invalid shared stage.');
            return $this->expectedShared($run);
        },3);
    }

    public function finish(array $input): void
    {
        $this->guard();
        DB::transaction(function () use ($input) {
            $run=$this->claimed($input); $stage=$input['stage']; $result=$input['result']??null;
            if ($stage==='cleanup') {
                if (!in_array($result,['complete','failed'],true)||array_key_exists('local_url',$input)) throw new RuntimeException('Invalid cleanup result.');
                $stages=$run->stages;
                if ($result==='complete') {
                    if($run->execution_plan['version']===2&&DB::table('shared_catalog_media_grants')->where('tenant_id',$run->execution_plan['tenant_id'])->whereNull('revoked_at')->exists())throw new RuntimeException('Shared grant must be revoked before cleanup completes.');
                    $validated=$stages['validate'];
                    $stages=ProvisioningPlan::initialStages();$stages['validate']=$validated;
                }
                $run->update(['status'=>$result==='complete'?'planned':'execution_failed','stages'=>$stages,'claim_hash'=>null,'lease_until'=>null,
                    'events'=>$this->event($run->events,'validate',$result==='complete'?'cleanup_complete':'cleanup_failed')]);
                return;
            }
            if (!in_array($result,['complete','failed','deferred'],true) ||
                ($result==='deferred'&&$stage!=='shared_content') || ($stage==='shared_content'&&$result==='complete'&&$run->execution_plan['version']!==2) || ($stage==='shared_content'&&$result==='deferred'&&$run->execution_plan['version']!==1))throw new RuntimeException('Invalid result.');
            $receipt=null;
            if($stage==='shared_content'&&$result==='complete') {
                $receipt=$input['receipt']??null;
                $expected=$this->expectedShared($run)+['read_only'=>true,'media'=>true];
                if(!is_array($receipt)||!hash_equals(HospitalProvisioning::planDigest($expected),HospitalProvisioning::planDigest($receipt)))throw new RuntimeException('Shared readiness receipt mismatch.');
            }elseif(array_key_exists('receipt',$input))throw new RuntimeException('Unexpected readiness receipt.');
            $url=$run->local_url;
            if ($stage==='routing'&&$result==='complete') {
                $label=explode('.',$run->domain)[0]; $url=$input['local_url']??null;
                if (!is_string($url)||!preg_match('#\Ahttp://'.preg_quote($label,'#').'\.checkupino\.localhost:38[45][0-9]{2}\z#',$url)) throw new RuntimeException('Invalid loopback route.');
            } elseif (array_key_exists('local_url',$input)) throw new RuntimeException('Unexpected route.');
            if ($stage==='verify'&&$result==='complete'&&!is_string($url)) throw new RuntimeException('Missing local route.');
            $stages=$run->stages; $code=match($result){'complete'=>'local_complete','deferred'=>'phase3_pending',default=>'local_failed'};
            if($receipt!==null)$stages[$stage]['receipt_sha256']=HospitalProvisioning::planDigest($receipt);
            $stages[$stage]['status']=$result; $stages[$stage]['code']=$code; $stages[$stage]['finished_at']=now()->toIso8601String();
            $status=$result==='failed'?'execution_failed':($stage==='verify'?'infra_ready':'execution_queued');
            $run->update(['status'=>$status,'stages'=>$stages,'local_url'=>$url,'claim_hash'=>null,'lease_until'=>null,
                'available_at'=>now(),'events'=>$this->event($run->events,$stage,$code)]);
        },3);
    }
}
