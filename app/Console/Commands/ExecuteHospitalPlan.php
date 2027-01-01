<?php

namespace App\Console\Commands;

use App\Services\Provisioning\PlanExecutionQueue;
use Illuminate\Console\Command;

final class ExecuteHospitalPlan extends Command
{
    protected $signature='hospital-provisioning:plan {action : claim, claim-cleanup, infra-ready, check, logo, shared-grant, revoke-shared, shared-expected, finish} {id?}';
    protected $description='Trusted local-only plan execution protocol; no infrastructure access.';

    public function handle(PlanExecutionQueue $queue): int
    {
        try {
            $action=$this->argument('action');
            if (in_array($action,['claim','claim-cleanup','infra-ready'],true)) {
                $id=(string)$this->argument('id');
                $result=match($action){'claim'=>$queue->claim($id),'claim-cleanup'=>$queue->claimCleanup($id),'infra-ready'=>$queue->infraReady($id)};
            } else {
                if ($this->argument('id')!==null) throw new \RuntimeException('Unexpected argument.');
                $raw=stream_get_contents(STDIN,16385);
                if (strlen($raw)>16384) throw new \RuntimeException('Request too large.');
                $input=json_decode($raw,true,16,JSON_THROW_ON_ERROR);
                if (!is_array($input)) throw new \RuntimeException('Invalid input.');
                $required=match($action){'check','revoke-shared','shared-expected'=>['id','stage','token'],'shared-grant'=>['id','stage','token','token_sha256'],'logo'=>['id','stage','token','field'],'finish'=>['id','stage','token','result'],default=>throw new \RuntimeException('Unknown action.')};
                $allowed=$action==='finish'?[...$required,'local_url','receipt']:$required;
                if (array_diff($required,array_keys($input))||array_diff(array_keys($input),$allowed)) throw new \RuntimeException('Unexpected input fields.');
                $result=match($action){'check'=>$queue->check($input),'shared-grant'=>$queue->sharedGrant($input),'revoke-shared'=>$queue->revokeShared($input),'shared-expected'=>$queue->sharedExpected($input),'logo'=>$queue->logo($input),'finish'=>(function()use($queue,$input){$queue->finish($input);return true;})()};
            }
            $this->line(json_encode($result,JSON_THROW_ON_ERROR|JSON_UNESCAPED_UNICODE));
            return self::SUCCESS;
        } catch (\Throwable) {
            $this->error('Plan execution protocol rejected the operation.');
            return self::FAILURE;
        }
    }
}
