<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('patient_article_bookmarks', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('user_id')->constrained('users')->restrictOnDelete();
            $table->foreignId('article_id')->constrained('articles')->restrictOnDelete();
            $table->timestamps();
            $table->unique(['user_id', 'article_id']);
            $table->index(['user_id', 'updated_at']);
        });
    }

    public function down(): void
    {
        if (Schema::hasTable('patient_article_bookmarks') && DB::table('patient_article_bookmarks')->exists()) {
            throw new RuntimeException('Populated bookmarks must be retained; disable the feature instead.');
        }
        Schema::dropIfExists('patient_article_bookmarks');
    }
};
