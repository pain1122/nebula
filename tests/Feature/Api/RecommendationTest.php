<?php

namespace Tests\Feature\Api;

use App\Models\PatientIntakeSubmission;
use App\Models\Questionnaire;
use App\Models\User;
use App\Services\AuditLogger;
use App\Services\Content\SapibaEducationCatalog;
use App\Services\Health\HealthCatalog;
use App\Services\Health\PatientHealthService;
use App\Services\Intake\IntakeDefinition;
use Carbon\Carbon;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use RuntimeException;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;
use Tests\Support\ArticleReadFixtures;
use Tests\Support\ErfanIntakeSeeder;
use Tests\Support\IsolatedArticleApplication;
use Tests\TestCase;

/** Software mechanics using synthetic articles and patient answers. */
class RecommendationTest extends TestCase
{
    use ArticleReadFixtures;
    use IsolatedArticleApplication;
    use RefreshDatabase;

    private User $root;

    private User $admin;

    private const RULES = '/api/admin/recommendation-rules';

    private object $article;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withHeader('Origin', 'http://localhost:3000');
        $this->travelTo(Carbon::parse('2026-11-05T12:00:00+03:30'));
        config(['recommendations.enabled' => true, 'recommendations.authoring_enabled' => true, 'article_content.enabled' => true, 'patient_health.enabled' => true]);
        $this->root = User::factory()->rootAdmin()->create();
        $this->admin = User::factory()->admin()->create();
        $this->article = $this->publishFixture($this->articleFixture($this->admin), $this->admin);
    }

    private function content(): array
    {
        return ['definition' => ['schema_version' => 1, 'health_catalog_version' => HealthCatalog::VERSION,
            'include' => ['field' => 'smoking', 'operator' => 'eq', 'value' => 'yes', 'max_age_days' => 30], 'exclude' => null],
            'translations' => ['en' => ['title' => 'Synthetic matching', 'explanation' => 'Synthetic private explanation.'],
                'fa' => ['title' => 'تطبیق ساختگی', 'explanation' => 'توضیح خصوصی ساختگی.']],
            'population' => ['en' => 'Invented software fixtures only.', 'fa' => 'فقط داده‌های ساختگی آزمون.'],
            'limitations' => ['en' => 'No medical criteria or approval.', 'fa' => 'بدون معیار یا تأیید پزشکی واقعی.'],
            'sources' => [['label' => 'Synthetic reference', 'url' => 'https://example.com/synthetic-test']],
            'targets' => [$this->article->public_id], 'priority' => 10];
    }

    private function body(bool $enabled = false, ?array $content = null, ?int $revision = null): array
    {
        $body = ['slug' => 'synthetic-rule', 'content' => $content ?? $this->content(), 'enabled' => $enabled,
            'action_key' => (string) Str::uuid()];
        if ($revision !== null) {
            $body['expected_revision'] = $revision;
        }

        return $body;
    }

    private function createRule(bool $enabled = false, ?array $content = null): string
    {
        return $this->actingAs($this->root)->postJson(self::RULES, $this->body($enabled, $content))->assertOk()->json('data.id');
    }

    private function patient(bool $answer = true): User
    {
        $patient = User::factory()->patient()->create();
        if ($answer) {
            $health = app(PatientHealthService::class);
            $revision = $health->read($patient)['revision'];
            $request = Request::create('/synthetic', 'PUT');
            $request->setUserResolver(fn () => $patient);
            $health->save($request, $patient, ['expected_revision' => $revision, 'catalog_version' => HealthCatalog::VERSION,
                'confirmed' => true, 'changes' => ['smoking' => 'yes'], 'measurements' => []]);
        }

        return $patient;
    }

    public function test_feature_disabled_never_queries_private_health_and_keeps_general_reading(): void
    {
        $patient = $this->patient(false);
        config(['recommendations.enabled' => false]);
        $this->mock(PatientHealthService::class)->shouldNotReceive('read');
        $this->actingAs($patient)->getJson('/api/my/recommendations')->assertOk()->assertJsonPath('data.state', 'unavailable')
            ->assertHeader('Cache-Control', 'no-store, private');
        $this->getJson('/api/my/articles')->assertOk();
    }

    public function test_answer_confirmation_expires_exactly_sixty_days_after_each_confirmation(): void
    {
        $content = $this->content();
        $content['definition']['include']['max_age_days'] = null;
        $content['definition']['include']['confirm_answers'] = true;
        $this->createRule(enabled: true, content: $content);
        $this->actingAs($this->patient())->withSession(['auth.password_confirmed_at' => 0]);
        $path = '/api/my/health-profile/recommendation-confirmation';
        $initial = $this->getJson('/api/my/health-profile')->assertOk()->json('data');
        $body = ['expected_revision' => $initial['revision'], 'catalog_version' => HealthCatalog::VERSION,
            'confirmed' => true];

        $this->getJson('/api/my/recommendations')->assertOk()
            ->assertJsonPath('data.answer_confirmation_required', true)->assertJsonCount(0, 'data.items');
        $first = $this->putJson($path, $body)->assertOk()->assertHeader('Cache-Control', 'no-store, private')
            ->assertJsonPath('data.recommendation_answers_confirmed', true)->json('data');
        $this->assertSame($initial['provenance'], $first['provenance']);
        $this->putJson($path, $body)->assertConflict();
        $body['expected_revision'] = $first['revision'];
        $this->getJson('/api/my/recommendations')->assertOk()->assertJsonPath('data.state', 'matched')->assertJsonMissingPath('data.answer_confirmation_required');

        $this->travel(30)->days();
        $this->putJson($path, $body)->assertOk()->assertJsonPath('data.version', $first['version']);
        $this->travel(30 * 86400 - 1)->seconds();
        $this->getJson('/api/my/recommendations')->assertOk()->assertJsonPath('data.state', 'matched');
        $this->travel(1)->seconds();
        $this->getJson('/api/my/recommendations')->assertOk()
            ->assertJsonPath('data.answer_confirmation_required', true)->assertJsonCount(0, 'data.items');
        $next = $this->putJson($path, $body)->assertOk()
            ->assertJsonPath('data.recommendation_answers_confirmed', true)->json('data');
        $this->assertSame($initial['provenance'], $next['provenance']);
        $this->assertDatabaseCount('patient_health_snapshots', 3);
        $this->getJson('/api/my/recommendations')->assertOk()->assertJsonPath('data.state', 'matched');

        $this->travel(60 * 86400 - 1)->seconds();
        $this->getJson('/api/my/recommendations')->assertOk()->assertJsonPath('data.state', 'matched');
        $this->travel(1)->seconds();
        $this->getJson('/api/my/recommendations')->assertOk()->assertJsonPath('data.answer_confirmation_required', true);
    }

    public function test_passwordless_confirmation_is_owner_only_and_cannot_edit_health_data(): void
    {
        $path = '/api/my/health-profile/recommendation-confirmation';
        $this->putJson($path)->assertUnauthorized();
        $this->actingAs($this->root)->putJson($path)->assertForbidden();
        $this->actingAs($this->admin)->putJson($path)->assertForbidden();
        $this->actingAs(User::factory()->doctor()->create())->putJson($path)->assertForbidden();

        $other = app(PatientHealthService::class)->read($this->patient());
        $this->actingAs($this->patient())->withSession(['auth.password_confirmed_at' => 0]);
        $initial = $this->getJson('/api/my/health-profile')->assertOk()->json('data');
        $body = ['expected_revision' => $initial['revision'], 'catalog_version' => HealthCatalog::VERSION, 'confirmed' => true];
        $this->putJson($path, [...$body, 'changes' => ['smoking' => 'no']])->assertUnprocessable();
        $this->putJson($path, [...$body, 'measurements' => []])->assertUnprocessable();
        $this->putJson($path, [...$body, 'patient_id' => $other['owner_id']])->assertUnprocessable();
        $this->putJson($path, [...$body, 'expected_revision' => $other['revision']])->assertConflict();
        $this->assertDatabaseCount('patient_health_snapshots', 2);
        $this->getJson('/api/my/health-profile')->assertOk()->assertJsonPath('data.facts.smoking', 'yes');
    }

    public function test_rule_management_is_root_only(): void
    {
        $this->getJson(self::RULES)->assertUnauthorized();
        foreach ([$this->admin, User::factory()->doctor()->create(), $this->patient(false)] as $actor) {
            $this->actingAs($actor)->getJson(self::RULES)->assertForbidden()->assertHeader('Cache-Control', 'no-store, private');
            $this->postJson(self::RULES, $this->body())->assertForbidden();
        }
        $id = $this->createRule();
        $this->actingAs($this->admin)->putJson(self::RULES.'/'.$id, $this->body(revision: 1))->assertForbidden();
        $this->assertDatabaseCount('recommendation_rules', 1);
    }

    public function test_sapiba_import_refuses_a_regular_admin_before_writing(): void
    {
        require_once base_path('scripts/content/wordpress/apply-sapiba-recommendations.php');
        try {
            sapibaRecommendationImport([], $this->admin);
            $this->fail('The import accepted a regular admin.');
        } catch (HttpExceptionInterface $error) {
            $this->assertSame(403, $error->getStatusCode());
        }
        $this->assertDatabaseCount('recommendation_rules', 0);
        $this->assertDatabaseCount('audit_events', 0);
    }

    public function test_root_edits_the_same_rule_and_rejects_outdated_edits(): void
    {
        $id = $this->createRule();
        $path = self::RULES.'/'.$id;
        $this->getJson($path)->assertOk()->assertJsonPath('data.enabled', false)->assertJsonPath('data.revision', 1)
            ->assertJsonPath('data.content.targets.0.id', $this->article->public_id);
        $content = $this->content();
        $content['priority'] = 7;
        $body = $this->body(enabled: true, content: $content, revision: 1);
        $this->putJson($path, $body)->assertOk();
        $this->putJson($path, $body)->assertOk()->assertJsonPath('data.id', $id);
        $this->putJson($path, [...$body, 'enabled' => false])->assertConflict();
        $this->putJson($path, $this->body(revision: 1))->assertConflict();
        $this->getJson($path)->assertOk()->assertJsonPath('data.enabled', true)->assertJsonPath('data.revision', 2)
            ->assertJsonPath('data.content.priority', 7);
        $this->getJson(self::RULES.'?state=enabled&q=synthetic')->assertOk()->assertJsonCount(1, 'data.items');
        $this->getJson(self::RULES.'?state=disabled')->assertOk()->assertJsonCount(0, 'data.items');
        $this->assertDatabaseCount('recommendation_rules', 1);
        $this->assertSame(2, DB::table('audit_events')->where('action', 'recommendation.rule_saved')->count());
    }

    public function test_repeated_create_only_saves_one_rule(): void
    {
        $body = $this->body();
        $this->actingAs($this->root);
        $id = $this->postJson(self::RULES, $body)->assertOk()->json('data.id');
        $this->postJson(self::RULES, $body)->assertOk()->assertJsonPath('data.id', $id);
        $this->postJson(self::RULES, [...$body, 'slug' => 'other-rule'])->assertConflict();
        $this->postJson(self::RULES, $this->body())->assertConflict();
        $this->assertDatabaseCount('recommendation_rules', 1);
    }

    public function test_late_audit_failure_rolls_back_the_rule(): void
    {
        $this->mock(AuditLogger::class)->shouldReceive('log')->once()->andThrow(new RuntimeException('Synthetic audit failure.'));
        $this->actingAs($this->root)->postJson(self::RULES, $this->body())->assertServiceUnavailable();
        $this->assertDatabaseCount('recommendation_rules', 0);
    }

    public function test_root_can_enable_suggestions_and_patient_output_contains_only_public_fields(): void
    {
        $id = $this->createRule();
        $patient = $this->patient();
        $this->actingAs($patient)->getJson('/api/my/recommendations')->assertOk()->assertJsonPath('data.state', 'unavailable');
        $this->actingAs($this->root)->putJson(self::RULES.'/'.$id, $this->body(enabled: true, revision: 1))->assertOk();
        $this->actingAs($patient)->getJson('/api/my/recommendations?language=fa')->assertOk()->assertJsonPath('data.state', 'matched')
            ->assertJsonCount(1, 'data.items')->assertJsonPath('data.items.0.explanation_language', 'fa')
            ->assertJsonPath('data.items.0.article.id', $this->article->public_id)->assertJsonPath('data.items.0.rule_id', $id)
            ->assertDontSee('smoking')->assertDontSee('Synthetic reference')->assertJsonMissingPath('data.items.0.article.body_html');
        $this->getJson('/api/my/recommendations?patient_id='.$this->admin->public_id)->assertUnprocessable();
        $this->actingAs($this->patient(false))->getJson('/api/my/recommendations')->assertOk()->assertJsonPath('data.state', 'insufficient_information');
        $this->actingAs($this->admin)->getJson('/api/my/recommendations')->assertForbidden();
        $this->assertDatabaseCount('jobs', 0);
    }

    public function test_audience_matching_filters_before_the_six_card_limit(): void
    {
        $content = app(\App\Services\Content\ArticleContent::class);
        $make = function (string $slug, string $language) use ($content): string {
            $article = $this->articleFixture($this->admin, $slug);
            $prepared = $content->prepare(['audience_language' => $language, 'translations' => [
                'en' => ['title' => 'English '.$slug, 'body_html' => '<p>English</p>'],
                'fa' => ['title' => 'Farsi '.$slug, 'body_html' => '<p>Farsi</p>'],
                'ar' => ['title' => 'Arabic '.$slug, 'body_html' => '<p>Arabic</p>'],
            ]]);
            // Direct synthetic fixture only; ordinary authoring stays separately gated.
            DB::table('article_versions')->where('article_id', $article->id)->update([
                'schema_version' => 4, 'audience_language' => $language, 'translations' => json_encode($prepared['translations'], JSON_THROW_ON_ERROR),
                'health_references' => '[]', 'content_hash' => $content->hash($prepared),
            ]);

            return $this->publishFixture($article, $this->admin)->public_id;
        };
        $english = array_map(fn ($i) => $make('english-'.$i, 'en'), range(1, 6));
        $arabic = $make('arabic-article', 'ar');
        $this->createRule(true, ['targets' => $english, 'priority' => 20] + $this->content());
        $this->postJson(self::RULES, ['slug' => 'arabic-target'] + $this->body(true, ['targets' => [$arabic], 'priority' => 10] + $this->content()))->assertOk();
        app(\App\Services\Content\ArticleAudienceIndex::class)->backfill();
        config(['article_content.audience_enabled' => true]);
        $this->actingAs($this->patient())->getJson('/api/my/recommendations?language=ar')->assertOk()
            ->assertJsonCount(1, 'data.items')->assertJsonPath('data.items.0.article.id', $arabic)
            ->assertJsonPath('data.items.0.article.content_language', 'ar');
        $this->getJson('/api/my/recommendations?language=ar&label_language=fa')->assertOk()
            ->assertJsonPath('data.items.0.article.id', $arabic)->assertJsonPath('data.items.0.explanation_language', 'fa');
        $this->getJson('/api/my/recommendations?language=ar&label_language=en')->assertOk()
            ->assertJsonPath('data.items.0.article.id', $arabic)->assertJsonPath('data.items.0.explanation_language', 'en');
        $this->getJson('/api/my/recommendations?language=en')->assertOk()->assertJsonCount(6, 'data.items')->assertDontSee($arabic);
        $this->getJson('/api/my/recommendations?language=fa')->assertOk()->assertJsonCount(0, 'data.items');
    }

    public function test_assessment_supplies_age_and_measurement_filters_to_article_matching(): void
    {
        $this->travelTo(Carbon::parse('2026-11-06T00:10:00+03:30'));
        $category = $this->termFixture($this->admin, 'category', 'assessment-measurements');
        $this->article = $this->publishFixture($this->articleFixture($this->admin, 'assessment-measurement-reading', [$category]), $this->admin);
        $content = $this->content();
        $content['definition']['include'] = ['all' => [
            ['field' => 'age_years', 'operator' => 'eq', 'value' => 36, 'max_age_days' => null],
            ['field' => 'weight_kg', 'operator' => 'gte', 'value' => '70.00', 'unit' => 'kg', 'max_age_days' => 30],
            ['field' => 'height_cm', 'operator' => 'lte', 'value' => '175.00', 'unit' => 'cm', 'max_age_days' => 30],
            ['field' => 'bmi', 'operator' => 'between', 'value' => ['22.85', '22.86'], 'unit' => 'kg/m2',
                'max_age_days' => 30, 'max_measurement_gap_days' => 1],
        ]];
        $rule = $this->createRule(true, $content);
        $this->seed(ErfanIntakeSeeder::class);
        $this->signInForIntake(ErfanIntakeSeeder::PATIENT_EMAIL);

        $intakes = '/api/my/health-intakes';
        $path = $intakes.'/'.$this->getJson($intakes)->assertOk()->json('data.items.0.public_id');
        $template = $this->getJson($path)->assertOk()->json('data');
        $complete = $this->intakeAnswers($template['prefill'], $template['version']);
        $complete['answers']['height_cm'] = '00175';
        $partial = $complete;
        $partial['request_id'] = (string) Str::uuid();
        unset($partial['answers']['height_cm']);
        $matching = '/api/my/recommendations?include_categories=1';

        $this->postJson($path, $partial)->assertOk();
        $this->getJson($matching)->assertOk()
            ->assertJsonPath('data.state', 'insufficient_information')
            ->assertJsonPath('data.categories', []);

        $submission = $this->postJson($path, $complete)->assertOk()->json('data.public_id');
        $this->assertIntakeRecommendation($intakes, $submission, $rule);
        $this->getJson($matching)->assertOk()
            ->assertJsonPath('data.items.0.rule_id', $rule)
            ->assertJsonPath('data.categories.0.id', $category->public_id);
        $this->travel(31)->days();
        $this->getJson($matching)->assertOk()->assertJsonPath('data.state', 'insufficient_information');
    }

    public function test_signed_in_patient_completes_the_seeded_intake_and_reads_results_and_advice(): void
    {
        $this->travelTo(Carbon::parse('2026-11-06T00:10:00+03:30'));
        $category = $this->termFixture($this->admin, 'category', 'matched-assessment-category');
        $this->article = $this->publishFixture($this->articleFixture($this->admin, 'assessment-reading', [$category]), $this->admin);
        $content = $this->content();
        $content['definition']['include']['max_age_days'] = null;
        $content['definition']['include']['confirm_answers'] = true;
        $rule = $this->createRule(true, $content);
        $this->seed(ErfanIntakeSeeder::class);
        $patient = User::where('email', ErfanIntakeSeeder::PATIENT_EMAIL)->firstOrFail();
        $this->signInForIntake($patient->email);

        $path = '/api/my/health-intakes';
        $latestAdvice = $path.'/latest/advice';
        $reading = $latestAdvice.'?include_articles=1&include_categories=1&language=fa&source_thumbnails=1';
        $recommendations = '/api/my/recommendations?include_categories=1&language=fa&source_thumbnails=1';
        $this->getJson($latestAdvice)->assertOk()->assertJsonPath('data.assessment', null);
        $formId = $this->getJson($path)->assertOk()->assertJsonCount(1, 'data.items')->json('data.items.0.public_id');
        $definition = $this->getJson($path.'/'.$formId)->assertOk()
            ->assertJsonPath('data.latest', null)->json('data');
        $intake = $this->intakeAnswers($definition['prefill'], $definition['version']);
        $intake['answers'] = [...$intake['answers'], 'height_cm' => '00175',
            'q05' => ['coronary_disease', 'heart_failure'], 'q12' => 'almost_none', 'q16' => ['swallowing'],
            'q17' => ['warnings', 'home_care'], 'q18' => ['instructions', 'effects'], 'q19' => ['mobility', 'follow_up']];
        $submission = $this->postJson($path.'/'.$formId, $intake)->assertOk()->json('data.public_id');

        $result = $this->assertIntakeRecommendation($path, $submission, $rule)
            ->assertHeader('Cache-Control', 'no-store, private')
            ->assertJsonCount(1, 'data.needs')
            ->assertJsonPath('data.health_promotion.source', 'patient')
            ->assertJsonPath('data.health_promotion.age_years', 36)
            ->assertJsonPath('data.health_promotion.height_cm', 175)
            ->assertJsonPath('data.health_promotion.weight_kg', 70)
            ->assertJsonPath('data.health_promotion.bmi', 22.86)
            ->assertJsonCount(13, 'data.health_promotion.guidance')
            ->assertJsonPath('data.health_promotion.guidance.0.choice_key', 'swallowing')
            ->assertJsonMissingPath('data.health_promotion.score')
            ->assertDontSee($patient->name)
            ->assertDontSee($patient->phone)
            ->assertDontSee('1990-11-06');
        $factors = array_column($result->json('data.health_promotion.reported_factors'), 'answers', 'key');
        $this->assertSame('Current daily use', $factors['q07'][0]['en']);
        $this->assertArrayNotHasKey('q22', $factors);
        $this->assertArrayNotHasKey('q23', $factors);
        $guidance = collect($result->json('data.health_promotion.guidance'))->groupBy('question_key');
        $this->assertSame(['coronary_disease', 'heart_failure'], $guidance['q05']->pluck('choice_key')->all());
        $this->assertSame(['warnings', 'home_care'], $guidance['q17']->pluck('choice_key')->all());
        $this->assertSame(['instructions', 'effects'], $guidance['q18']->pluck('choice_key')->all());
        $this->assertSame(['mobility', 'follow_up'], $guidance['q19']->pluck('choice_key')->all());
        $this->assertSame('almost_none', $guidance['q12'][0]['choice_key']);
        $this->assertNotSame($guidance['q05'][0]['message']['fa'], $guidance['q05'][1]['message']['fa']);
        $this->getJson($latestAdvice)->assertOk()->assertHeader('Cache-Control', 'no-store, private')
            ->assertJsonPath('data.assessment', ['guidance' => $result->json('data.health_promotion.guidance')]);
        $latest = $this->getJson($reading)->assertOk()
            ->assertJsonPath('data.assessment.suggestions.items.0.article.categories.0.id', $category->public_id)
            ->assertJsonPath('data.assessment.suggestions.categories.0.id', $category->public_id)
            ->assertJsonPath('data.assessment.suggestions.items.0.rule_id', $rule);
        $this->getJson($recommendations)->assertOk()->assertJsonPath('data', $latest->json('data.assessment.suggestions'));
        $this->getJson($latestAdvice.'?patient_id='.$patient->public_id)->assertUnprocessable();
        $this->getJson('/api/my/articles/'.$this->article->public_id)->assertOk();
        $this->assertDatabaseHas('patient_intake_submissions', ['public_id' => $submission, 'patient_id' => $patient->id]);
        $this->assertDatabaseCount('patient_health_snapshots', 0);

        $health = app(PatientHealthService::class);
        $healthRequest = Request::create('/synthetic', 'PUT');
        $healthRequest->setUserResolver(fn () => $patient);
        $healthProfile = $health->save($healthRequest, $patient, ['expected_revision' => $health->read($patient)['revision'],
            'catalog_version' => HealthCatalog::VERSION, 'confirmed' => true,
            'changes' => ['smoking' => 'yes'], 'measurements' => []]);
        $this->putJson('/api/my/health-profile/recommendation-confirmation', [
            'expected_revision' => $healthProfile['revision'], 'catalog_version' => HealthCatalog::VERSION, 'confirmed' => true,
        ])->assertOk()->assertJsonPath('data.recommendation_answers_confirmed', true);

        $intake['request_id'] = (string) Str::uuid();
        $intake['answers'] = [...$intake['answers'], 'q07' => 'never', 'q01' => 'unknown', 'q21' => ['declined'],
            'sex' => 'female', 'q22' => 'unknown', 'q23' => 'yes', 'birth_date' => '2026-11-07', 'height_cm' => '0',
            'q05' => ['none'], 'q12' => 'not_applicable', 'q16' => ['none'], 'q17' => ['none'],
            'q18' => ['no_regular_medicine'], 'q19' => ['none'], 'q20_screening' => 'unknown'];
        unset($intake['answers']['tobacco_products'], $intake['answers']['weight_kg']);
        $secondSubmission = $this->postJson($path.'/'.$formId, $intake)->assertOk()->json('data.public_id');
        $secondResult = $this->getJson($path.'/submissions/'.$secondSubmission.'/advice?language=en')->assertOk()
            ->assertJsonCount(0, 'data.suggestions.items')
            ->assertJsonCount(0, 'data.needs')
            ->assertJsonPath('data.health_promotion.guidance', [])
            ->assertJsonPath('data.health_promotion.age_years', null)
            ->assertJsonPath('data.health_promotion.bmi', null)
            ->assertJsonPath('data.health_promotion.height_cm', null)
            ->assertJsonPath('data.health_promotion.weight_kg', null);
        $unknown = array_column($secondResult->json('data.health_promotion.reported_factors'), 'answers', 'key');
        $this->assertSame("I don't know", $unknown['q01'][0]['en']);
        $this->assertArrayHasKey('q22', $unknown);
        $this->assertNotNull($secondResult->json('data.health_promotion.education_response.en'));
        $this->getJson($reading)->assertOk()->assertJsonPath('data.assessment.guidance', [])
            ->assertJsonPath('data.assessment.suggestions.items', [])
            ->assertJsonPath('data.assessment.suggestions.categories', []);
        $this->getJson($recommendations)->assertOk()->assertJsonPath('data.state', 'no_matches')
            ->assertJsonPath('data.items', [])->assertJsonPath('data.categories', []);
        $this->assertIntakeRecommendation($path, $submission, $rule);

        $this->travel(1)->years();
        $this->getJson($path.'/submissions/'.$submission.'/advice')->assertOk()
            ->assertJsonPath('data.health_promotion.age_years', 36);
        $this->getJson($recommendations)->assertOk()->assertJsonPath('data.items', [])
            ->assertJsonMissingPath('data.answer_confirmation_required');
    }

    public function test_patient_can_browse_without_the_published_assessment_and_unlock_suggestions_after_it(): void
    {
        $this->createRule(true);
        $patient = $this->patient();
        $form = Questionnaire::create(IntakeDefinition::erfanTemplate() + ['status' => 'published', 'published_at' => now()]);
        $path = '/api/my/health-intakes/'.$form->public_id;
        $this->actingAs($patient)->getJson('/api/my/articles')->assertOk();
        $this->getJson('/api/my/recommendations')->assertOk()
            ->assertJsonPath('data.state', 'unavailable')->assertJsonCount(0, 'data.items');
        $prefill = $this->getJson($path)->assertOk()->json('data.prefill');
        $this->postJson($path, $this->intakeAnswers($prefill, 1))->assertOk();
        $this->getJson('/api/my/recommendations')->assertOk()
            ->assertJsonPath('data.state', 'matched')->assertJsonCount(1, 'data.items');
    }

    public function test_add_patient_defaults_to_the_published_erfan_form(): void
    {
        $template = IntakeDefinition::erfanTemplate();
        Questionnaire::create([...$template, 'slug' => 'other-intake', 'status' => 'published', 'published_at' => now()]);
        $erfan = Questionnaire::create($template + ['status' => 'draft']);
        $path = '/api/admin/clinical-accounts/health-intakes/default';

        $this->getJson($path)->assertUnauthorized();
        $this->actingAs($this->patient(false))->getJson($path)->assertForbidden();
        $this->actingAs($this->admin)->getJson($path)->assertOk()->assertJsonPath('data.assessment', null);

        $erfan->update(['status' => 'published', 'published_at' => now(), 'version' => 2]);
        $this->getJson($path)->assertOk()->assertHeader('Cache-Control', 'no-store, private')
            ->assertJsonPath('data.assessment.public_id', $erfan->public_id)
            ->assertJsonPath('data.assessment.version', 2)
            ->assertJsonMissingPath('data.assessment.prefill');
    }

    public function test_assessment_choices_contribute_to_their_rule_and_use_the_saved_question_scores(): void
    {
        $content = $this->content();
        $content['definition']['include'] = ['field' => 'assessment_score', 'operator' => 'gte', 'value' => 5, 'max_age_days' => null];
        $rule = $this->createRule(true, $content);
        $other = $content;
        $other['definition']['include']['value'] = 1;
        $this->postJson(self::RULES, ['slug' => 'other-score'] + $this->body(true, $other))->assertOk();
        $options = self::RULES.'?options=1';
        $this->getJson($options)->assertOk()->assertJsonCount(2, 'data.items')
            ->assertJsonPath('data.items.1.id', $rule)->assertJsonPath('data.items.1.labels.en', 'Synthetic matching');

        $label = ['en' => 'Synthetic', 'fa' => 'Synthetic'];
        $choice = fn (string $key): array => ['key' => $key, 'label' => $label];
        $scoring = [
            'first' => ['rule_id' => $rule, 'scores' => ['count' => 2, 'skip' => 0]],
            'second' => ['rule_id' => $rule, 'scores' => ['one' => 1, 'two' => 2]],
        ];
        $form = ['title' => 'Synthetic scored assessment', 'slug' => 'synthetic-assessment', 'status' => 'published',
            'intake_definition' => ['version' => 1, 'recommendation_scoring' => $scoring, 'sections' => [
                ['key' => 'questions', 'label' => $label, 'questions' => [
                    ['key' => 'first', 'label' => $label, 'type' => 'single', 'required' => true,
                        'choices' => [$choice('count'), $choice('skip')]],
                    ['key' => 'second', 'label' => $label, 'type' => 'multiple', 'required' => false,
                        'choices' => [$choice('one'), $choice('two')], 'when' => ['question' => 'first', 'choices' => ['count']]],
                ]],
            ]]];
        $adminPath = '/api/admin/questionnaires';
        $this->actingAs($this->admin)->withSession(['auth.password_confirmed_at' => time()]);
        $this->getJson($options)->assertForbidden();
        $this->postJson($adminPath, $form)->assertForbidden();
        $this->actingAs($this->root);
        $invalid = $form;
        $invalid['intake_definition']['recommendation_scoring']['second']['scores']['absent'] = 1;
        $this->postJson($adminPath, $invalid)->assertUnprocessable();
        $invalid = $form;
        $invalid['intake_definition']['recommendation_scoring']['second']['rule_id'] = strtolower((string) Str::ulid());
        $this->postJson($adminPath, $invalid)->assertUnprocessable();
        $saved = $this->postJson($adminPath, $form)->assertCreated()
            ->assertJsonPath('data.intake_definition.recommendation_scoring', $scoring)->json('data');
        $this->actingAs($this->admin)->putJson($adminPath.'/'.$saved['id'], $invalid + ['expected_version' => 1])
            ->assertForbidden();

        $patient = $this->patient(false);
        $this->actingAs($patient);
        $intakes = '/api/my/health-intakes';
        $path = $intakes.'/'.$saved['public_id'];
        $suggestions = '/api/my/recommendations';
        $this->getJson($path)->assertOk()->assertJsonMissingPath('data.definition.recommendation_scoring');
        $submit = fn (array $answers) => $this->postJson($path, [
            'request_id' => (string) Str::uuid(), 'version' => 1, 'consent' => true, 'answers' => $answers,
        ]);
        $submit(['first' => 'skip', 'second' => ['two']])->assertUnprocessable();
        $submit(['first' => 'count', 'second' => ['one']])->assertOk();
        $this->getJson($suggestions)->assertOk()->assertJsonCount(0, 'data.items');
        $receipt = $submit(['first' => 'count', 'second' => ['one', 'two']])->assertOk()->json('data.public_id');
        $this->getJson($suggestions)->assertOk()->assertJsonCount(1, 'data.items')->assertJsonPath('data.items.0.rule_id', $rule)
            ->assertJsonMissingPath('data.assessment_scores');
        $this->getJson($intakes.'/latest/advice?include_articles=1')->assertOk()
            ->assertJsonPath('data.assessment.suggestions.items.0.rule_id', $rule);

        $form['intake_definition']['recommendation_scoring']['second']['scores']['two'] = 0;
        $this->actingAs($this->root)->putJson($adminPath.'/'.$saved['id'], $form + ['expected_version' => 1])
            ->assertOk()->assertJsonPath('data.version', 2);
        $this->actingAs($patient)->getJson($intakes.'/submissions/'.$receipt.'/advice')->assertOk()
            ->assertJsonPath('data.suggestions.items.0.rule_id', $rule);
        $this->getJson($suggestions)->assertOk()->assertJsonPath('data.items.0.rule_id', $rule);
        $this->travel(60)->days();
        $this->getJson($suggestions)->assertOk()->assertJsonCount(0, 'data.items');
    }

    public function test_signed_in_operator_creates_patient_and_both_read_the_same_results_and_advice(): void
    {
        $rule = $this->createRule(true);
        $this->seed(ErfanIntakeSeeder::class);
        $this->signInForIntake(ErfanIntakeSeeder::OPERATOR_EMAIL);
        $operator = User::where('email', ErfanIntakeSeeder::OPERATOR_EMAIL)->firstOrFail();
        $unrelatedPatient = User::where('email', ErfanIntakeSeeder::PATIENT_EMAIL)->firstOrFail();
        $accounts = '/api/admin/clinical-accounts';
        $definition = $this->getJson($accounts.'/health-intakes/default')->assertOk()->json('data.assessment');
        $intake = $this->intakeAnswers([
            'full_name' => 'Synthetic Onboarding', 'phone' => '09000000147', 'birth_date' => '1990-01-01',
        ], $definition['version']);
        unset($intake['request_id']);
        $intake['answers']['readiness'] = 'assisted';
        $intake['answers']['q07'] = 'occasional';
        $intake['answers']['q12'] = 'less';
        $assessment = ['intake_id' => $definition['public_id'], ...$intake];

        $revision = $this->getJson($accounts.'/create-context')->assertOk()->json('data.revision');
        $body = [
            'role' => 'patient',
            'first_name' => 'Synthetic',
            'last_name' => 'Onboarding',
            'email' => 'intake-onboarding@example.test',
            'phone' => '09000000147',
            'birth_date' => '1990-01-01',
            'NID' => '3214567890',
            'confirmed' => true,
            'expected_revision' => $revision,
            'assessment' => $assessment,
        ];
        $this->postJson($accounts, [...$body, 'assessment' => [...$assessment, 'version' => $definition['version'] + 1]])->assertConflict();
        $this->assertDatabaseMissing('users', ['email' => $body['email']]);
        $this->assertDatabaseCount('patient_intake_submissions', 0);
        $this->assertDatabaseMissing('audit_events', ['action' => 'admin.user.created']);

        $response = $this->postJson($accounts, $body)->assertOk();
        $created = $response->json('data.user');
        $submission = $response->json('data.assessment.public_id');
        $path = $accounts.'/'.$created['public_id'].'/health-intakes';
        $this->getJson($accounts.'/'.$unrelatedPatient->public_id.'/health-intakes/submissions/'.$submission.'/advice')->assertForbidden();

        $result = $this->assertIntakeRecommendation($path, $submission, $rule)
            ->assertJsonPath('data.health_promotion.source', 'onboarding_operator')
            ->assertJsonPath('data.health_promotion.readiness.en', 'With an authorized companion')
            ->assertJsonPath('data.health_promotion.age_years', 36)
            ->assertJsonPath('data.health_promotion.bmi', 22.86)
            ->assertJsonCount(4, 'data.health_promotion.guidance')
            ->assertJsonPath('data.health_promotion.guidance.0.choice_key', 'occasional')
            ->assertJsonPath('data.health_promotion.guidance.2.choice_key', 'less');
        $record = PatientIntakeSubmission::where('public_id', $submission)->firstOrFail();
        $this->assertSame($created['id'], $record->patient_id);
        $this->assertSame($operator->id, $record->payload['recorded_by']);
        $this->assertSame('onboarding_operator', $record->payload['source']);
        $this->assertDatabaseHas('audit_events', ['action' => 'patient.intake.submitted', 'actor_user_id' => $operator->id]);

        $this->signInForIntake($this->admin->email, 'password');
        $this->getJson($path.'/submissions/'.$submission.'/advice')->assertForbidden();
        $this->getJson('/api/my/health-intakes/latest/advice')->assertForbidden();

        $this->signInForIntake($body['email'], $response->json('data.credentials.password'));
        $this->getJson('/api/my/health-intakes/panel-access')->assertOk()
            ->assertJsonPath('data.state', 'complete');
        $this->getJson($path.'/submissions/'.$submission.'/advice')->assertForbidden();
        $this->assertIntakeRecommendation('/api/my/health-intakes', $submission, $rule)
            ->assertJsonPath('data.health_promotion', $result->json('data.health_promotion'));
        $this->getJson('/api/my/health-intakes/latest/advice')->assertOk()
            ->assertJsonPath('data.assessment.guidance', $result->json('data.health_promotion.guidance'));
        $this->assertDatabaseCount('patient_health_snapshots', 0);
    }

    private function signInForIntake(string $email, #[\SensitiveParameter] string $password = ErfanIntakeSeeder::PASSWORD): void
    {
        $sessionCookie = config('session.cookie');
        unset($this->defaultCookies[$sessionCookie]);
        $this->app['session']->driver()->invalidate();
        $this->app['auth']->forgetGuards();
        $this->app['auth']->shouldUse('web');
        $response = $this->postJson('/login', compact('email', 'password'))->assertOk()->assertCookie($sessionCookie);
        $this->withCredentials()->withCookie($sessionCookie, $response->getCookie($sessionCookie)->getValue());
        $this->app['auth']->forgetGuards();
    }

    private function intakeAnswers(array $prefill, int $version): array
    {
        return [
            'request_id' => (string) Str::uuid(),
            'version' => $version,
            'consent' => true,
            'answers' => [
                ...$prefill,
                'phone' => $prefill['phone'] ?? '09000000146',
                'height_cm' => '175',
                'weight_kg' => '70',
                'sex' => 'male',
                'readiness' => 'ready',
                'follow_up_consent' => 'no',
                'q01' => 'no',
                'q02' => 'no',
                'q03' => 'no',
                'q04' => 'no',
                'q05' => ['none'],
                'q06' => ['none'],
                'q07' => 'daily',
                'q08' => 'no',
                'q09' => 'never',
                'q10' => 'never',
                'tobacco_products' => ['cigarette'],
                'q11' => ['none'],
                'q12' => 'at_least',
                'q13' => ['none'],
                'q14' => ['none'],
                'q15' => ['none'],
                'q16' => ['none'],
                'q17' => ['none'],
                'q18' => ['none'],
                'q19' => ['none'],
                'q20_screening' => 'informed',
                'q20_vaccination' => 'informed',
                'q21' => ['tobacco'],
                'q23' => 'declined',
            ],
        ];
    }

    private function assertIntakeRecommendation(string $path, string $submission, string $rule): TestResponse
    {
        return $this->getJson($path.'/submissions/'.$submission.'/advice?language=fa')->assertOk()
            ->assertJsonPath('data.suggestions.state', 'matched')
            ->assertJsonCount(1, 'data.suggestions.items')
            ->assertJsonPath('data.suggestions.items.0.article.id', $this->article->public_id)
            ->assertJsonPath('data.suggestions.items.0.rule_id', $rule)
            ->assertJsonPath('data.suggestions.items.0.explanation_language', 'fa');
    }

    public function test_category_suggestions_apply_catalog_and_category_before_the_limit(): void
    {
        $category = $this->termFixture($this->admin, 'category', 'matched-category');
        $other = $this->termFixture($this->admin, 'category', 'other-category');
        $eduOnly = $this->termFixture($this->admin, 'category', 'education-only-category');
        $marker = $this->termFixture($this->admin, 'tag', SapibaEducationCatalog::ARTICLE_TAG);
        $make = fn ($slug, $terms) => $this->publishFixture($this->articleFixture($this->admin, $slug, $terms), $this->admin)->public_id;
        $current = $make('current', [$category]);
        $suggested = $make('suggested', [$category]);
        $eduCurrent = $make('edu-current', [$category, $marker]);
        $eduSuggested = $make('edu-suggested', [$category, $eduOnly, $marker]);
        $higherPriority = array_map(fn ($i) => $make('other-'.$i, [$other]), range(1, 6));
        $this->createRule(true, ['targets' => $higherPriority, 'priority' => 20] + $this->content());
        $this->postJson(self::RULES, ['slug' => 'same-category'] + $this->body(true, [
            'targets' => [$current, $suggested, $eduCurrent, $eduSuggested],
        ] + $this->content()))->assertOk();
        $this->actingAs($this->patient(false));

        $path = '/api/my/recommendations';
        $categoryQuery = '?category_id='.$category->public_id.'&article_id=';
        $form = Questionnaire::create(IntakeDefinition::erfanTemplate() + ['status' => 'published', 'published_at' => now()]);
        $assessmentPath = '/api/my/health-intakes/'.$form->public_id;
        $prefill = $this->getJson($assessmentPath)->assertOk()->json('data.prefill');
        DB::enableQueryLog();
        $receipt = $this->postJson($assessmentPath, $this->intakeAnswers($prefill, 1))->assertOk()->json('data.public_id');
        $queries = DB::getQueryLog();
        DB::disableQueryLog();
        DB::flushQueryLog();
        $this->assertCount(1, array_filter($queries, fn ($query) => str_contains($query['query'], 'as "placement"')));
        $savedCategories = PatientIntakeSubmission::where('public_id', $receipt)->sole()->payload['recommendation_categories'];
        $this->assertSame([$other->public_id, $category->public_id], array_column($savedCategories, 'id'));
        $this->getJson($path)->assertOk()->assertJsonCount(6, 'data.items')->assertDontSee($suggested);
        DB::enableQueryLog();
        $this->getJson($path.'?include_categories=1')->assertOk()->assertJsonCount(6, 'data.items')
            ->assertJsonCount(2, 'data.categories')->assertJsonPath('data.categories.0.id', $other->public_id)
            ->assertJsonPath('data.categories.1.id', $category->public_id)->assertDontSee($eduOnly->public_id)
            ->assertDontSee($suggested);
        $queries = DB::getQueryLog();
        DB::disableQueryLog();
        $this->assertCount(0, array_filter($queries, fn ($query) => str_contains($query['query'], 'as "placement"')));
        $this->getJson($path.$categoryQuery.$current)->assertOk()->assertJsonPath('data.state', 'matched')
            ->assertJsonCount(1, 'data.items')->assertJsonPath('data.items.0.article.id', $suggested);
        $this->getJson($path.$categoryQuery.$eduCurrent)->assertOk()->assertJsonCount(1, 'data.items')
            ->assertJsonPath('data.items.0.article.id', $eduSuggested);
        $this->getJson($path.'?category_id='.$category->public_id)->assertUnprocessable();
        $this->getJson($path.'?category_id='.$other->public_id.'&article_id='.$current)->assertNotFound();
        DB::table('recommendation_rules')->update(['enabled' => false]);
        $this->getJson($path.'?include_categories=1')->assertOk()->assertJsonPath('data.state', 'unavailable')
            ->assertJsonPath('data.categories.0.id', $other->public_id)
            ->assertJsonPath('data.categories.1.id', $category->public_id);
        DB::table('recommendation_rules')->update(['enabled' => true]);
        $this->actingAs($this->patient(false))->getJson($path.$categoryQuery.$current)->assertOk()
            ->assertJsonCount(0, 'data.items');
    }

    public function test_authoring_works_with_patient_matching_off(): void
    {
        config(['recommendations.enabled' => false]);
        $this->createRule(enabled: true);
        $this->mock(PatientHealthService::class)->shouldNotReceive('read');
        $this->actingAs($this->patient(false))->getJson('/api/my/recommendations')->assertOk()->assertJsonPath('data.state', 'unavailable');
    }

    public function test_new_article_draft_keeps_the_link_and_new_publication_requires_resaving_the_rule(): void
    {
        $id = $this->createRule(enabled: true);
        $patient = $this->patient();
        $draft = $this->appendArticleFixture($this->article, $this->admin);
        $this->actingAs($patient)->getJson('/api/my/recommendations')->assertOk()->assertJsonPath('data.state', 'matched');
        $this->publishFixture($draft, $this->admin);
        $this->getJson('/api/my/recommendations')->assertOk()->assertJsonPath('data.state', 'unavailable');
        $this->actingAs($this->root)->putJson(self::RULES.'/'.$id, $this->body(enabled: true, revision: 1))->assertOk();
        $this->getJson(self::RULES.'/'.$id)->assertOk()->assertJsonPath('data.content.targets.0.version', 2);
        $this->actingAs($patient)->getJson('/api/my/recommendations')->assertOk()->assertJsonPath('data.state', 'matched');
    }

    public function test_root_can_disable_a_rule_when_its_article_is_archived(): void
    {
        $id = $this->createRule(enabled: true);
        DB::table('articles')->where('id', $this->article->id)->update(['archived_at' => now()]);
        $this->actingAs($this->root)->putJson(self::RULES.'/'.$id, $this->body(revision: 1))->assertOk();
        $this->putJson(self::RULES.'/'.$id, $this->body(enabled: true, revision: 2))->assertConflict();
        $this->getJson(self::RULES.'/'.$id)->assertOk()->assertJsonPath('data.enabled', false);
    }
}
