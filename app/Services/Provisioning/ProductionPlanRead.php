<?php

namespace App\Services\Provisioning;

use App\Models\HospitalProvisioningRun as Run;
use App\Models\User;
use Illuminate\Http\Request;

/** Root-only projection for the existing hospital form, not a worker control. */
final class ProductionPlanRead
{
    public function __construct(private ProductionAuthority $authority) {}

    private function approved(Request $request): array
    {
        $user=$request->user();
        abort_unless($user instanceof User && $user->permitsAuthentication() && $user->isRootAdmin(),403);
        return $this->authority->verify($request);
    }

    private function find(array $authority, string $run): Run
    {
        return Run::where('mode',ProductionReservation::MODE)->where('domain',$authority['target_host'])
            ->where('public_id',$run)->firstOrFail();
    }

    public function index(Request $request): array
    {
        $a=$this->approved($request);
        return ['mode'=>'production_plan','base_domain'=>$a['central_host'], 'target_subdomain'=>explode('.',$a['target_host'])[0],
            'runs'=>Run::where('mode',ProductionReservation::MODE)->where('domain',$a['target_host'])->latest()->limit(100)
                ->get()->map(fn(Run $run)=>$this->project($run))->values()];
    }

    public function show(Request $request,string $id): array
    {
        return $this->project($this->find($this->approved($request),$id));
    }

    public function logs(Request $request,string $id): array
    {
        $run=$this->find($this->approved($request),$id);
        $map=['production_reserved'=>['validate','production_reserved'],
            'execution_private_files_recorded'=>['storage','private_files_verified'],
            'private_runtime_verified'=>['application','private_runtime_verified'], 'private_catalog_verified'=>['shared_content','private_catalog_verified'],
            'production_protected_active'=>['routing','production_protected_active'], 'production_public_verified'=>['verify','production_public_verified'], 'production_disabled'=>['routing','production_disabled']];
        $events=[];
        foreach($run->events ?? [] as $event){
            if(!isset($map[$event['code']??'']) || !is_string($event['at']??null)) continue;
            [$stage,$code]=$map[$event['code']];
            $events[]=['stage'=>$stage,'code'=>$code,'at'=>$event['at']];
        }
        return ['events'=>$events];
    }

    private function project(Run $run): array
    {
        // Show only positively verified milestones, never arbitrary worker payloads or hashes other than the plan pin.
        $stages=[];
        $map=['production_reserved'=>['validate'], 'execution_private_files_recorded'=>['storage'],
            'private_runtime_verified'=>['database','application','defaults'], 'private_catalog_verified'=>['shared_content'],
            'production_public_verified'=>['routing','verify']];
        foreach($run->events ?? [] as $event){
            if(!isset($map[$event['code']??'']) || !is_string($event['at']??null)) continue;
            foreach($map[$event['code']] as $stage) $stages[$stage]=['status'=>'complete','attempts'=>1,
                'started_at'=>null,'finished_at'=>$event['at'],'code'=>null];
        }
        $last=($run->events ?? [])[count($run->events ?? [])-1] ?? [];
        $status=match(true){$run->status==='production_live' && ($last['code']??'')==='production_public_verified'=>'production_live',
            $run->status==='protected_active' && ($last['code']??'')==='production_protected_active'=>'protected_active',default=>'reserved'};
        if($status!=='production_live')unset($stages['routing'],$stages['verify']);
        return ['id'=>$run->public_id,'domain'=>$run->domain,'name'=>$run->appearance['name'],
            'mode'=>'production_plan','status'=>$status,'local_url'=>null,'plan_sha256'=>$run->execution_plan_sha256,
            'stages'=>(object)$stages,'created_at'=>$run->created_at->toIso8601String(),'updated_at'=>$run->updated_at->toIso8601String()];
    }
}
