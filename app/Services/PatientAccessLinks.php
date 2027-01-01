<?php

namespace App\Services;

use App\Enums\UserRole;
use App\Models\User;
use App\Support\PhoneNumberNormalizer;
use DomainException;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Facades\Storage;

final class PatientAccessLinks
{
    public const SESSION_PATIENT = 'patient_access_session_patient';

    private const MAX_ATTEMPTS = 5;

    private const RETRY_WINDOW_SECONDS = 60;

    public function __construct(private readonly PhoneNumberNormalizer $phones) {}

    public function issue(string $publicId): array
    {
        if (config('auth.patient_access.enabled') !== true) {
            throw new DomainException('Patient access is disabled.');
        }
        $patient = $this->eligiblePatient($publicId);
        if ($patient === null || ! $this->canIssue($patient)) {
            throw new DomainException('An active patient with a full name and phone number is required.');
        }

        $token = $this->token($patient);
        $disk = Storage::disk('local');
        $path = $this->path(hash('sha256', $token));
        $registered = $disk->get($path);
        if ($registered !== $patient->public_id && ($registered !== null || ! $disk->put($path, $patient->public_id, 'private'))) {
            throw new DomainException('The patient access link could not be stored.');
        }

        return ['url' => $this->url($token)];
    }

    public function canIssue(User $patient): bool
    {
        return config('auth.patient_access.enabled') === true
            && $patient->permitsAuthentication()
            && $patient->getRoleNames()->all() === [UserRole::Patient->value]
            && $this->patientName($patient) !== ''
            && $this->phones->normalize($patient->phone) !== '';
    }

    public function existingUrl(User $patient): ?string
    {
        if (! $this->canIssue($patient)) {
            return null;
        }

        $token = $this->token($patient);

        return Storage::disk('local')->get($this->path(hash('sha256', $token))) === $patient->public_id
            ? $this->url($token)
            : null;
    }

    private function token(User $patient): string
    {
        $key = (string) config('app.key');
        if ($key === '') {
            throw new DomainException('The application key is required to issue a patient access link.');
        }

        return hash_hmac('sha256', 'checkupino:patient-access:v1:'.$patient->public_id, $key);
    }

    private function url(string $token): string
    {
        return rtrim((string) config('auth.patient_access.panel_origin'), '/').'/panel/patient-access#'.$token;
    }

    public function redeem(string $token, string $fullName, string $phone): ?User
    {
        if (config('auth.patient_access.enabled') !== true || ! preg_match('/\A[a-f0-9]{64}\z/', $token)) {
            return null;
        }

        $verifier = hash('sha256', $token);
        $publicId = Storage::disk('local')->get($this->path($verifier));
        $attempts = 'patient-access:verification:'.$verifier;
        if ($publicId === null || RateLimiter::tooManyAttempts($attempts, self::MAX_ATTEMPTS)) {
            return null;
        }

        $patient = $this->eligiblePatient($publicId);
        $name = $patient === null ? '' : $this->patientName($patient);
        $number = $this->phones->normalize($patient?->phone);
        if ($patient === null || $name === '' || $number === '' || ! hash_equals($name, $this->name($fullName))
            || ! hash_equals($number, $this->phones->normalize($phone))) {
            RateLimiter::hit($attempts, self::RETRY_WINDOW_SECONDS);

            return null;
        }

        RateLimiter::clear($attempts);

        return $patient;
    }

    public function matchesIdentity(User $patient, string $fullName, string $phone): bool
    {
        $name = $this->patientName($patient);
        $number = $this->phones->normalize($patient->phone);
        return $name !== '' && $number !== '' && hash_equals($name, $this->name($fullName))
            && hash_equals($number, $this->phones->normalize($phone));
    }
    private function eligiblePatient(string $publicId): ?User
    {
        $patient = User::query()->with('roles')->where('public_id', $publicId)->first();

        return $patient?->permitsAuthentication() && $patient->getRoleNames()->all() === [UserRole::Patient->value]
            ? $patient
            : null;
    }

    private function path(string $verifier): string
    {
        return 'patient-access/'.$verifier;
    }

    private function patientName(User $patient): string
    {
        $first = trim((string) $patient->first_name);
        $last = trim((string) $patient->last_name);

        return $this->name($first !== '' && $last !== '' ? $first.' '.$last : $patient->name);
    }

    private function name(?string $name): string
    {
        $name = strtr((string) $name, ['ي' => 'ی', 'ك' => 'ک', "\u{200C}" => ' ']);

        return mb_strtolower(trim(preg_replace('/[\s\p{Z}]+/u', ' ', $name) ?? ''));
    }
}
