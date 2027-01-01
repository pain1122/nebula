<?php

namespace Tests\Feature\Api;

use App\Models\PatientIntakeSubmission;
use App\Models\Questionnaire;
use App\Models\User;
use App\Services\Intake\IntakeAdvice;
use App\Services\Intake\IntakeDefinition;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use Spatie\Permission\Models\Role;
use Tests\TestCase;

final class PatientIntakeTest extends TestCase
{
    use RefreshDatabase;

    public function test_published_intakes_are_separate_from_the_guest_questionnaire_catalog(): void
    {
        $form = $this->intake();
        $this->getJson('/api/questionnaires/'.$form->slug)->assertNotFound();
        $this->getJson('/api/my/health-intakes')->assertUnauthorized();
        $this->getJson('/api/my/health-intakes/latest/advice')->assertUnauthorized();

        Sanctum::actingAs($this->patient());
        $this->getJson('/api/my/health-intakes')->assertOk()->assertJsonCount(1, 'data.items');
        $definition = $this->getJson($this->path($form))->assertOk()->json('data.definition');
        $numbered = [];
        foreach (array_merge(...array_column($definition['sections'], 'questions')) as $question) {
            if (preg_match('/\Aq(\d{2})/', $question['key'], $match)) {
                $numbered[(int) $match[1]] = true;
            }
        }
        $this->assertSame(range(1, 23), array_keys($numbered));
    }

    public function test_patient_submissions_are_encrypted_idempotent_and_owner_scoped(): void
    {
        $form = $this->intake();
        $patient = $this->patient();
        Sanctum::actingAs($patient);
        $payload = [
            'request_id' => (string) Str::uuid(),
            'version' => 1,
            'consent' => true,
            'answers' => [
                'full_name' => 'Synthetic Intake Patient',
                'phone' => '09120000000',
                'sex' => 'male',
                'readiness' => 'defer',
                'follow_up_consent' => 'no',
            ],
        ];
        $path = $this->path($form);
        $this->postJson($path, array_replace($payload, ['consent' => false]))->assertUnprocessable();
        $this->postJson($path, array_replace_recursive($payload, ['answers' => ['q22' => 'yes']]))
            ->assertUnprocessable()->assertJsonValidationErrors('answers', 'errors');
        $id = $this->postJson($path, $payload)->assertOk()->assertHeader('Cache-Control', 'no-store, private')->json('data.public_id');
        $this->postJson($path, $payload)->assertOk()->assertJsonPath('data.public_id', $id);
        $this->postJson($path, array_replace_recursive($payload, ['answers' => ['phone' => '09121111111']]))->assertConflict();
        $this->assertDatabaseCount('patient_intake_submissions', 1);
        $this->assertDatabaseCount('questionnaire_submissions', 0);
        $this->assertDatabaseCount('leads', 0);
        $this->assertStringNotContainsString('Synthetic Intake Patient', DB::table('patient_intake_submissions')->value('payload'));
        $this->assertSame($patient->id, PatientIntakeSubmission::firstOrFail()->patient_id);

        config(['recommendations.enabled' => false]);
        $advice = '/api/my/health-intakes/submissions/'.$id.'/advice';
        $latest = '/api/my/health-intakes/latest/advice?include_articles=1&language=ar&label_language=fa';
        config(['article_content.audience_enabled' => false]);
        $this->getJson($latest)->assertUnprocessable();
        $this->getJson($advice.'?language=en&label_language=ar')->assertUnprocessable();
        config(['article_content.audience_enabled' => true]);
        $this->getJson($latest)->assertOk();
        $this->getJson($advice.'?language=en&label_language=ar')->assertOk()
            ->assertJsonPath('data.health_promotion.readiness.en', 'I need to do this later');
        $this->getJson($latest.'-invalid')->assertUnprocessable();
        $this->getJson($advice.'?language=ar&label_language=invalid')->assertUnprocessable();
        $this->getJson($advice)->assertOk()->assertJsonPath('data.suggestions.items', [])
            ->assertJsonPath('data.health_promotion.readiness.en', 'I need to do this later')
            ->assertJsonPath('data.health_promotion.reported_factors', [])
            ->assertJsonPath('data.health_promotion.education_response', null)
            ->assertJsonPath('data.health_promotion.guidance', []);
        Sanctum::actingAs($this->patient());
        $this->getJson($advice)->assertNotFound();
        $this->getJson('/api/my/health-intakes/latest/advice')->assertOk()->assertJsonPath('data.assessment', null);
    }

