<?php

namespace App\Http\Controllers\Auth;

use App\Services\PatientAccessLinks;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Validator;

final class PatientAccessController
{
    public function __invoke(Request $request, PatientAccessLinks $links): JsonResponse
    {
        abort_unless(config('auth.patient_access.enabled') === true, 404);
        if (Auth::guard('web')->check()) {
            return response()->json(['message' => 'A session is already open.'], 409)
                ->header('Cache-Control', 'private, no-store');
        }

        $fields = Validator::make($request->only('token', 'full_name', 'phone'), [
            'token' => ['required', 'string', 'regex:/\A[a-f0-9]{64}\z/'],
            'full_name' => ['required', 'string', 'max:200'],
            'phone' => ['required', 'string', 'max:40'],
        ]);
        $data = $fields->fails() ? null : $fields->validated();
        $patient = $data === null ? null : $links->redeem($data['token'], $data['full_name'], $data['phone']);
        if ($patient === null) {
            return response()->json(['message' => 'The patient access link could not be verified.'], 422)
                ->header('Cache-Control', 'private, no-store');
        }

        Auth::guard('web')->login($patient);
        $request->session()->regenerate();
        $request->session()->put(PatientAccessLinks::SESSION_PATIENT, $patient->public_id);

        return response()->json(['success' => true])->header('Cache-Control', 'private, no-store');
    }
}
