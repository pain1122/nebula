<?php

namespace App\Http\Controllers\Api;

use App\Services\PatientAccessLinks;
use Illuminate\Http\Request;

class MeController extends ApiController
{
    public function __invoke(Request $request)
    {
        $user = $request->user();
        $fromPatientLink = $request->hasSession()
            && $request->session()->get(PatientAccessLinks::SESSION_PATIENT) === $user->public_id;

        return $this->successResponse(
            data: [...$this->formatUser($user), 'phone' => $user->phone,
                ...($fromPatientLink ? ['signed_in_with_patient_link' => true] : [])],
            message: 'Current user info.'
        )->header('Cache-Control', 'private, no-store');
    }
}