    public function test_the_pilot_projects_only_supported_reported_facts(): void
    {
        $form = $this->intake();
        $patient = $this->patient();
        $record = new PatientIntakeSubmission([
            'questionnaire_id' => $form->id,
            'patient_id' => $patient->id,
            'submitted_at' => now(),
            'payload' => [
                'definition' => $form->intake_definition,
                'answers' => [
                    'readiness' => 'ready',
                    'q01' => 'yes',
                    'q02' => 'prediabetes',
                    'q07' => 'daily',
                    'tobacco_products' => ['other'],
                    'q12' => 'limited',
                    'q15' => ['anxiety'],
                ],
            ],
        ]);
        $profile = IntakeAdvice::profile($record, $patient);
        $this->assertTrue($profile['recommendation_answers_confirmed']);
        $this->assertSame(['conditions'], array_keys($profile['provenance']));
        $this->assertSame(['condition.hypertension'], $profile['provenance']['conditions']['value']['codes']);
    }

    public function test_health_promotion_uses_the_measurement_units_from_the_bundled_definition(): void
    {
        $definition = IntakeDefinition::erfanTemplate()['intake_definition'];
        $height = array_search('height_cm', array_column($definition['sections'][0]['questions'], 'key'), true);
        $this->assertIsInt($height);
        $definition['sections'][0]['questions'][$height]['label'] = ['en' => 'Height in meters', 'fa' => 'قد به متر'];
        $payload = ['definition' => $definition, 'answers' => ['height_cm' => '1.75', 'weight_kg' => '70', 'readiness' => 'ready']];
        $record = new PatientIntakeSubmission(['payload' => $payload, 'submitted_at' => now()]);

        $result = IntakeAdvice::healthPromotion($record);
        $this->assertNull($result['height_cm']);
        $this->assertSame(70.0, $result['weight_kg']);
        $this->assertNull($result['bmi']);
        $profile = IntakeAdvice::profile($record, $this->patient());
        $this->assertSame(['weight'], array_keys($profile['measurements']));
        $this->assertSame('70.00', $profile['measurements']['weight']['value']);

        unset($payload['definition']['recommendation_profile']);
        $record->payload = $payload;
        $this->assertNull(IntakeAdvice::healthPromotion($record));
    }

    public function test_erfan_guidance_covers_each_actionable_choice_in_both_languages(): void
    {
        $definition = IntakeDefinition::erfanTemplate()['intake_definition'];
        $questions = array_column(array_merge(...array_column($definition['sections'], 'questions')), null, 'key');
        $copy = json_decode(file_get_contents(resource_path('intake/erfan-v1-guidance.json')), true, flags: JSON_THROW_ON_ERROR);
        $expected = [
            'q01' => ['yes'],
            'q02' => ['type_1', 'type_2', 'diabetes_unspecified', 'prediabetes'],
            'q03' => ['yes'],
            'q04' => ['yes'],
            'q07' => ['daily', 'occasional', 'former'],
            'q08' => ['yes'],
            'q09' => ['current', 'former'],
            'q10' => ['yes'],
            'q12' => ['less', 'almost_none', 'limited'],
            'q20_screening' => ['not_enough'],
            'q20_vaccination' => ['not_enough'],
            'q22' => ['yes', 'possible'],
        ];
        foreach (array_filter($questions, fn (array $question): bool => $question['type'] === 'multiple') as $key => $question) {
            $expected[$key] = array_column(array_filter($question['choices'],
                fn (array $choice): bool => ! ($choice['exclusive'] ?? false)), 'key');
        }

        $this->assertEqualsCanonicalizing(array_keys($expected), array_keys($copy));
        foreach ($expected as $key => $choices) {
            $this->assertEqualsCanonicalizing($choices, array_keys($copy[$key]), $key);
            $this->assertSame([], array_diff($choices, array_column($questions[$key]['choices'], 'key')), $key);
            foreach (['en', 'fa'] as $locale) {
                $messages = array_column($copy[$key], $locale);
                $this->assertCount(count($choices), array_unique($messages), $key.'.'.$locale);
                $this->assertNotContains('', array_map('trim', $messages), $key.'.'.$locale);
            }
        }
    }

    private function intake(): Questionnaire
    {
        $payload = IntakeDefinition::erfanTemplate();
        IntakeDefinition::validate($payload['intake_definition']);

        return Questionnaire::create($payload + ['status' => 'published', 'published_at' => now()]);
    }

    private function path(Questionnaire $form): string
    {
        return '/api/my/health-intakes/'.$form->public_id;
    }

    private function patient(): User
    {
        $user = User::factory()->create();
        $user->assignRole(Role::findOrCreate('patient', 'sanctum'));

        return $user;
    }
}
