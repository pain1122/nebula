<?php

namespace Tests\Feature\Database;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;
use RuntimeException;
use Tests\Support\IsolatedArticleApplication;
use Tests\TestCase;

class RecommendationSchemaTest extends TestCase
{
    use IsolatedArticleApplication;
    use RefreshDatabase;

    private function migration(): object
    {
        return require database_path('migrations/2026_11_05_000001_create_recommendation_rule_tables.php');
    }

    public function test_only_the_rule_table_is_created_and_both_flags_default_to_off(): void
    {
        $tables = array_filter(Schema::getTableListing(schemaQualified: false), fn ($table) => str_starts_with($table, 'recommendation_'));
        $this->assertSame(['recommendation_rules'], array_values($tables));
        $this->assertFalse(config('recommendations.enabled'));
        $this->assertFalse(config('recommendations.authoring_enabled'));
        $this->assertDatabaseCount('recommendation_rules', 0);
        $this->assertTrue(Schema::hasTable('patient_health_snapshots'));
        $this->assertTrue(Schema::hasTable('articles'));
    }

    public function test_empty_rule_schema_can_roll_back_without_removing_health_or_content(): void
    {
        $this->migration()->down();
        $this->assertFalse(Schema::hasTable('recommendation_rules'));
        $this->assertTrue(Schema::hasTable('patient_health_snapshots'));
        $this->assertTrue(Schema::hasTable('articles'));
        $this->migration()->up();
    }

    public function test_saved_rules_block_rollback(): void
    {
        $user = User::factory()->rootAdmin()->create();
        DB::table('recommendation_rules')->insert(['public_id' => strtolower((string) Str::ulid()), 'slug' => 'synthetic-rule',
            'author_user_id' => $user->id, 'content' => '{}', 'content_hash' => hash('sha256', '{}')]);
        try {
            $this->migration()->down();
            $this->fail('Populated rollback accepted.');
        } catch (RuntimeException $error) {
            $this->assertStringContainsString('Retain the recommendation table', $error->getMessage());
        }
        $this->assertDatabaseCount('recommendation_rules', 1);
    }
}
