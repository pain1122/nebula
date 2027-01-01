<?php
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void {
        Schema::table('hospital_provisioning_runs', function (Blueprint $table): void {
            $table->string('mode', 16)->default('simulation')->index();
            $table->string('claim_hash', 64)->nullable();
            $table->timestamp('lease_until')->nullable();
            $table->string('local_url', 191)->nullable();
        });
    }
    public function down(): void {
        Schema::table('hospital_provisioning_runs', function (Blueprint $table): void {
            $table->dropColumn(['mode','claim_hash','lease_until','local_url']);
        });
    }
};
