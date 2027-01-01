<?php
namespace App\Services\Provisioning;

use App\Models\HospitalProvisioningRun;
use App\Models\TenantInstance;
use App\Services\SiteLogo;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use RuntimeException;

/** This contract is CLI-only. No infrastructure access from PHP or the web app. */
final class LocalProvisioningQueue
{
    private function guard(): void {
        if (PHP_SAPI !== 'cli' || !HospitalProvisioning::localEnabled() ||
            DB::connection()->getDatabaseName() !== 'checkupino_provision_dev') {
            throw new RuntimeException('Local provisioning disabled.');
        }
    }

    private function event(array $events, string $stage, string $code): array {
        $events[]=['stage'=>$stage,'code'=>$code,'at'=>now()->toIso8601String()];
        return array_slice($events,-96);
    }

    public function claim(): ?array {
        $this->guard();
        return DB::transaction(function () {
            // Recover only an expired lease. Retrying is an explicit root-admin action.
            $expired=HospitalProvisioningRun::where('mode','local')->where('status','running')
                ->where('lease_until','<=',now())->lockForUpdate()->first();
            if ($expired) {
                $stages=$expired->stages;
                $stage=collect($stages)->search(fn ($row)=>$row['status']==='running');
                if (is_string($stage)) {
                    $stages[$stage]['status']='failed';
                    $stages[$stage]['code']='worker_interrupted';
                    $stages[$stage]['finished_at']=now()->toIso8601String();
                }
                $expired->update(['status'=>'failed','stages'=>$stages,'claim_hash'=>null,'lease_until'=>null,
                    'events'=>$this->event($expired->events,is_string($stage)?$stage:'validate','worker_interrupted')]);
                return null;
            }
            $run=HospitalProvisioningRun::where('mode','local')->where('status','queued')->where('available_at','<=',now())
                ->orderBy('id')->lockForUpdate()->first();
            if (!$run) return null;
            $stages=$run->stages;
            $stage=null;
            foreach (ProvisioningPlan::STAGES as $key) {
                if (in_array($stages[$key]['status'] ?? null,['complete','deferred'],true)) continue;
                if (($stages[$key]['status'] ?? null)==='queued') $stage=$key;
                break;
            }
            if ($stage===null || !TenantInstance::where('domain',$run->domain)->where('state','disabled')->exists()) {
                $run->update(['status'=>'failed','events'=>$this->event($run->events,'validate','invalid_state')]);
                return null;
            }
            $token=bin2hex(random_bytes(32));
            $stages[$stage]['status']='running';
            $stages[$stage]['attempts']++;
            $stages[$stage]['started_at']=now()->toIso8601String();
            $stages[$stage]['finished_at']=null;
            $run->update(['status'=>'running','stages'=>$stages,'claim_hash'=>hash('sha256',$token),'lease_until'=>now()->addMinutes(10),
                'events'=>$this->event($run->events,$stage,'local_started')]);
            return ['id'=>$run->public_id,'domain'=>$run->domain,'stage'=>$stage,'token'=>$token,
                'appearance'=>$stage==='application'?$run->appearance:null,
                'hospital_details'=>$stage==='application'?$run->hospital_details:null];
        },3);
    }

    public function logo(array $input): string {
        $this->guard();
        $run=$this->claimed($input);
        if (($input['stage']??null)!=='application' || !in_array($input['field']??null,['logo_url','logo_dark_url','icon_url'],true)) throw new RuntimeException('Invalid logo request.');
        $ref=$run->appearance[$input['field']]??'';
        if (!preg_match('/\Asha256:([a-f0-9]{64})\z/',$ref,$m)) throw new RuntimeException('Not a staged logo.');
        $bytes=Storage::disk('local')->get(app(SiteLogo::class)->path('provisioning:'.$run->public_id,$m[1]));
        if (!is_string($bytes)||strlen($bytes)>10000000||!hash_equals($m[1],hash('sha256',$bytes))) throw new RuntimeException('Invalid staged logo.');
        return base64_encode($bytes);
    }

    private function claimed(array $input, bool $lock=false): HospitalProvisioningRun {
        $id=$input['id']??null; $stage=$input['stage']??null; $token=$input['token']??null;
        if (!is_string($id)||!preg_match('/\A[0-7][0-9a-hjkmnp-tv-z]{25}\z/i',$id) ||
            !is_string($stage)||!in_array($stage,ProvisioningPlan::STAGES,true) ||
            !is_string($token)||!preg_match('/\A[a-f0-9]{64}\z/',$token)) throw new RuntimeException('Invalid claim.');
        $run=HospitalProvisioningRun::where('public_id',$id)->where('mode','local')->when($lock,fn($q)=>$q->lockForUpdate())->firstOrFail();
        if ($run->status!=='running'||($run->stages[$stage]['status']??null)!=='running'||
            !$run->lease_until||$run->lease_until->isPast()||!hash_equals((string)$run->claim_hash,hash('sha256',$token))) throw new RuntimeException('Stale claim.');
        return $run;
    }

    public function finish(array $input): void {
        $this->guard();
        DB::transaction(function () use ($input) {
            $run=$this->claimed($input,true);
            $stage=$input['stage'];
            $result=$input['result']??null;
            if (!in_array($result,['complete','failed','deferred'],true)||
                ($result==='deferred'&&$stage!=='shared_content')||
                ($stage==='shared_content'&&$result==='complete')) throw new RuntimeException('Invalid stage result.');
            $url=$run->local_url;
            if ($stage==='routing'&&$result==='complete') {
                $label=explode('.',$run->domain)[0];
                $candidate=$input['local_url']??null;
                if (!is_string($candidate)||!preg_match('#\Ahttp://'.preg_quote($label,'#').'\.checkupino\.localhost:(38[4-5][0-9]{2})\z#',$candidate)) throw new RuntimeException('Invalid loopback route.');
                $url=$candidate;
            }
            $code=match($result){'complete'=>'local_complete','deferred'=>'phase3_pending',default=>'local_failed'};
            $stages=$run->stages;
            $stages[$stage]['status']=$result;
            $stages[$stage]['code']=$code;
            $stages[$stage]['finished_at']=now()->toIso8601String();
            $status=$result==='failed'?'failed':($stage==='verify'?'local_ready':'queued');
            $run->update(['status'=>$status,'stages'=>$stages,'local_url'=>$url,'claim_hash'=>null,'lease_until'=>null,
                'available_at'=>now(),'events'=>$this->event($run->events,$stage,$code)]);
        },3);
    }
}
