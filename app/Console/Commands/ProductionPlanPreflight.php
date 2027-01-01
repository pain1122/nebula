<?php

namespace App\Console\Commands;

use App\Services\Provisioning\ProductionPreflight;
use Illuminate\Console\Command;

final class ProductionPlanPreflight extends Command
{
    protected $signature = 'hospital:production-preflight {action}';
    protected $description = 'Inspect one independently approved reservation without creating infrastructure';

    public function handle(ProductionPreflight $worker): int
    {
        try {
            $line = fgets(STDIN, 16385);
            if (!is_string($line) || !str_ends_with($line, "\n")) {
                return self::FAILURE;
            }
            $input = json_decode($line, true, 8, JSON_THROW_ON_ERROR);
            $receipt = $worker->handle($this->argument('action'), $input['approval'], $input['token']);
            $this->line(json_encode($receipt, JSON_THROW_ON_ERROR));
            return self::SUCCESS;
        } catch (\Throwable) {
            $this->error('Production inspection refused.');
            return self::FAILURE;
        }
    }
}
