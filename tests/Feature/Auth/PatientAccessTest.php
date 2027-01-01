<?php

namespace Tests\Feature\Auth;

use App\Models\Questionnaire;
use App\Models\User;
use App\Services\Intake\IntakeDefinition;
use App\Services\PatientAccessLinks;
use DomainException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Tests\TestCase;

class PatientAccessTest extends TestCase
{
    use RefreshDatabase;

    private const PATH = '/api/auth/patient-access';

    protected function setUp(): void
    {
        parent::setUp();
        config(['auth.patient_access.enabled' => true, 'auth.patient_access.panel_origin' => 'https://panel.example.test']);
        Storage::fake('local');
    }

    public function test_patient_link_checks_both_fields_and_survives_logout_and_cache_clear(): void
    {
        $patient = $this->patient();
        $token = $this->token($patient);
        $disk = Storage::disk('local');
        $disk->assertMissing('patient-access/'.$token);
        $this->assertSame($patient->public_id, $disk->get('patient-access/'.hash('sha256', $token)));

        $this->verify($token, 'Other Patient')->assertUnprocessable();
        $this->verify($token, phone: '09121111111')->assertUnprocessable();
        $this->assertGuest('web');

        $this->verify($token, '  sara   DEMO ', '+۹۸ ۹۱۲ ۳۴۵ ۶۷۸۹')
            ->assertOk()->assertExactJson(['success' => true]);
        $this->assertAuthenticatedAs($patient, 'web');
        $this->postJson('/logout')->assertOk();

        $this->assertGuest('web');

        Cache::flush();
        $this->travel(2)->years();
        $this->verify($token)->assertOk();
        $this->assertAuthenticatedAs($patient, 'web');
    }

    public function test_five_bad_attempts_only_delay_the_next_verification(): void
    {
        $token = $this->token($this->patient());
        for ($attempt = 0; $attempt < 5; $attempt++) {
            $this->verify($token, 'Incorrect Name')->assertUnprocessable();
        }
        $this->verify($token)->assertUnprocessable();
        $this->assertGuest('web');

        $this->travel(2)->minutes();
        $this->verify($token)->assertOk();
    }

    public function test_previous_invitation_codes_remain_usable_after_issuing_the_copyable_link(): void
    {
        $patient = $this->patient();
        $legacy = str_repeat('f', 64);
        Storage::disk('local')->put('patient-access/'.hash('sha256', $legacy), $patient->public_id, 'private');

        $this->assertNotSame($legacy, $this->token($patient));
        $this->verify($legacy)->assertOk();
        $this->assertAuthenticatedAs($patient, 'web');
    }

