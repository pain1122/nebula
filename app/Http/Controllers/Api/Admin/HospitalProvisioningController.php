<?php
namespace App\Http\Controllers\Api\Admin;

use App\Http\Controllers\Api\ApiController;
use App\Models\HospitalProvisioningRun;
use App\Services\Provisioning\HospitalProvisioning;
use App\Services\Provisioning\ProductionPlanRead;
use App\Services\SiteLogo;
use Illuminate\Http\Request;

final class HospitalProvisioningController extends ApiController
{
    public function index(Request $request, HospitalProvisioning $service) {
        if (config('production_plan.enabled') === true) return $this->successResponse(app(ProductionPlanRead::class)->index($request))->header('Cache-Control','no-store, private');
        $service->authorize($request);
        return $this->successResponse(['mode'=>HospitalProvisioning::mode(),'base_domain'=>config('hospital_provisioning.base_domain'),
            'runs'=>HospitalProvisioningRun::latest()->limit(100)->get()->map(fn ($run)=>$service->project($run))->values()])
            ->header('Cache-Control','no-store, private');
    }
    public function store(Request $request, HospitalProvisioning $service, SiteLogo $logo) {
        return $this->successResponse($service->project($service->create($request,$logo)), status:202)->header('Cache-Control','no-store, private');
    }
    public function show(Request $request,string $run,HospitalProvisioning $service) {
        if (config('production_plan.enabled') === true) return $this->successResponse(app(ProductionPlanRead::class)->show($request,$run))->header('Cache-Control','no-store, private');
        $service->authorize($request);
        return $this->successResponse($service->project(HospitalProvisioningRun::where('public_id',$run)->firstOrFail()))->header('Cache-Control','no-store, private');
    }
    public function logs(Request $request,string $run,HospitalProvisioning $service) {
        if (config('production_plan.enabled') === true) return $this->successResponse(app(ProductionPlanRead::class)->logs($request,$run))->header('Cache-Control','no-store, private');
        $service->authorize($request);
        return $this->successResponse(['events'=>HospitalProvisioningRun::where('public_id',$run)->firstOrFail()->events])->header('Cache-Control','no-store, private');
    }
    public function retry(Request $request,string $run,HospitalProvisioning $service) {
        return $this->successResponse($service->project($service->retry($request,$run)),status:202)->header('Cache-Control','no-store, private');
    }
}
