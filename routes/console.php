<?php

use App\Jobs\ExpireOverdueReservationHolds;
use App\Jobs\MaterializeDoctorVisitSlots;
use App\Services\PatientAccessLinks;
use Illuminate\Foundation\Inspiring;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Schedule;

Artisan::command('inspire', function () {
    $this->comment(Inspiring::quote());
})->purpose('Display an inspiring quote');

Artisan::command('patient-access:link {patient}', function (PatientAccessLinks $links, \App\Services\Auth\ShortPatientAccessLinks $shortLinks) {
    try {
        $patient = (string) $this->argument('patient');
        $result = $shortLinks->enabled() ? ['url' => $shortLinks->issue($patient)] : $links->issue($patient);
        $this->line(json_encode($result, JSON_THROW_ON_ERROR));
    } catch (DomainException $error) {
        $this->error($error->getMessage());

        return 1;
    }

    return 0;
})->purpose('Issue a reusable access link for an active patient');

Schedule::job(new ExpireOverdueReservationHolds)
    ->everyMinute()
    ->withoutOverlapping();

Schedule::job(new MaterializeDoctorVisitSlots)
    ->dailyAt('00:05')
    ->withoutOverlapping();
