<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('article_pdf_uploads', function (Blueprint $table): void {
            $table->id();
            $table->ulid('public_id')->unique();
            $table->foreignId('actor_user_id')->constrained('users')->restrictOnDelete();
            $table->foreignId('article_id')->nullable()->constrained('articles')->restrictOnDelete();
            $table->string('language', 2);
            $table->string('title', 200);
            $table->string('object_key', 255)->unique();
            $table->char('checksum_sha256', 64);
            $table->unsignedBigInteger('size_bytes');
            $table->timestamp('created_at');
            $table->index(['actor_user_id', 'article_id']);
        });
        Schema::create('article_pdf_upload_links', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('article_id')->constrained('articles')->restrictOnDelete();
            $table->unsignedInteger('version');
            $table->string('language', 2);
            $table->foreignId('upload_id')->constrained('article_pdf_uploads')->restrictOnDelete();
            $table->foreign(['article_id', 'version'], 'pdf_upload_version_owner_fk')
                ->references(['article_id', 'version'])->on('article_versions')->restrictOnDelete();
            $table->unique(['article_id', 'version', 'language'], 'pdf_upload_version_language_unique');
        });
    }

    public function down(): void
    {
        if (DB::table('article_pdf_upload_links')->exists() || DB::table('article_pdf_uploads')->exists()) {
            throw new RuntimeException('Retain editorial PDF upload history during rollback.');
        }
        Schema::drop('article_pdf_upload_links');
        Schema::drop('article_pdf_uploads');
    }
};
