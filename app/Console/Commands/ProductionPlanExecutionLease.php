<?php

namespace App\Console\Commands;

use App\Services\Provisioning\ProductionExecutionLease;
use Illuminate\Console\Command;

final class ProductionPlanExecutionLease extends Command
{
    protected $signature = 'hospital:production-execution-lease {action}';
    protected $description = 'Fence private files or an approved private runtime; no infrastructure access';

    public function handle(ProductionExecutionLease $worker): int
    {
        try {
            $line = fgets(STDIN, 16385);
            if (!is_string($line) || !str_ends_with($line, "\n")) {
                return self::FAILURE;
            }
            $input = json_decode($line, true, 8, JSON_THROW_ON_ERROR);
            $action=$this->argument('action');
            if (!is_array($input) || count($input) !== (in_array($action, ['record','runtime-record','shared-record'], true) ? 3 : 2) || !is_array($input['approval'] ?? null)
                || !is_string($input['token'] ?? null) || (in_array($action, ['record','runtime-record','shared-record'], true) && !is_array($input['proof'] ?? null))) {
                return self::FAILURE;
            }
            $receipt = $worker->handle($action, $input['approval'], $input['token'], $input['proof'] ?? null);
            $this->line(json_encode($receipt, JSON_THROW_ON_ERROR));
            return self::SUCCESS;
        } catch (\Throwable) {
            $this->error('Production execution lease refused.');
            return self::FAILURE;
        }
    }
}
