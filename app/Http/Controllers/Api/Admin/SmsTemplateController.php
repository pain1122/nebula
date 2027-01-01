<?php

namespace App\Http\Controllers\Api\Admin;

use App\Http\Controllers\Api\ApiController;
use App\Services\Auth\SmsTemplateSettings;
use Illuminate\Http\Request;

final class SmsTemplateController extends ApiController
{
    public function show(Request $request, SmsTemplateSettings $settings)
    {
        abort_if($request->query() !== [], 422);
        return $this->successResponse($settings->read($request->user()))->header('Cache-Control', 'no-store, private');
    }

    public function update(Request $request, SmsTemplateSettings $settings)
    {
        abort_if($request->query() !== [], 422);
        return $this->successResponse($settings->update($request))->header('Cache-Control', 'no-store, private');
    }
}
