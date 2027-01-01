<?php

namespace App\Services\Auth;

use App\Models\User;
use App\Services\PatientAccessLinks;
use App\Support\PhoneNumberNormalizer;
use DomainException;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;

/** Review candidate: short code is a locator, never an authentication token. */
final class ShortPatientAccessLinks
{
    private const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

    public function __construct(
        private readonly PatientAccessLinks $legacy,
        private readonly PhoneNumberNormalizer $phones,
    ) {}

    public function enabled(): bool
    {
        return config('auth.patient_access.enabled') === true
            && config('auth.patient_access.short_links_enabled') === true;
    }

    public function canIssue(User $patient): bool
    {
        return $this->enabled() && $this->legacy->canIssue($patient)
            && (bool) preg_match('/\A09[0-9]{9}\z/', $this->phones->normalize($patient->phone));
    }

    public function issue(string $publicId): string
    {
        if (! $this->enabled()) {
            throw new DomainException('Short patient access is disabled.');
        }
        // Retry only uniqueness races. Lock the patient first for stable issuance.
        for ($attempt = 0; $attempt < 5; $attempt++) {
            try {
                return DB::transaction(function () use ($publicId): string {
                    $patient = User::query()->where('public_id', $publicId)->lockForUpdate()->first();
                    if ($patient === null || ! $this->canIssue($patient)) {
                        throw new DomainException('Short patient access is unavailable.');
                    }
                    $row = DB::table('patient_access_short_links')->where('patient_id', $patient->id)->lockForUpdate()->first();
                    if ($row !== null) {
                        // Revoked locators require an explicit rotation; never silently reactivate.
                        if ($row->revoked_at !== null) throw new DomainException('Patient access is revoked.');
                        return $this->url($this->decrypt($row));
                    }
                    $code = '';
                    for ($i = 0; $i < 8; $i++) $code .= self::ALPHABET[random_int(0, 31)];
                    DB::table('patient_access_short_links')->insert([
                        'patient_id' => $patient->id, 'locator_digest' => $this->digest('locator', $code),
                        'encrypted_locator' => Crypt::encryptString($code), 'created_at' => now(), 'updated_at' => now(),
                    ]);
                    return $this->url($code);
                }, 3);
            } catch (UniqueConstraintViolationException) {
                // Database-level unique constraints prevent assigning the same code to two patients.
            }
        }
        throw new DomainException('Short patient access could not be issued.');
    }

    public function existingUrl(User $patient): ?string
    {
        if (! $this->canIssue($patient)) return null;
        $row = DB::table('patient_access_short_links')->where('patient_id', $patient->id)->whereNull('revoked_at')->first();
        return $row === null ? null : $this->url($this->decrypt($row));
    }

    /** Internal lookup only: never disclose existence to unauthenticated callers. */
    public function locate(string $code): ?object
    {
        if (! $this->enabled() || ! $this->validCode($code)) return null;
        return DB::table('patient_access_short_links')->where('locator_digest', $this->digest('locator', $code))->whereNull('revoked_at')->first();
    }

    public function digest(string $purpose, string $value): string
    {
        $key = (string) config('app.key');
        $site = (string) config('settings.scope_keys.marketplace_site');
        if ($key === '' || $site === '') throw new DomainException('Patient access is not configured.');
        return hash_hmac('sha256', json_encode(['checkupino:patient-short:v1', $site, $purpose, $value], JSON_THROW_ON_ERROR), $key);
    }

    private function decrypt(object $row): string
    {
        $code = Crypt::decryptString($row->encrypted_locator);
        if (! $this->validCode($code) || ! hash_equals($row->locator_digest, $this->digest('locator', $code))) {
            throw new DomainException('Patient access is unavailable.');
        }
        return $code;
    }

    private function validCode(string $code): bool
    { return (bool) preg_match('/\A[0-9A-HJKMNP-TV-Z]{8}\z/', $code); }

    private function url(string $code): string
    {
        // Keep canonical panel route until /p alias has been approved and tested on both hosts.
        return rtrim((string) config('auth.patient_access.panel_origin'), '/').'/panel/patient-access#'.$code;
    }
}
