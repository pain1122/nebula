<?php

namespace App\Http\Controllers\Api\Admin;

use App\Http\Controllers\Api\ApiController;
use App\Services\Provisioning\ProductionReservation;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

final class ProductionPlanController extends ApiController
{
    public function __invoke(Request $request, ProductionReservation $service): JsonResponse
    {
        $run = $service->reserve($request);
        return $this->successResponse([
            'id' => $run->public_id,
            'domain' => $run->domain,
            'status' => $run->status,
            'plan_sha256' => $run->execution_plan_sha256,
        ], status: $run->wasRecentlyCreated ? 201 : 200)->header('Cache-Control', 'no-store, private');
    }
}
