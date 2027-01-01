<?php

namespace App\Services\Auth;

use App\Jobs\SendPatientAccessOtp;
use App\Models\User;
use App\Services\PatientAccessLinks;
use App\Support\PhoneNumberNormalizer;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\RateLimiter;
use Throwable;

/** Review candidate. Short locators never authenticate; one-time verified SMS challenges do. */
final class PatientAccessOtpFlow
{
    private const TABLE = 'patient_access_otp_challenges';
    private const LINKS = 'patient_access_short_links';
    private const MAX_ATTEMPTS = 5;

    public function __construct(
        private readonly ShortPatientAccessLinks $links,
        private readonly PatientAccessLinks $legacy,
        private readonly PhoneNumberNormalizer $phones,
    ) {}

    public function request(string $code, string $name, string $phone, string $sessionId, string $ip): string
    {
        $id = bin2hex(random_bytes(16)); // same response shape for valid and invalid locators
        if (! $this->links->enabled() || $sessionId === '' || ! $this->limit('request-ip', $ip, 12, 60)
            || ! $this->limit('request-code', $code, 5, 3600)) return $id;
        $located = $this->links->locate($code);
        if ($located === null) return $id;
        $otp = str_pad((string) random_int(0, 999999), 6, '0', STR_PAD_LEFT);
        $created = DB::transaction(function () use ($located, $code, $name, $phone, $sessionId, $id, $otp): bool {
            $patient = User::query()->lockForUpdate()->find($located->patient_id);
            $link = DB::table(self::LINKS)->where('id', $located->id)->lockForUpdate()->first();
            if ($patient === null || $link === null || $link->revoked_at !== null
                || ! hash_equals($link->locator_digest, $this->links->digest('locator', $code))
                || ! $this->links->canIssue($patient) || ! $this->legacy->matchesIdentity($patient, $name, $phone)) return false;
            $registered = $this->phones->normalize($patient->phone);
            $recent = DB::table(self::TABLE)->where('patient_id', $patient->id)->where('created_at', '>=', now()->subHour());
            if ((clone $recent)->count() >= 5 || (clone $recent)->where('created_at', '>', now()->subMinute())->exists()
                || (int) (clone $recent)->sum('failed_attempts') >= self::MAX_ATTEMPTS
                || ! $this->limit('sms-phone', $registered, 5, 3600)
                || ! $this->limit('sms-site', 'all', (int) config('auth.patient_access.sms_hourly_cap', 100), 3600)) return false;
            DB::table(self::TABLE)->where('patient_id', $patient->id)->whereIn('status', ['pending', 'sending', 'accepted'])
                ->update(['status' => 'revoked', 'updated_at' => now()]);
            DB::table(self::TABLE)->insert([
                'challenge_id' => $id, 'patient_id' => $patient->id, 'short_link_id' => $link->id,
                'session_digest' => $this->links->digest('session', $sessionId), 'phone_digest' => $this->links->digest('phone', $registered),
                'otp_digest' => $this->links->digest('otp', $id.':'.$otp), 'status' => 'pending',
                'expires_at' => now()->addMinutes(5), 'created_at' => now(), 'updated_at' => now(),
            ]);
            return true;
        }, 3);
        if ($created) {
            try {
                // No synchronous external send in production; deployment must provision a real queue worker.
                if (! app()->environment('testing') && in_array(config('queue.default'), ['sync', 'null'], true)) {
                    throw new \RuntimeException('Async SMS queue unavailable.');
                }
                SendPatientAccessOtp::dispatch($id, $otp)->onQueue('patient-otp')->afterCommit();
            } catch (Throwable) {
                DB::table(self::TABLE)->where('challenge_id', $id)->where('status', 'pending')->update(['status' => 'failed', 'updated_at' => now()]);
            }
        }
        return $id;
    }

