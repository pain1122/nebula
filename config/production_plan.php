<?php

return [
    'enabled' => env('CHECKUPINO_PRODUCTION_PLAN_ONLY', false),
    'descriptor_sha256' => env('CHECKUPINO_PRODUCTION_DESCRIPTOR_SHA256'),
    'preflight' => env('CHECKUPINO_PRODUCTION_PREFLIGHT', false),
    'approval_sha256' => env('CHECKUPINO_PREFLIGHT_APPROVAL_SHA256'),
    'execution_lease' => env('CHECKUPINO_PRODUCTION_EXECUTION_LEASE', false),
    'execution_approval_sha256' => env('CHECKUPINO_EXECUTION_APPROVAL_SHA256'),
    'private_files_receipt' => env('CHECKUPINO_PRODUCTION_PRIVATE_FILES_RECEIPT', false),
    'private_files_receipt_sha256' => env('CHECKUPINO_PRIVATE_FILES_RECEIPT_SHA256'),
    'shared_catalog' => env('CHECKUPINO_PRODUCTION_SHARED_CATALOG', false),
    'shared_approval_sha256' => env('CHECKUPINO_SHARED_APPROVAL_SHA256'),
    'shared_receipt_sha256' => env('CHECKUPINO_SHARED_RECEIPT_SHA256'),
    'private_runtime' => env('CHECKUPINO_PRODUCTION_PRIVATE_RUNTIME', false),
    'runtime_approval_sha256' => env('CHECKUPINO_RUNTIME_APPROVAL_SHA256'),
    'runtime_receipt_sha256' => env('CHECKUPINO_RUNTIME_RECEIPT_SHA256'),
];
