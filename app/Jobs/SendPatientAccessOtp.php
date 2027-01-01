<?php

namespace App\Jobs;

use App\Services\Auth\PatientAccessOtpFlow;
use App\Services\Auth\SmsOtpSender;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldBeEncrypted;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;

/** Encrypted payload; no retries after ambiguous vendor acceptance. */
final class SendPatientAccessOtp implements ShouldQueue, ShouldBeEncrypted
{
    use Dispatchable, InteractsWithQueue, Queueable;

    public int $tries = 1;
    public int $timeout = 20;
    public bool $failOnTimeout = true;

    public function __construct(private readonly string $challengeId, private readonly string $otp) {}

    public function handle(PatientAccessOtpFlow $flow, SmsOtpSender $sender): void
    {
        $flow->deliver($this->challengeId, $this->otp, $sender);
    }
}
