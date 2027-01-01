<?php

namespace App\Services\Provisioning;

use App\Models\HospitalProvisioningRun as Run;
use App\Models\MarketplaceHospital;
use App\Models\TenantInstance;
use App\Models\User;
use App\Services\AuditLogger;
use Illuminate\Support\Facades\DB;

/** Attended registry and directory transition. Files, routing and verification belong to the host operator. */
final class ProductionActivation
{
    public function __construct(private ProductionAuthority $authority,private ProductionReservation $reservation,private AuditLogger $audit) {}

    private static function digest(mixed $value): bool
    {
        return is_string($value) && preg_match('/\A[a-f0-9]{64}\z/',$value) && $value!==str_repeat('0',64);
    }

    public function handle(string $action,array $a,#[\SensitiveParameter] string $token): array
    {
        abort_unless(PHP_SAPI==='cli' && config('production_activation.enabled')===true,404);
        $pin=config('production_activation.approval_sha256');
        abort_unless(in_array($action,['protect','publish','disable'],true) && self::digest($pin)
            && self::digest($token) && hash_equals($pin,HospitalProvisioning::planDigest($a))
            && is_string($a['run_id']??null) && preg_match('/\A[0-7][0-9a-hjkmnp-tv-z]{25}\z/',$a['run_id'])
            && self::digest($a['host_proof_sha256']??null),403);
        $this->authority->forExecution();
        return DB::transaction(function()use($action,$a,$pin,$token){
            $query=Run::where('public_id',$a['run_id'])->where('mode',ProductionReservation::MODE);
            $actor=User::lockForUpdate()->find((clone $query)->value('actor_id'));
            abort_unless($actor && $actor->permitsAuthentication() && $actor->roles()->where('name','root-admin')
                ->where('guard_name','sanctum')->lockForUpdate()->first(),403);
            $run=$query->lockForUpdate()->firstOrFail();
            $plan=$run->execution_plan;$source=$this->authority->forExecution();
            abort_unless(is_array($plan) && $plan['installation']==='production' && $plan['version']===3
                && $plan['run_id']===$run->public_id && $plan['actor']===$actor->public_id
                && $plan['domain']===$run->domain && $run->domain===$source['target_host']
                && $run->idempotency_key===$plan['idempotency_key'] && HospitalProvisioning::planDigest($plan)===$run->execution_plan_sha256
                && HospitalProvisioning::planDigest($source)===HospitalProvisioning::planDigest($plan['authority'])
                && $run->claim_hash===null && $run->lease_until===null && $run->stages===[] && $run->local_url===null && $run->fail_stage===null,409);
            $intent=array_intersect_key($plan,array_flip(['installation','version','authority','actor','operator','domain','idempotency_key','appearance_sha256','hospital_details_sha256']));
            abort_unless(HospitalProvisioning::planDigest($intent)===$run->fingerprint
                && HospitalProvisioning::planDigest($run->appearance)===$plan['appearance_sha256']
                && HospitalProvisioning::planDigest($run->hospital_details)===$plan['hospital_details_sha256'],409);
            $tenant=TenantInstance::lockForUpdate()->findOrFail($run->tenant_instance_id);
            $hospital=MarketplaceHospital::lockForUpdate()->findOrFail($tenant->marketplace_hospital_id);
            $details=$hospital->only(array_keys($run->hospital_details));$details['is_active']=false;
            abort_unless($tenant->public_id===$plan['tenant_id'] && $hospital->public_id===$plan['hospital_id']
                && $tenant->domain===$plan['domain'] && $tenant->display_name===$run->hospital_details['name']
                && $hospital->archived_at===null && HospitalProvisioning::planDigest($details)===$plan['hospital_details_sha256'],409);
            $grant=DB::table('shared_catalog_media_grants')->where('tenant_id',$tenant->public_id)->lockForUpdate()->first();
            $events=$run->events;$g=$a['generation']??null;$issued=$a['issued_at']??null;$now=now()->getTimestamp();
            abort_unless(is_int($g)&&$g>=2&&$g<=count($events)&&is_int($issued)&&$issued<=$now,409);
            $previous=$events[$g-1]??[];$shared=null;$revoked=false;
            foreach(array_slice($events,0,$g) as $event){
                if(($event['code']??'')==='private_catalog_verified'){$shared=$event;$revoked=false;}
                if(($event['code']??'')==='private_catalog_revoked')$revoked=true;
            }
            abort_unless($shared&&self::digest($shared['proof_sha256']??null)
                && HospitalProvisioning::planDigest($shared['readback'])===$shared['proof_sha256']
                && $shared['readback']['plan_sha256']===$run->execution_plan_sha256
                && $shared['readback']['tenant_id']===$tenant->public_id && $shared['readback']['read_only']===true
                && $shared['readback']['schema_count']===41 && $shared['readback']['active']===false,409);
            $expected=['purpose'=>'production-activation-v1','operation'=>$action,'run_id'=>$run->public_id,
                'plan_sha256'=>$run->execution_plan_sha256,'generation'=>$g,'previous_sha256'=>HospitalProvisioning::planDigest($previous),
                'shared_sha256'=>$shared['proof_sha256'],'issued_at'=>$issued,'token_sha256'=>hash('sha256',$token),
                'host_proof_sha256'=>$a['host_proof_sha256']];
            abort_unless(HospitalProvisioning::planDigest($expected)===$pin && $issued>=strtotime($previous['at']??''),409);
            $code=match($action){'protect'=>'production_protected_active','publish'=>'production_public_verified','disable'=>'production_disabled'};
            $target=match($action){'protect'=>['active',false,'protected_active'],'publish'=>['active',true,'production_live'],'disable'=>['disabled',false,'reserved']};
            $result=['operation'=>$action,'run_id'=>$run->public_id,'plan_sha256'=>$run->execution_plan_sha256,
                'approval_sha256'=>$pin,'proof_sha256'=>$a['host_proof_sha256'],'generation'=>$g+1,'registry_state'=>$target[0],'directory_active'=>$target[1]];
            $last=$events[$g]??[];
            if(count($events)===$g+1 && ($last['code']??'')===$code){
                abort_unless(($last['approval_sha256']??null)===$pin && ($last['host_proof_sha256']??null)===$a['host_proof_sha256']
                    && [$tenant->state,$hospital->is_active,$run->status]===$target,409);
                return array_replace($result,['operation'=>'already-recorded']);
            }
            abort_unless(count($events)===$g && $now<$issued+600,409);
            if($action==='protect'){
                abort_unless(!$revoked && $grant && !$grant->revoked_at && in_array($previous['code']??'', ['private_catalog_verified','production_disabled'],true),409);
                $this->reservation->assertLockedOwner($run,$actor,$intent);
            }elseif($action==='publish'){
                abort_unless(!$revoked && $grant && !$grant->revoked_at && ($previous['code']??'')==='production_protected_active'
                    && [$tenant->state,$hospital->is_active,$run->status]===['active',false,'protected_active'],409);
            }else{
                abort_unless(in_array($previous['code']??'', ['production_protected_active','production_public_verified'],true)
                    && $tenant->state==='active' && in_array($run->status,['protected_active','production_live'],true),409);
            }
            $tenant->forceFill(['state'=>$target[0]])->save();$hospital->forceFill(['is_active'=>$target[1]])->save();
            $events[]=['code'=>$code,'approval_sha256'=>$pin,'host_proof_sha256'=>$a['host_proof_sha256'],'shared_sha256'=>$shared['proof_sha256'],'at'=>now()->toIso8601String()];
            $run->status=$target[2];$run->events=$events;$run->save();
            $this->audit->log(request:request(),actor:null,action:'hospital.production.activation',subject:$run,riskLevel:'high',before:null,after:$result);
            return $result;
        },3);
    }
}
