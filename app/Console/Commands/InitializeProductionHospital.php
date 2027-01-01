<?php

namespace App\Console\Commands;

use App\Enums\QuestionnaireStatus;
use App\Models\Questionnaire;
use App\Models\SettingDefinition;
use App\Models\SettingValue;
use App\Models\User;
use App\Services\Intake\IntakeDefinition;
use App\Services\Provisioning\HospitalProvisioning;
use App\Services\Provisioning\ProductionAuthority;
use App\Services\SiteAppearanceContract;
use App\Services\SiteLogo;
use Database\Seeders\RolesSeeder;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Redis;
use Illuminate\Support\Facades\Storage;

/** Only invoked by the host worker in an isolated, pinned owner app. */
final class InitializeProductionHospital extends Command
{
    protected $signature = 'hospital:initialize-production {action}';
    protected $description = 'Install or verify a private hospital before routing';

    public function handle(): int
    {
        try {
            $action = $this->argument('action');
            abort_unless(PHP_SAPI === 'cli' && in_array($action, ['install','verify','references','verify-shared'], true)
                && app()->environment('production') && !config('app.debug')
                && config('settings.hospital_site') === true && getenv('CHECKUPINO_OWNER_INIT_PLAN_SHA256'), 403);
            $input = json_decode(stream_get_contents(STDIN, 8388609), true, 24, JSON_THROW_ON_ERROR);
            $plan = $input['plan'];
            $digest = HospitalProvisioning::planDigest($plan);
            abort_unless(hash_equals(getenv('CHECKUPINO_OWNER_INIT_PLAN_SHA256'), $digest)
                && $plan['installation'] === 'production' && $plan['version'] === 3
                && $plan['authority']['ledger_sha256'] === ProductionAuthority::LEDGER
                && $plan['domain'] === $plan['authority']['target_host']
                && config('app.url') === 'https://'.$plan['domain']
                && config('article_content.content_owner') === $plan['tenant_id']
                && $plan['authority']['operator_email_sha256'] === hash('sha256', $plan['operator']['email'])
                && is_int($input['expires_at']) && time() < $input['expires_at']
                && preg_match('/\A[a-f0-9]{64}\z/', $input['password'])
                && HospitalProvisioning::planDigest($input['profile']['appearance']) === $plan['appearance_sha256']
                && HospitalProvisioning::planDigest($input['profile']['hospital_details']) === $plan['hospital_details_sha256']
                && $input['profile']['hospital_details']['is_active'] === false, 409);

            $site = 'hp_'.substr(hash('sha256', 'production:v3:'.$plan['run_id'].':'.$plan['tenant_id']), 0, 28);
            $shared = $action === 'verify-shared';
            $this->identity($site, $plan, $input['server_uuid'], $shared);
            $settings = $this->settings($site, $input['profile'], false);
            $install = $action === 'install';
            $template = IntakeDefinition::erfanTemplate();
            IntakeDefinition::validate($template['intake_definition']);
            $schema = $this->schema($install, $shared || $action === 'references');
            $identity = $plan['operator'];
            $name = $identity['first_name'].' '.$identity['last_name'];
            if ($install && DB::table('users')->count() === 0) {
                abort_unless(time() < $input['expires_at'] && !DB::table('questionnaires')->exists()
                    && !DB::table('setting_values')->exists() && !DB::table('articles')->exists(), 409);
                $this->settings($site, $input['profile'], true);
                DB::transaction(function () use ($site, $identity, $name, $input, $template, $settings) {
                    (new RolesSeeder)->run();
                    $operator = User::create(['name'=>$name, 'first_name'=>$identity['first_name'],
                        'last_name'=>$identity['last_name'], 'email'=>$identity['email'], 'password'=>$input['password']]);
                    $operator->assignRole('admin');
                    Questionnaire::create($template + ['author_user_id'=>$operator->id,
                        'status'=>QuestionnaireStatus::Published, 'published_at'=>now()]);
                    foreach ($settings as $key => $value) {
                        $definition = SettingDefinition::firstOrCreate(['key'=>$key], ['group'=>'site',
                            'value_type'=>'array','sensitivity'=>'internal','allowed_scopes'=>['site']]);
                        SettingValue::create(['setting_definition_id'=>$definition->id,
                            'scope_type'=>'site','scope_key'=>$site,'value'=>$value]);
                    }
                    abort_unless(time() < $input['expires_at'], 409);
                });
            }

            // Never reset a password, silently repair edited settings, or republish on a retry.
            $user = User::query()->sole();
            $form = Questionnaire::withTrashed()->sole();
            abort_unless(DB::table('users')->count() === 1 && $user->permitsAuthentication()
                && $user->getRoleNames()->all() === ['admin'] && $user->email === $identity['email']
                && $user->first_name === $identity['first_name'] && $user->last_name === $identity['last_name']
                && Hash::check($input['password'], $user->password)
                && !$form->trashed() && $form->author_user_id === $user->id && $form->slug === $template['slug']
                && $form->status === QuestionnaireStatus::Published && $form->published_at
                && HospitalProvisioning::planDigest($form->intake_definition) === HospitalProvisioning::planDigest($template['intake_definition'])
                && !DB::table('articles')->exists() && !DB::table('patient_intake_submissions')->exists(), 409);
            foreach ($settings as $key => $value) {
                $definition = SettingDefinition::where('key', $key)->sole();
                $row = SettingValue::where('setting_definition_id', $definition->id)->sole();
                abort_unless($row->scope_type === 'site' && $row->scope_key === $site
                    && HospitalProvisioning::planDigest($row->value) === HospitalProvisioning::planDigest($value), 409);
            }
            foreach ($input['profile']['appearance'] as $value) {
                if (is_string($value) && str_starts_with($value, 'sha256:')) {
                    $hash = substr($value, 7);
                    $bytes = Storage::disk('local')->get(app(SiteLogo::class)->path($site, $hash));
                    abort_unless(is_string($bytes) && hash('sha256', $bytes) === $hash, 409);
                }
            }
            abort_unless(time() < $input['expires_at'], 409);
            if ($action === 'references' && count($schema) === 40) {
                $file = database_path('migrations/production-shared-owner/'.self::REFERENCE.'.php');
                abort_unless(!\Illuminate\Support\Facades\Schema::hasTable('patient_shared_article_refs')
                    && hash_file('sha256',$file) === self::REFERENCE_HASH
                    && Artisan::call('migrate',['--force'=>true,'--realpath'=>true,'--path'=>[$file]]) === 0,409);
                $schema = $this->schema(false,true);
            }
            if ($shared || $action === 'references') {
                abort_unless(count($schema) === 41 && \Illuminate\Support\Facades\Schema::hasColumns('patient_shared_article_refs',
                    ['user_id','kind','article_public_id']) && !DB::table('patient_shared_article_refs')->exists(),409);
            }
            $catalog = $shared ? $this->verifyCatalog($plan,$input) : [];
            $this->line(json_encode($catalog + ['plan_sha256'=>$digest, 'server_uuid'=>$input['server_uuid'],
                'schema_count'=>count($schema), 'schema_sha256'=>HospitalProvisioning::planDigest($schema),
                'operator_id'=>$user->public_id, 'questionnaire_id'=>$form->public_id,
                'settings_sha256'=>HospitalProvisioning::planDigest($settings), 'operators'=>1, 'patients'=>0,
                'shared'=>$shared, 'active'=>false], JSON_THROW_ON_ERROR));

            return self::SUCCESS;
        } catch (\Throwable) {
            $this->error('Private hospital initialization refused.');
            return self::FAILURE;
        }
    }

