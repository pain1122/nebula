<?php
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void {
        Schema::table('hospital_provisioning_runs', function (Blueprint $table): void {
            $table->json('hospital_details')->nullable();
        });
    }
    public function down(): void {
        Schema::table('hospital_provisioning_runs', function (Blueprint $table): void {
            $table->dropColumn('hospital_details');
        });
    }
};
