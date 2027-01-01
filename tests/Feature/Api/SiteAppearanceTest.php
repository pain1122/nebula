<?php

namespace Tests\Feature\Api;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\Support\IsolatedProfileApplication;
use Tests\TestCase;

final class SiteAppearanceTest extends TestCase
{
    use IsolatedProfileApplication, RefreshDatabase;

    private const EDIT = '/api/admin/site-appearance';

    protected function setUp(): void
    {
        if (getenv('CHECKUPINO_PROFILE_REHEARSAL') !== 'true') {
            $this->markTestSkipped('Explicit isolated settings acceptance only.');
        }
        parent::setUp();
    }

    public function test_site_values_are_selected_by_configuration_and_notice_requires_a_patient(): void
    {
        $this->getJson('/api/site-appearance')->assertOk()->assertJsonMissingPath('data.notice');
        $this->getJson('/api/my/site-notice')->assertUnauthorized();
        $this->getJson(self::EDIT)->assertUnauthorized();
        $this->assertDatabaseCount('setting_values', 0);

        config(['settings.scope_keys.marketplace_site' => 'hospital-a']);
        $this->signIn('root-admin');
        $draft = $this->getJson(self::EDIT)->assertOk()->json('data');
        $draft['settings']['name']['fa'] = 'بیمارستان الف';
        $draft['settings']['notice']['fa'] = 'اطلاعیه آزمایشی';
        $draft['settings']['accent_color'] = '#235da8';
        $draft['settings']['secondary_color'] = '#147451';
        $saved = $this->putJson(self::EDIT, $draft)->assertOk()
            ->assertJsonPath('data.settings.accent_color', '#235DA8')
            ->assertJsonPath('data.settings.secondary_color', '#147451')->json('data');
        $this->putJson(self::EDIT, $draft)->assertConflict();
        unset($saved['settings']['secondary_color']);
        $saved['settings']['accent_color'] = '';
        $this->putJson(self::EDIT, $saved)->assertOk()
            ->assertJsonPath('data.settings.accent_color', '')
            ->assertJsonPath('data.settings.secondary_color', '#147451');
        $this->assertDatabaseHas('audit_events', ['action' => 'settings.site.appearance.updated']);
        $this->getJson('/api/site-appearance')->assertOk()
            ->assertJsonPath('data.name.fa', 'بیمارستان الف')->assertJsonMissingPath('data.notice');

        $this->signIn('patient');
        $this->getJson('/api/my/site-notice')->assertOk()->assertJsonPath('data.fa', 'اطلاعیه آزمایشی');
        $this->putJson(self::EDIT, $draft)->assertForbidden();

        config(['settings.scope_keys.marketplace_site' => 'hospital-b']);
        $this->getJson('/api/site-appearance?site=hospital-a')->assertOk()
            ->assertJsonPath('data.name.fa', '')->assertJsonPath('data.secondary_color', '');
        $this->getJson('/api/my/site-notice')->assertOk()->assertJsonPath('data.fa', '');
    }

    public function test_editor_rejects_an_unsafe_logo_and_an_unknown_field(): void
    {
        $this->signIn('root-admin');
        $draft = $this->getJson(self::EDIT)->assertOk()->json('data');
        $draft['settings']['logo_url'] = 'javascript:alert(1)';
        $this->putJson(self::EDIT, $draft)->assertUnprocessable();
        $draft['settings']['logo_url'] = 'https://example.test/logo.png';
        $draft['settings']['site_id'] = 'another-site';
        $this->putJson(self::EDIT, $draft)->assertUnprocessable();
        unset($draft['settings']['site_id']);
        $this->putJson(self::EDIT, $draft)->assertOk();
    }

