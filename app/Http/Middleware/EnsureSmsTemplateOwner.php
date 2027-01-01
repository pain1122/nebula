<?php

namespace App\Http\Middleware;

use App\Services\Auth\SmsTemplateSettings;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

final class EnsureSmsTemplateOwner
{
    public function handle(Request $request, Closure $next): Response
    {
        app(SmsTemplateSettings::class)->actor($request->user());

        return $next($request);
    }
}
