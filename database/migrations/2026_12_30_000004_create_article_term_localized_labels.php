<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('article_term_localized_labels', function (Blueprint $table): void {
            $table->foreignId('term_version_id')->constrained('article_term_versions')->restrictOnDelete();
            $table->enum('language', ['en', 'ar']);
            $table->char('source_sha256', 64);
            $table->string('label', 200);
            $table->foreignId('actor_user_id')->constrained('users')->restrictOnDelete();
            $table->timestamp('created_at');
            $table->primary(['term_version_id', 'language']);
        });
    }

    public function down(): void
    {
        if (DB::table('article_term_localized_labels')->exists()) {
            throw new RuntimeException('Retain approved localized labels during rollback.');
        }
        Schema::drop('article_term_localized_labels');
    }
};
