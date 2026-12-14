<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('questionnaires', function (Blueprint $table): void {
            $table->json('intake_definition')->nullable();
        });

        Schema::create('patient_intake_submissions', function (Blueprint $table): void {
            $table->id();
            $table->ulid('public_id')->unique();
            $table->foreignId('questionnaire_id')->constrained()->restrictOnDelete();
            $table->foreignId('patient_id')->constrained('users')->restrictOnDelete();
            $table->unsignedInteger('questionnaire_version');
            $table->uuid('request_id');
            $table->longText('payload');
            $table->timestamp('submitted_at');
            $table->unique(['patient_id', 'questionnaire_id', 'request_id'], 'intake_patient_request_unique');
            $table->index(['patient_id', 'questionnaire_id', 'id'], 'intake_patient_questionnaire_index');
        });
    }

    public function down(): void
    {
        if (DB::table('patient_intake_submissions')->exists() || DB::table('questionnaires')->whereNotNull('intake_definition')->exists()) {
            throw new \RuntimeException('Preserve configured questionnaires and recorded patient intakes before rolling back their schema.');
        }

        Schema::dropIfExists('patient_intake_submissions');
        Schema::table('questionnaires', function (Blueprint $table): void {
            $table->dropColumn('intake_definition');
        });
    }
};
