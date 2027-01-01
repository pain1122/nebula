<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\DB;

return new class extends Migration {
    public function up(): void {
        Schema::table("hospital_provisioning_runs", function (Blueprint $table): void {
            $table->foreignId("tenant_instance_id")->nullable()->unique()->constrained()->restrictOnDelete();
            $table->json("execution_plan")->nullable();
            $table->string("execution_plan_sha256",64)->nullable();
        });
    }
    public function down(): void {
        if (DB::table("hospital_provisioning_runs")->whereNotNull("execution_plan")->exists()) throw new RuntimeException("Refusing to discard reserved hospital plans.");
        Schema::table("hospital_provisioning_runs", function (Blueprint $table): void {
            $table->dropConstrainedForeignId("tenant_instance_id");
            $table->dropColumn(["execution_plan","execution_plan_sha256"]);
        });
    }
};
