<?php
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void {
        Schema::create('hospital_provisioning_runs', function (Blueprint $table): void {
            $table->id();
            $table->ulid('public_id')->unique();
            $table->foreignId('actor_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('domain', 191)->unique();
            $table->uuid('idempotency_key')->unique();
            $table->string('fingerprint', 64);
            $table->string('status', 30)->index();
            $table->json('appearance');
            $table->json('stages');
            $table->json('events');
            $table->string('fail_stage', 32)->nullable();
            $table->timestamp('available_at')->index();
            $table->timestamps();
        });
    }
    public function down(): void { Schema::dropIfExists('hospital_provisioning_runs'); }
};
