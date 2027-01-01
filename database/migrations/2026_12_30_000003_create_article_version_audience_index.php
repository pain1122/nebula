<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasColumn('article_versions', 'audience_language') || Schema::hasTable('article_version_audience_index')) {
            throw new RuntimeException('Article audience projection foundation is unavailable or partially applied.');
        }
        Schema::create('article_version_audience_index', function (Blueprint $table): void {
            $table->foreignId('article_version_id')->primary()->constrained('article_versions')->restrictOnDelete();
            $table->char('content_hash', 64);
            $table->boolean('audience_en');
            $table->boolean('audience_fa');
            $table->boolean('audience_ar');
            foreach (['en', 'fa', 'ar'] as $language) {
                $table->index(['audience_'.$language, 'article_version_id'], 'article_audience_'.$language.'_index');
            }
        });
    }

    public function down(): void
    {
        if (! Schema::hasTable('article_version_audience_index') || DB::table('article_version_audience_index')->exists()) {
            throw new RuntimeException('Article audience projection exists or schema is partial; retain the table during rollback.');
        }
        Schema::drop('article_version_audience_index');
    }
};
