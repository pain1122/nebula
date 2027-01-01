<?php

namespace App\Console\Commands;

use App\Services\Provisioning\ProductionActivation;
use Illuminate\Console\Command;

final class ProductionHospitalActivation extends Command
{
    protected $signature='hospital:production-activation {action}';
    protected $description='Attended protected activation, verified public directory publication or disable';
    public function handle(ProductionActivation $service): int
    {
        try {
            $line=fgets(STDIN,16385);
            if(!is_string($line)||!str_ends_with($line,"\n"))return self::FAILURE;
            $input=json_decode($line,true,8,JSON_THROW_ON_ERROR);
            if(!is_array($input)||count($input)!==2||!is_array($input['approval']??null)||!is_string($input['token']??null))return self::FAILURE;
            $this->line(json_encode($service->handle($this->argument('action'),$input['approval'],$input['token']),JSON_THROW_ON_ERROR));
            return self::SUCCESS;
        }catch(\Throwable){$this->error('Production activation refused.');return self::FAILURE;}
    }
}
