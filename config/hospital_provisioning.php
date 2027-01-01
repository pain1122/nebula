<?php
return [
    'enabled' => env('CHECKUPINO_HOSPITAL_PROVISIONING_SIMULATION', false),
    'execute_plans' => env('CHECKUPINO_HOSPITAL_PROVISIONING_EXECUTE_PLANS', false),
    'planning' => env('CHECKUPINO_HOSPITAL_PROVISIONING_PLANNING', false),
    'shared_catalog' => env('CHECKUPINO_HOSPITAL_PROVISIONING_SHARED_CATALOG', false),
    'local_execution' => env('CHECKUPINO_HOSPITAL_PROVISIONING_LOCAL', false),
    'base_domain' => 'checkupino.ir',
];
