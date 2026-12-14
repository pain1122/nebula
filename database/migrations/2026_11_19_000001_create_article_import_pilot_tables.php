<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        foreach (['article_import_runs', 'article_import_bindings', 'article_import_items'] as $table) {
            if (Schema::hasTable($table)) {
                throw new RuntimeException('An import table already exists. Inspect the schema before retrying.');
            }
        }

        Schema::create('article_import_runs', function (Blueprint $table): void {
            $table->engine = 'InnoDB';
            $table->uuid('id')->primary();
            $table->foreignId('actor_user_id')->constrained('users')->restrictOnDelete();
            $table->char('package_sha256', 64)->unique();
            $table->string('source_instance', 64);
            $table->char('export_set_hash', 64);
            $table->char('profile_hash', 64);
            $table->char('plan_hash', 64);
            $table->char('initial_target_snapshot_hash', 64);
            $table->char('initial_entities_hash', 64);
            $table->unsignedBigInteger('initial_catalog_revision');
            $table->timestamp('created_at');
        });

        Schema::create('article_import_bindings', function (Blueprint $table): void {
            $table->engine = 'InnoDB';
            $table->id();
            $table->string('source_instance', 64);
            $table->string('kind', 16);
            $table->unsignedBigInteger('source_id');
            // Default foreign-key actions restrict deletion and permit the target shape check in MySQL.
            $table->foreignId('article_id')->nullable()->unique()->constrained('articles');
            $table->foreignId('term_id')->nullable()->unique()->constrained('article_terms');
            $table->dateTime('source_modified_utc', 3)->nullable();
            $table->char('source_hash', 64);
            $table->char('transform_hash', 64);
            $table->char('profile_hash', 64);
            $table->unsignedInteger('target_version');
            $table->char('target_content_hash', 64);
            $table->char('target_state_hash', 64);
            $table->json('publication_holds');
            $table->foreignUuid('last_run_id')->constrained('article_import_runs')->restrictOnDelete();
            $table->timestamps();
            $table->unique(['source_instance', 'kind', 'source_id'], 'article_import_source_unique');
        });

        if (DB::getDriverName() === 'sqlite') {
            foreach (['INSERT', 'UPDATE'] as $operation) {
                DB::unprepared("CREATE TRIGGER article_import_binding_target_{$operation} BEFORE {$operation} ON article_import_bindings
                    WHEN NOT ((NEW.kind = 'post' AND NEW.article_id IS NOT NULL AND NEW.term_id IS NULL)
                    OR (NEW.kind IN ('category', 'tag') AND NEW.term_id IS NOT NULL AND NEW.article_id IS NULL))
                    BEGIN SELECT RAISE(ABORT, 'Invalid article import binding target'); END");
            }
        } else {
            DB::statement("ALTER TABLE article_import_bindings ADD CONSTRAINT article_import_binding_target_check
                CHECK ((kind = 'post' AND article_id IS NOT NULL AND term_id IS NULL)
                OR (kind IN ('category', 'tag') AND term_id IS NOT NULL AND article_id IS NULL))");
        }

        Schema::create('article_import_items', function (Blueprint $table): void {
            $table->engine = 'InnoDB';
            $table->id();
            $table->foreignUuid('run_id')->constrained('article_import_runs')->restrictOnDelete();
            $table->string('kind', 16);
            $table->unsignedBigInteger('source_id');
            $table->char('item_hash', 64);
            $table->char('source_hash', 64);
            $table->char('transform_hash', 64);
            $table->string('outcome', 16);
            $table->string('reason_code', 64);
            $table->foreignId('binding_id')->nullable()->constrained('article_import_bindings')->restrictOnDelete();
            $table->unsignedInteger('target_version')->nullable();
            $table->char('target_content_hash', 64)->nullable();
            $table->foreignId('audit_event_id')->nullable()->constrained('audit_events')->restrictOnDelete();
            $table->timestamp('recorded_at');
            $table->unique(['run_id', 'kind', 'source_id'], 'article_import_item_unique');
        });
    }

    public function down(): void
    {
        $tables = ['article_import_items', 'article_import_bindings', 'article_import_runs'];
        foreach ($tables as $table) {
            if (! Schema::hasTable($table) || DB::table($table)->exists()) {
                throw new RuntimeException('Retain populated or partial import tables during application rollback.');
            }
        }
        foreach ($tables as $table) {
            Schema::drop($table);
        }
    }
};
