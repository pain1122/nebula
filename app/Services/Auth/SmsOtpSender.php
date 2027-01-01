<?php

namespace App\Services\Auth;

interface SmsOtpSender
{
    /** Return the provider acceptance receipt, or throw a generic exception. */
    public function send(string $mobile, string $otp): string;
}