    private const REFERENCE = '2026_12_31_000002_create_patient_shared_article_refs';
    private const REFERENCE_HASH = '4c094bfd38e42e7b5eac8c47db952ce59233c0283775245d0e249238a00b75b8';

    private function verifyCatalog(array $plan, #[\SensitiveParameter] array $input): array
    {
        $a = $plan['authority'];
        $origin = 'https://'.$a['central_host'];
        $token = config('article_content.shared_media_token');
        abort_unless(config('database.connections.shared_catalog.host') === 'central-db'
            && config('database.connections.shared_catalog.username') === $plan['catalog_reader']
            && config('article_content.shared_media_owner_url') === $origin
            && hash('sha256',$token) === $input['media_sha256']
            && hash('sha256',config('database.connections.shared_catalog.password')) === $input['reader_sha256']
            && gethostbyname($a['central_host']) === $input['gateway_ip']
            && gethostbyname('central-db') === $input['database_ip'],409);
        $reader = DB::connection('shared_catalog');
        $db = $reader->selectOne('SELECT DATABASE() AS db, @@server_uuid AS uuid, CURRENT_USER() AS actor');
        abort_unless($db->db === $a['projection_schema'] && $db->uuid === $a['server_uuid']
            && $db->actor === $plan['catalog_reader'].'@'.$input['reader_ip']
            && (int)$reader->table('catalog_readiness')->value('ready') === 1,409);
        $count = $reader->table('articles')->count();
        abort_unless($count > 0 && !$reader->table('articles')->whereNotNull('archived_at')->exists()
            && !$reader->table('articles')->whereNull('published_version')->exists(),409);
        // Default system trust, pinned bridge IP, exact hostname, no redirect or proxy.
        $client = \Illuminate\Support\Facades\Http::acceptJson()->connectTimeout(4)->timeout(10)
            ->withOptions(['verify'=>true,'allow_redirects'=>false,'proxy'=>'']);
        $main = $client->get($origin.'/api/site-appearance');
        abort_unless($main->ok() && $main->json('data.hospital_site') === false,409);
        $id = $reader->table('articles')->orderBy('id')->value('public_id');
        abort_unless(preg_match('/\A[0-7][0-9a-hjkmnp-tv-z]{25}\z/i',$id),409);
        $denial = $client->withToken($token)->withHeaders(['X-Checkupino-Content-Owner'=>$plan['tenant_id']])
            ->get($origin.'/api/internal/shared-content/'.$id.'/media');
        abort_unless($denial->status() === 404,409);
        return ['published'=>$count,'media_status'=>404];
    }

    private function identity(string $site, array $plan, string $uuid, bool $shared): void
    {
        foreach (['production_plan.enabled','production_plan.execution_lease','production_plan.private_runtime',
            'hospital_provisioning.enabled','hospital_provisioning.planning','hospital_provisioning.execute_plans',
            'hospital_provisioning.local_execution','hospital_provisioning.shared_catalog',
            'production_plan.shared_catalog','article_content.shared_media_owner_enabled',
            'article_content.publisher_enabled','editorial_pdf.enabled','editorial_pdf.local_preview_enabled',
            'auth.patient_access.short_links_enabled',
            'auth.patient_access.enabled'] as $key) {
            abort_unless(config($key) === false, 409);
        }
        abort_unless(config('article_content.shared_catalog_enabled') === $shared
            && !config('auth.patient_access.fara_payamak.username') && !config('auth.patient_access.fara_payamak.api_key')
            && $site === $plan['namespace'] && $site === $plan['database'] && $site === $plan['database_user']
            && $site === config('settings.scope_keys.marketplace_site') && $site !== $plan['authority']['database']
            && config('database.default') === 'mysql' && config('database.connections.mysql.host') === 'database'
            && config('database.connections.mysql.database') === $site && config('database.connections.mysql.username') === $site
            && config('database.redis.default.host') === 'redis' && $uuid !== $plan['authority']['server_uuid'], 409);
        $db = DB::selectOne('SELECT DATABASE() AS db, @@hostname AS host, @@server_uuid AS uuid, CURRENT_USER() AS actor');
        abort_unless($db->db === $site && $db->host === 'database' && $db->uuid === $uuid
            && $db->actor === $site.'@%' && in_array(Redis::connection()->ping(), [true,'PONG','+PONG'], true), 409);
    }

    private function settings(string $site, array $profile, bool $store): array
    {
        $appearance = $profile['appearance'];
        foreach (SiteAppearanceContract::LOGOS as $field => $_) {
            if ($appearance[$field] === '') continue;
            $bytes = base64_decode($profile['logos'][$field], true);
            abort_unless(is_string($bytes) && $bytes !== '' && 'sha256:'.hash('sha256', $bytes) === $appearance[$field], 409);
            $appearance[$field] = $store ? app(SiteLogo::class)->store($site, $bytes) : SiteLogo::PREFIX.hash('sha256', $bytes);
        }
        return ['site.appearance'=>$appearance, 'hospital.local.details'=>$profile['hospital_details']];
    }

    private function schema(bool $install, bool $references): array
    {
        $manifest = database_path('migrations/production-plan/admission.sha256');
        abort_unless(hash_file('sha256', $manifest) === ProductionAuthority::LEDGER, 409);
        $paths = $expected = [];
        foreach (file($manifest, FILE_IGNORE_NEW_LINES) as $entry) {
            [$hash, $relative] = explode('  ', $entry);
            if (str_starts_with($relative, 'production-plan/') || str_starts_with($relative, 'production-shared-central/')) continue;
            $file = database_path('migrations/'.$relative);
            abort_unless(hash_file('sha256', $file) === $hash, 409);
            $paths[] = $file;
            $expected[] = basename($relative, '.php');
        }
        sort($expected, SORT_STRING);
        abort_unless(count($expected) === 40, 409);
        if ($install && !DB::table('information_schema.tables')->whereRaw('table_schema = DATABASE()')->exists()) {
            abort_unless(Artisan::call('migrate', ['--force'=>true, '--realpath'=>true, '--path'=>$paths]) === 0, 409);
        }
        $actual = DB::table('migrations')->pluck('migration')->all();
        sort($actual, SORT_STRING);
        if ($references && in_array(self::REFERENCE,$actual,true)) {
            abort_unless(hash_file('sha256',database_path('migrations/production-shared-owner/'.self::REFERENCE.'.php')) === self::REFERENCE_HASH,409);
            $expected[] = self::REFERENCE;
            sort($expected,SORT_STRING);
        }
        abort_unless($actual === $expected, 409);
        return $actual;
    }
}
