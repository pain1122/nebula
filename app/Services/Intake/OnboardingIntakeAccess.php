<?php

namespace App\Services\Intake;

use App\Models\User;
use Illuminate\Http\Request;

final class OnboardingIntakeAccess
{
    private const PREFIX = 'clinical_onboarding.intakes.';

    public static function grant(Request $request, User $patient): void
    {
        if ($request->hasSession()) {
            $request->session()->put(self::PREFIX.$patient->public_id, $request->user()->getAuthIdentifier());
        }
    }

    public static function allows(Request $request, User $actor, string $patientPublicId): bool
    {
        return $request->hasSession()
            && $request->session()->get(self::PREFIX.$patientPublicId) === $actor->getAuthIdentifier();
    }
}
