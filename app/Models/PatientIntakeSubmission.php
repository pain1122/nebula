<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Concerns\HasUlids;
use Illuminate\Database\Eloquent\Model;

final class PatientIntakeSubmission extends Model
{
    use HasUlids;

    public $timestamps = false;

    protected $fillable = ['questionnaire_id', 'patient_id', 'questionnaire_version', 'request_id', 'payload', 'submitted_at'];

    protected $hidden = ['payload', 'request_id'];

    public function uniqueIds(): array
    {
        return ['public_id'];
    }

    protected function casts(): array
    {
        return ['payload' => 'encrypted:array', 'submitted_at' => 'immutable_datetime'];
    }
}