    public function test_link_login_requires_a_completed_assessment_before_panel_access(): void
    {
        $label = ['en' => 'Synthetic', 'fa' => 'Synthetic'];
        $choice = fn (string $key): array => ['key' => $key, 'label' => $label];
        $form = Questionnaire::create([
            'title' => 'Synthetic access assessment',
            'slug' => IntakeDefinition::DEFAULT_SLUG,
            'status' => 'published',
            'published_at' => now(),
            'intake_definition' => ['version' => 1, 'sections' => [
                ['key' => 'section', 'label' => $label, 'questions' => [
                    ['key' => 'readiness', 'label' => $label, 'required' => true, 'type' => 'single',
                        'choices' => [$choice('ready'), $choice('defer')]],
                    ['key' => 'answer', 'label' => $label, 'required' => true, 'type' => 'single',
                        'choices' => [$choice('selected')], 'when' => ['question' => 'readiness', 'choices' => ['ready']]],
                ]],
            ]],
        ]);
        $path = '/api/my/health-intakes/';
        $access = $path.'panel-access';
        $this->withHeader('Origin', 'http://localhost:3000');
        $this->getJson($access)->assertUnauthorized();
        $patient = $this->patient();
        $token = $this->token($patient);
        $this->postJson('/login', ['email' => $patient->email, 'password' => 'password'])->assertOk();
        $this->getJson('/api/auth/me')->assertOk()->assertJsonMissingPath('data.signed_in_with_patient_link');
        $this->postJson('/logout')->assertOk();
        $this->verify($token)->assertOk();
        $this->getJson('/api/auth/me')->assertOk()->assertJsonPath('data.signed_in_with_patient_link', true);
        $this->getJson($access)->assertOk()->assertHeader('Cache-Control', 'no-store, private')
            ->assertJsonPath('data', ['state' => 'required', 'intake_id' => $form->public_id]);

        $submit = fn (array $answers) => $this->postJson($path.$form->public_id, [
            'request_id' => (string) Str::uuid(), 'version' => 1, 'consent' => true, 'answers' => $answers,
        ]);
        $submit(['readiness' => 'defer'])->assertOk();
        $this->getJson($access)->assertJsonPath('data.state', 'required');
        $submit(['readiness' => 'ready'])->assertUnprocessable();
        $this->getJson($access)->assertJsonPath('data.state', 'required');
        $submit(['readiness' => 'ready', 'answer' => 'selected'])->assertOk();
        $this->getJson($access)->assertOk()->assertJsonPath('data', ['state' => 'complete']);

        $this->postJson('/logout')->assertOk();
        $form->update(['version' => 2]);
        $this->travel(61)->days();
        $this->verify($token)->assertOk();
        $this->getJson($access)->assertOk()->assertJsonPath('data.state', 'complete');
        $this->postJson('/logout')->assertOk();
        auth()->forgetGuards();
        auth()->shouldUse('web');
        $this->postJson('/login', ['email' => $patient->email, 'password' => 'password'])->assertOk();
        $this->getJson('/api/auth/me')->assertOk()->assertJsonMissingPath('data.signed_in_with_patient_link');
    }

    public function test_link_login_reports_when_no_default_assessment_is_configured(): void
    {
        $this->withHeader('Origin', 'http://localhost:3000');
        $this->verify($this->token($this->patient()))->assertOk();

        $this->getJson('/api/my/health-intakes/panel-access')->assertOk()
            ->assertJsonPath('data.state', 'not_configured');
    }

    public function test_account_suspension_or_role_changes_invalidate_an_invitation(): void
    {
        $patient = $this->patient();
        $token = $this->token($patient);
        $patient->forceFill(['account_state' => 'suspended'])->save();
        $this->verify($token)->assertUnprocessable();

        $other = $this->patient('09121111112');
        $token = $this->token($other);
        $staff = User::factory()->admin()->create();
        $other->assignRole($staff->roles->first());
        $this->verify($token, phone: $other->phone)->assertUnprocessable();
        $this->assertGuest('web');
    }

    public function test_a_session_cannot_be_replaced_and_the_feature_can_be_disabled(): void
    {
        $token = $this->token($this->patient());
        $admin = User::factory()->rootAdmin()->create();
        $this->actingAs($admin, 'web');
        $this->verify($token)->assertConflict();
        $this->assertAuthenticatedAs($admin, 'web');

        $this->postJson('/logout')->assertOk();
        config(['auth.patient_access.enabled' => false]);
        $this->verify($token)->assertNotFound();
        $this->assertGuest('web');

        config(['auth.patient_access.enabled' => true]);
        $this->verify($token)->assertOk();
    }

    public function test_invitation_issuance_rejects_a_staff_account(): void
    {
        $admin = User::factory()->rootAdmin()->create();
        $this->expectException(DomainException::class);
        $this->token($admin);
    }

    private function patient(string $phone = '09123456789'): User
    {
        return User::factory()->patient()->create([
            'name' => 'Sara Demo',
            'first_name' => 'Sara',
            'last_name' => 'Demo',
            'phone' => $phone,
        ]);
    }

    private function token(User $patient): string
    {
        $link = app(PatientAccessLinks::class)->issue($patient->public_id);

        return parse_url($link['url'], PHP_URL_FRAGMENT);
    }

    private function verify(string $token, string $name = 'Sara Demo', string $phone = '09123456789')
    {
        return $this->postJson(self::PATH, ['token' => $token, 'full_name' => $name, 'phone' => $phone]);
    }
}
