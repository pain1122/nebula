<?php
namespace App\Console\Commands;

use App\Services\Provisioning\HospitalProvisioning;
use Illuminate\Console\Command;

final class HospitalProvisioningWorker extends Command
{
    protected $signature = 'hospital-provisioning:work {--watch : Continue processing the local simulation queue}';
    protected $description = 'Advance the local hospital provisioning simulator; never create infrastructure.';
    public function handle(HospitalProvisioning $service): int {
        if (!HospitalProvisioning::enabled()) {
            $this->error('Hospital provisioning simulation is disabled.');
            return self::FAILURE;
        }
        do {
            $service->tick();
            if (!$this->option('watch')) break;
            sleep(1);
        } while (HospitalProvisioning::enabled());
        return self::SUCCESS;
    }
}
