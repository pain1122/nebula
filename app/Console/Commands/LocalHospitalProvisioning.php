<?php
namespace App\Console\Commands;

use App\Services\Provisioning\LocalProvisioningQueue;
use Illuminate\Console\Command;

final class LocalHospitalProvisioning extends Command
{
    protected $signature = 'hospital-provisioning:local {action : claim, logo, or finish}';
    protected $description = 'Private CLI protocol for the trusted local provisioning runner';
    public function handle(LocalProvisioningQueue $queue): int {
        try {
            $action=$this->argument('action');
            if ($action==='claim') {
                $result=$queue->claim();
            } else {
                $raw=stream_get_contents(STDIN,16385);
                if (strlen($raw)>16384) throw new \RuntimeException('Request too large.');
                $input=json_decode($raw,true,32,JSON_THROW_ON_ERROR);
                if (!is_array($input)) throw new \RuntimeException('Invalid request.');
                $result=match ($action) {
                    'logo'=>$queue->logo($input),
                    'finish'=>(function()use($queue,$input){$queue->finish($input);return true;})(),
                    default=>throw new \RuntimeException('Unknown action.'),
                };
            }
            $this->line(json_encode($result,JSON_THROW_ON_ERROR|JSON_UNESCAPED_UNICODE));
            return self::SUCCESS;
        } catch (\Throwable) {
            $this->error('Local provisioning protocol rejected the operation.');
            return self::FAILURE;
        }
    }
}
