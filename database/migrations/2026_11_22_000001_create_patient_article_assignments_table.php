<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('patient_article_assignments', function (Blueprint $table): void {
            $table->foreignId('patient_id')->constrained('users')->restrictOnDelete();
            $table->foreignId('article_id')->constrained('articles')->restrictOnDelete();
            $table->primary(['patient_id', 'article_id']);
        });
    }

    public function down(): void
    {
        if (Schema::hasTable('patient_article_assignments') && DB::table('patient_article_assignments')->exists()) {
            throw new RuntimeException('Populated article assignments must be retained.');
        }
        Schema::dropIfExists('patient_article_assignments');
    }
};