    public function test_hospital_admin_can_brand_its_site_without_platform_access(): void
    {
        $this->signIn('admin');
        $this->getJson(self::EDIT)->assertForbidden();

        config(['settings.hospital_site' => true]);
        $draft = $this->getJson(self::EDIT)->assertOk()->json('data');
        $draft['settings']['name']['en'] = 'Pilot Hospital';
        $this->putJson(self::EDIT, $draft)->assertOk();
        $this->getJson('/api/admin/settings/general')->assertForbidden();
        $this->getJson('/api/site-appearance')->assertOk()->assertJsonPath('data.hospital_site', true);

        $this->signIn('root-admin');
        $this->getJson(self::EDIT)->assertForbidden();
        $this->signIn('root-admin');
        $this->getJson('/api/admin/settings/general')->assertForbidden();
    }

    public function test_logo_upload_is_validated_and_served_only_for_its_site(): void
    {
        Storage::fake('local');
        config(['settings.hospital_site' => true, 'settings.scope_keys.marketplace_site' => 'hospital-a']);
        $this->signIn('admin');
        $draft = $this->getJson(self::EDIT)->assertOk()->json('data');
        $url = $this->post(self::EDIT.'/logo', $draft + ['logo' => UploadedFile::fake()->image('logo.jpg', 128, 64)], ['Accept' => 'application/json'])
            ->assertOk()->json('data.settings.logo_url');
        $this->assertMatchesRegularExpression('#^/api/site-appearance/logo/[a-f0-9]{64}$#', $url);
        $this->get($url)->assertOk()->assertHeader('Content-Type', 'image/png')->assertHeader('X-Content-Type-Options', 'nosniff');
        $this->getJson('/api/site-appearance')->assertJsonPath('data.logo_url', $url);
        $this->post(self::EDIT.'/logo', $draft + ['logo' => UploadedFile::fake()->image('oversize.png', 1201, 64)], ['Accept' => 'application/json'])
            ->assertUnprocessable()->assertJsonValidationErrors('logo');

        config(['settings.scope_keys.marketplace_site' => 'hospital-b']);
        $this->get($url)->assertNotFound();
        $other = $this->getJson(self::EDIT)->assertOk()->json('data');
        $other['settings']['logo_url'] = $url;
        $this->putJson(self::EDIT, $other)->assertUnprocessable();
        $this->signIn('patient');
        $this->post(self::EDIT.'/logo', $draft + ['logo' => UploadedFile::fake()->image('logo.png')], ['Accept' => 'application/json'])
            ->assertForbidden();
    }

    public function test_bilingual_copy_and_logo_variants_are_site_scoped_and_legacy_updates_preserve_them(): void
    {
        Storage::fake('local');
        config(['settings.hospital_site' => true, 'settings.scope_keys.marketplace_site' => 'appearance-a']);
        $this->signIn('admin');
        $draft = $this->getJson(self::EDIT)->assertOk()->json('data');
        $draft['settings']['login_intro'] = ['en' => 'Welcome to Hospital A', 'fa' => 'خوش آمدید'];
        $draft['settings']['patient_welcome']['en'] = 'Your care starts here';
        $draft['settings']['footer']['en'] = 'Hospital A footer';
        $saved = $this->post(self::EDIT.'/logo', $draft + [
            'logo_dark' => UploadedFile::fake()->image('dark.png', 120, 60),
            'icon' => UploadedFile::fake()->image('icon.png', 64, 64),
        ], ['Accept' => 'application/json'])->assertOk()->json('data');
        $icon = $saved['settings']['icon_url'];
        $dark = $saved['settings']['logo_dark_url'];
        $this->get($icon)->assertOk();
        $this->get($dark)->assertOk();
        $this->getJson('/api/site-appearance')->assertOk()
            ->assertJsonPath('data.login_intro.en', 'Welcome to Hospital A')
            ->assertJsonPath('data.patient_welcome.en', 'Your care starts here')
            ->assertJsonPath('data.footer.en', 'Hospital A footer')
            ->assertJsonPath('data.icon_url', $icon)
            ->assertJsonMissingPath('data.notice');
        unset($saved['settings']['logo_dark_url'], $saved['settings']['icon_url'], $saved['settings']['login_intro'], $saved['settings']['patient_welcome'], $saved['settings']['footer']);
        $this->putJson(self::EDIT, $saved)->assertOk()
            ->assertJsonPath('data.settings.icon_url', $icon)
            ->assertJsonPath('data.settings.login_intro.en', 'Welcome to Hospital A');
        config(['settings.scope_keys.marketplace_site' => 'appearance-b']);
        $this->get($dark)->assertNotFound();
        $this->get($icon)->assertNotFound();
        $this->getJson('/api/site-appearance')->assertOk()->assertJsonPath('data.login_intro.en', '')->assertJsonPath('data.icon_url', '');
    }

