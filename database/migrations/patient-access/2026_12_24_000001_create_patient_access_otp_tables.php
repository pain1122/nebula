<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('patient_access_short_links', function (Blueprint $table) {
            $table->id();
            $table->foreignId('patient_id')->unique()->constrained('users')->restrictOnDelete();
            $table->char('locator_digest', 64)->unique();
            $table->text('encrypted_locator');
            $table->timestamp('revoked_at')->nullable();
            $table->timestamps();
        });

        Schema::create('patient_access_otp_challenges', function (Blueprint $table) {
            $table->char('challenge_id', 32)->primary();
            $table->foreignId('patient_id')->constrained('users')->restrictOnDelete();
            $table->foreignId('short_link_id')->constrained('patient_access_short_links')->restrictOnDelete();
            $table->char('session_digest', 64);
            $table->char('phone_digest', 64);
            $table->char('otp_digest', 64);
            $table->unsignedSmallInteger('failed_attempts')->default(0);
            $table->string('status', 16)->default('pending');
            $table->timestamp('expires_at')->index();
            $table->timestamp('consumed_at')->nullable();
            $table->timestamps();
            $table->index(['patient_id','created_at']);
            $table->index(['short_link_id','status']);
        });
    }

    public function down(): void
    {
        if (Schema::hasTable('patient_access_otp_challenges') && DB::table('patient_access_otp_challenges')->exists()) {
            throw new \RuntimeException('Cannot drop patient_access_otp_challenges: table is not empty.');
        }
        if (Schema::hasTable('patient_access_short_links') && DB::table('patient_access_short_links')->exists()) {
            throw new \RuntimeException('Cannot drop patient_access_short_links: table is not empty.');
        }

        Schema::dropIfExists('patient_access_otp_challenges');
        Schema::dropIfExists('patient_access_short_links');
    }
};