    public function deliver(string $id, string $otp, SmsOtpSender $sender): void
    {
        if (! $this->links->enabled() || ! preg_match('/\A[a-f0-9]{32}\z/', $id) || ! preg_match('/\A[0-9]{6}\z/', $otp)) return;
        $hint = DB::table(self::TABLE)->where('challenge_id', $id)->first();
        if ($hint === null) return;
        $phone = DB::transaction(function () use ($id, $otp, $hint): ?string {
            $patient = User::query()->lockForUpdate()->find($hint->patient_id);
            $link = DB::table(self::LINKS)->where('id', $hint->short_link_id)->lockForUpdate()->first();
            $challenge = DB::table(self::TABLE)->where('challenge_id', $id)->lockForUpdate()->first();
            if (! $this->usable($patient, $link, $challenge, 'pending')
                || ! hash_equals($challenge->otp_digest, $this->links->digest('otp', $id.':'.$otp))) return null;
            DB::table(self::TABLE)->where('challenge_id', $id)->update(['status' => 'sending', 'updated_at' => now()]);
            return $this->phones->normalize($patient->phone);
        }, 3);
        if ($phone === null) return;
        $status = 'failed';
        try { $receipt = $sender->send($phone, $otp); if ($receipt !== '') $status = 'accepted'; }
        catch (Throwable) { /* Generic failure; no retry or credential/OTP logging. */ }
        DB::table(self::TABLE)->where('challenge_id', $id)->where('status', 'sending')
            ->where('expires_at', '>', now())->update(['status' => $status, 'updated_at' => now()]);
    }

    public function verify(string $id, string $otp, string $sessionId, string $ip): ?User
    {
        if (! $this->links->enabled() || $sessionId === '' || ! preg_match('/\A[a-f0-9]{32}\z/', $id)
            || ! preg_match('/\A[0-9]{6}\z/', $otp) || ! $this->limit('verify-ip', $ip, 30, 60)) return null;
        $hint = DB::table(self::TABLE)->where('challenge_id', $id)->first();
        if ($hint === null) return null;
        return DB::transaction(function () use ($hint, $id, $otp, $sessionId): ?User {
            // Consistent lock order across request, delivery, verify: patient, link, challenge.
            $patient = User::query()->lockForUpdate()->find($hint->patient_id);
            $link = DB::table(self::LINKS)->where('id', $hint->short_link_id)->lockForUpdate()->first();
            $challenge = DB::table(self::TABLE)->where('challenge_id', $id)->lockForUpdate()->first();
            if (! $this->usable($patient, $link, $challenge, 'accepted')
                || ! hash_equals($challenge->session_digest, $this->links->digest('session', $sessionId))
                || (int) $challenge->failed_attempts >= self::MAX_ATTEMPTS
                || (int) DB::table(self::TABLE)->where('patient_id', $patient->id)->where('created_at', '>=', now()->subHour())->sum('failed_attempts') >= self::MAX_ATTEMPTS) return null;
            if (! hash_equals($challenge->otp_digest, $this->links->digest('otp', $id.':'.$otp))) {
                DB::table(self::TABLE)->where('challenge_id', $id)->increment('failed_attempts', 1, ['updated_at' => now()]);
                return null;
            }
            DB::table(self::TABLE)->where('challenge_id', $id)->update(['status' => 'consumed', 'consumed_at' => now(), 'updated_at' => now()]);
            return $patient;
        }, 3);
    }

    private function usable(?User $patient, ?object $link, ?object $challenge, string $status): bool
    {
        return $patient !== null && $link !== null && $challenge !== null
            && (string) $patient->id === (string) $link->patient_id && (string) $patient->id === (string) $challenge->patient_id
            && (string) $link->id === (string) $challenge->short_link_id
            && $link->revoked_at === null && $challenge->status === $status
            && CarbonImmutable::parse($challenge->expires_at)->isFuture() && $this->links->canIssue($patient)
            && hash_equals($challenge->phone_digest, $this->links->digest('phone', $this->phones->normalize($patient->phone)));
    }

    /** Serialize the brief cache counter operation; never hold across SMS I/O. */
    private function limit(string $scope, string $value, int $max, int $seconds): bool
    {
        if ($max < 1) return false;
        $key = 'patient-otp:'.$this->links->digest($scope, $value);
        try {
            return Cache::lock($key.':lock', 5)->block(2, function () use ($key, $max, $seconds): bool {
                if (RateLimiter::tooManyAttempts($key, $max)) return false;
                RateLimiter::hit($key, $seconds);
                return true;
            });
        } catch (Throwable) { return false; }
    }
}
