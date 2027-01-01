<?php

namespace App\Http\Controllers\Auth;

use App\Services\Auth\PatientAccessOtpFlow;
use App\Services\Auth\ShortPatientAccessLinks;
use App\Services\PatientAccessLinks;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Validator;
use Throwable;

final class PatientAccessOtpController
{
    public function requestOtp(Request $request, ShortPatientAccessLinks $links, PatientAccessOtpFlow $flow): JsonResponse
    {
        abort_unless($links->enabled(), 404);
        if (Auth::guard('web')->check()) return $this->reply(['message' => 'A session is already open.'], 409);
        $fields = Validator::make($request->only('code', 'full_name', 'phone'), [
            'code' => ['required', 'string', 'regex:/\A[0-9A-HJKMNP-TV-Z]{8}\z/'],
            'full_name' => ['required', 'string', 'max:200'], 'phone' => ['required', 'string', 'max:40'],
        ]);
        if ($fields->fails()) return $this->invalid();
        $data = $fields->validated();
        try {
            $id = $flow->request($data['code'], $data['full_name'], $data['phone'], $request->session()->getId(), $request->ip() ?? 'unknown');
        } catch (Throwable) {
            // Fail closed; do not reveal whether the locator/identity exists.
            $id = bin2hex(random_bytes(16));
        }
        return $this->reply(['challenge_id' => $id], 202);
    }

    public function verifyOtp(Request $request, ShortPatientAccessLinks $links, PatientAccessOtpFlow $flow): JsonResponse
    {
        abort_unless($links->enabled(), 404);
        if (Auth::guard('web')->check()) return $this->reply(['message' => 'A session is already open.'], 409);
        $fields = Validator::make($request->only('challenge_id', 'otp'), [
            'challenge_id' => ['required', 'string', 'regex:/\A[a-f0-9]{32}\z/'],
            'otp' => ['required', 'string', 'regex:/\A[0-9]{6}\z/'],
        ]);
        if ($fields->fails()) return $this->invalid();
        $data = $fields->validated();
        try {
            $patient = $flow->verify($data['challenge_id'], $data['otp'], $request->session()->getId(), $request->ip() ?? 'unknown');
        } catch (Throwable) { return $this->invalid(); }
        if ($patient === null) return $this->invalid();
        Auth::guard('web')->login($patient);
        $request->session()->regenerate();
        $request->session()->put(PatientAccessLinks::SESSION_PATIENT, $patient->public_id);
        return $this->reply(['success' => true], 200);
    }

    private function invalid(): JsonResponse
    { return $this->reply(['message' => 'The patient access code could not be verified.'], 422); }

    private function reply(array $data, int $status): JsonResponse
    { return response()->json($data, $status)->header('Cache-Control', 'private, no-store'); }
}
