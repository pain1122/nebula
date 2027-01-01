<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // Existing local integer FK rows stay valid and are never rewritten from ambiguous IDs.
        // Only central references live here, owned by the local patient. No cross-database FK.
        Schema::create('patient_shared_article_refs', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('user_id')->constrained('users')->restrictOnDelete();
            $table->enum('kind', ['bookmark', 'assignment']);
            $table->ulid('article_public_id');
            $table->timestamps();
            $table->unique(['user_id', 'kind', 'article_public_id'], 'shared_article_ref_owner_unique');
        });
    }

    public function down(): void
    {
        if (DB::table('patient_shared_article_refs')->exists()) {
            throw new RuntimeException('Retain populated shared article references during rollback.');
        }
        Schema::drop('patient_shared_article_refs');
    }
};