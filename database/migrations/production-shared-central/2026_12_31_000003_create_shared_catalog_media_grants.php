<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('shared_catalog_media_grants',function(Blueprint $table):void {
            $table->ulid('tenant_id')->primary();
            $table->char('token_sha256',64)->unique();
            $table->timestamp('revoked_at')->nullable();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        if(DB::table('shared_catalog_media_grants')->exists()) throw new RuntimeException('Retain shared-media grant history.');
        Schema::drop('shared_catalog_media_grants');
    }
};