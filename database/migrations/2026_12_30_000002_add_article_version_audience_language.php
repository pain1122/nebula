<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('article_versions') || Schema::hasColumn('article_versions', 'audience_language')) {
            throw new RuntimeException('Article audience schema is missing its foundation or already partially applied.');
        }

        // Historical v1-v3 rows stay untouched, with NULL indicating that their audience derives from verified translations.
        Schema::table('article_versions', function (Blueprint $table): void {
            $table->enum('audience_language', ['en', 'fa', 'ar'])->nullable();
        });
    }

    public function down(): void
    {
        if (! Schema::hasColumn('article_versions', 'audience_language')
            || DB::table('article_versions')->where('schema_version', '>=', 4)->exists()
            || DB::table('article_versions')->whereNotNull('audience_language')->exists()) {
            throw new RuntimeException('Article audience history exists or schema is partial; retain the column during application rollback.');
        }

        Schema::table('article_versions', function (Blueprint $table): void {
            $table->dropColumn('audience_language');
        });
    }
};
