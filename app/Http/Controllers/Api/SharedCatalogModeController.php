<?php

namespace App\Http\Controllers\Api;

use App\Services\Content\ArticleSourceIdentity;
use App\Services\Content\SharedCatalogMode;
use Illuminate\Http\Request;

final class SharedCatalogModeController extends ApiController
{
    public function show(Request $request,SharedCatalogMode $mode)
    {
        abort_unless(app(ArticleSourceIdentity::class)->enabled()&&$request->user()?->hasRole('admin'),403);
        return $this->successResponse(data:['mode'=>$mode->read()]);
    }

    public function update(Request $request,SharedCatalogMode $mode)
    {
        return $this->successResponse(data:['mode'=>$mode->update($request)]);
    }
}