    public function test_optional_arabic_is_site_scoped_and_older_edits_preserve_it(): void
    {
        $this->signIn("root-admin");
        $draft=$this->getJson(self::EDIT)->assertOk()->json("data");
        $draft["settings"]["name"]["ar"]="Arabic branding";
        $saved=$this->putJson(self::EDIT,$draft)->assertOk()->assertJsonPath("data.settings.name.ar","Arabic branding")->json("data");
        unset($saved["settings"]["name"]["ar"]);
        $saved["settings"]["name"]["en"]="New name";
        $saved=$this->putJson(self::EDIT,$saved)->assertOk()->assertJsonPath("data.settings.name.ar","Arabic branding")->json("data");
        $saved["settings"]["name"]["ar"]="";
        $this->putJson(self::EDIT,$saved)->assertOk()->assertJsonMissingPath("data.settings.name.ar");
    }

    public function test_html_bootstrap_matches_public_owner_projection_and_escapes_markup(): void
    {
        config(['settings.scope_keys.marketplace_site' => 'hospital-a']);
        $this->signIn('root-admin');
        $draft = $this->getJson(self::EDIT)->assertOk()->json('data');
        $draft['settings']['name']['en'] = 'Owner <A>';
        $draft['settings']['slogan']['en'] = '</script><!--# include virtual="/private" -->';
        $draft['settings']['notice']['en'] = 'Private patient notice';
        $draft['settings']['accent_color'] = '#303090';
        $this->putJson(self::EDIT, $draft)->assertOk();

        config(['settings.hospital_site' => true]);
        $expected = $this->getJson('/api/site-appearance')->assertOk()->json();
        $response = $this->get('/api/site-appearance/bootstrap')->assertOk()
            ->assertHeader('Content-Type', 'text/html; charset=UTF-8')
            ->assertHeader('X-Content-Type-Options', 'nosniff');
        $html = $response->getContent();
        $this->assertStringContainsString('no-store', $response->headers->get('Cache-Control'));
        $this->assertMatchesRegularExpression('/<script id="checkupino-site-bootstrap" type="application\/json">[^<]+<\/script>/', $html);
        $this->assertStringNotContainsString('Private patient notice', $html);
        $this->assertStringNotContainsString('<!--# include', $html);
        $this->assertStringContainsString('Owner &lt;A&gt;', $html);
        preg_match('/<script id="checkupino-site-bootstrap" type="application\/json">([^<]+)<\/script>/', $html, $match);
        $this->assertSame($expected, json_decode($match[1], true, 512, JSON_THROW_ON_ERROR));
        $this->assertStringNotContainsString('/favicon.ico', $html);

        config(['settings.scope_keys.marketplace_site' => 'hospital-b']);
        $this->get('/api/site-appearance/bootstrap')->assertServiceUnavailable();

        config(['settings.hospital_site' => false, 'settings.scope_keys.marketplace_site' => 'marketplace']);
        $this->get('/api/site-appearance/bootstrap')->assertOk()->assertSee('/favicon.ico', false)->assertDontSee('Owner &lt;A&gt;', false);
    }
    private function signIn(string $role): void
    {
        $user = User::factory()->create();
        $user->syncRoles([$role]);
        $this->actingAs($user)->withHeaders(['Origin' => 'http://localhost:3000', 'Referer' => 'http://localhost:3000']);
    }
}
