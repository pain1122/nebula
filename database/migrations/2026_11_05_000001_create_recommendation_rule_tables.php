<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('recommendation_rules', function (Blueprint $table): void {
            $table->id();
            $table->ulid('public_id')->unique();
            $table->string('slug', 160)->unique();
            $table->foreignId('author_user_id')->constrained('users')->restrictOnDelete();
            $table->boolean('enabled')->default(false)->index();
            $table->unsignedBigInteger('revision')->default(1);
            $table->json('content');
            $table->char('content_hash', 64);
            $table->timestamps();
        });
    }

    public function down(): void
    {
        if (! Schema::hasColumns('recommendation_rules', ['enabled', 'revision', 'content']) || DB::table('recommendation_rules')->exists()) {
            throw new RuntimeException('Unexpected schema or saved rules exist. Retain the recommendation table during rollback.');
        }

        Schema::drop('recommendation_rules');
    }
};
