<?php

namespace App\Enums;

/** Only code-owned, implemented message purposes can select provider templates. */
enum SmsTemplatePurpose: string
{
    case PatientOtp = 'patient_otp';
}
