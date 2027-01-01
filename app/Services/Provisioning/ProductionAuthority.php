<?php

namespace App\Services\Provisioning;

use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;

/** A separate, host-mounted admission record. Never a source of runtime credentials. */
final class ProductionAuthority
{
    public const FILE = '/run/checkupino/production-plan.json';
    public const LEDGER = 'b5b3a64d32844a9cc8cca509856493ccefed7ebe1f172b21ff2769e0e00f9e54';
    private const FIELDS = [
        'deployment_id', 'engine_id_sha256', 'app_hostname', 'app_name', 'central_host',
        'database', 'mysql_hostname', 'server_uuid', 'projection_schema', 'target_host',
        'app_image_sha256', 'gateway_image_sha256', 'panel_manifest_sha256',
        'mysql_image_sha256', 'redis_image_sha256', 'operator_email_sha256', 'ledger_sha256',
    ];

    public function verify(Request $request): array
    {
        return $this->identity($request);
    }

    public function forWorker(): array
    {
        abort_unless(PHP_SAPI === 'cli' && config('production_plan.preflight') === true, 404);
        return $this->identity(null);
    }

    public function forExecution(): array
    {
        abort_unless(PHP_SAPI === 'cli' && config('production_plan.execution_lease') === true, 404);
        return $this->identity(null);
    }

    private function identity(?Request $request): array
    {
        abort_unless(config('production_plan.enabled') === true && app()->environment('production')
            && config('app.env') === 'production' && config('app.debug') === false
            && config('settings.hospital_site') === false
            && config('settings.scope_keys.marketplace_site') === 'marketplace'
            && config('database.default') === 'mysql', 404);
        foreach (['enabled', 'planning', 'execute_plans', 'shared_catalog', 'local_execution'] as $flag) {
            abort_unless(config('hospital_provisioning.'.$flag) === false, 409);
        }

        $pin = config('production_plan.descriptor_sha256');
        abort_unless(is_string($pin) && is_file(self::FILE) && !is_writable(self::FILE)
            && filesize(self::FILE) <= 8192, 409);
        $raw = file_get_contents(self::FILE);
        abort_unless(is_string($raw) && hash_equals($pin, hash('sha256', $raw)), 409);
        $authority = json_decode($raw, true, 3);
        abort_unless(is_array($authority) && count($authority) === count(self::FIELDS), 409);
        foreach (self::FIELDS as $field) {
            $value = $authority[$field] ?? null;
            abort_unless(is_string($value) && trim($value) !== '' && strlen($value) <= 191, 409);
            if (str_ends_with($field, '_sha256')) {
                abort_unless(preg_match('/\A[a-f0-9]{64}\z/', $value) && $value !== str_repeat('0', 64), 409);
            }
        }

        $host = $authority['central_host'];
        $label = explode('.', $authority['target_host'])[0];
        abort_unless(Str::isUuid($authority['deployment_id']) && Str::isUuid($authority['server_uuid'])
            && $authority['app_hostname'] === gethostname() && $authority['app_name'] === config('app.name')
            && $host === config('hospital_provisioning.base_domain')
            && config('app.url') === 'https://'.$host && (!$request || $request->getSchemeAndHttpHost() === config('app.url'))
            && ProvisioningPlan::validLabel($label) && $authority['target_host'] === $label.'.'.$host, 409);

        $db = DB::connection();
        abort_unless($db->getDriverName() === 'mysql' && $db->getTablePrefix() === ''
            && $db->getDatabaseName() === $authority['database']
            && preg_match('/\A[a-z][a-z0-9_]{0,63}\z/', $authority['database'])
            && preg_match('/\A[a-z][a-z0-9_]{0,63}\z/', $authority['projection_schema'])
            && $authority['database'] !== $authority['projection_schema'], 409);
        $actual = $db->selectOne('SELECT DATABASE() AS db, @@hostname AS host, @@server_uuid AS uuid', [], false);
        abort_unless($actual->db === $authority['database'] && $actual->host === $authority['mysql_hostname']
            && $actual->uuid === $authority['server_uuid'] && $authority['ledger_sha256'] === self::LEDGER, 409);
        $this->verifyMigrations();

        return $authority + ['descriptor_sha256' => $pin, 'site' => 'marketplace'];
    }

    private function verifyMigrations(): void
    {
        $manifest = database_path('migrations/production-plan/admission.sha256');
        abort_unless(is_file($manifest) && hash_file('sha256', $manifest) === self::LEDGER, 409);
        $expected = [];
        foreach (file($manifest, FILE_IGNORE_NEW_LINES) as $entry) {
            [$digest, $relative] = explode('  ', $entry);
            $file = database_path('migrations/'.$relative);
            abort_unless(is_file($file) && hash_file('sha256', $file) === $digest, 409);
            $expected[] = basename($relative, '.php');
        }
        $applied = DB::table('migrations')->useWritePdo()->pluck('migration')->all();
        sort($applied, SORT_STRING);
        sort($expected, SORT_STRING);
        abort_unless($expected === $applied && Schema::hasColumns('hospital_provisioning_runs', [
            'mode', 'tenant_instance_id', 'hospital_details', 'execution_plan', 'execution_plan_sha256',
            'idempotency_key', 'fingerprint', 'claim_hash', 'lease_until',
        ]) && Schema::hasColumns('patient_access_short_links', ['patient_id','locator_digest','encrypted_locator','revoked_at'])
            && Schema::hasColumns('patient_access_otp_challenges', ['challenge_id','patient_id','short_link_id','session_digest','phone_digest','otp_digest','failed_attempts','status','expires_at','consumed_at'])
            && Schema::hasColumns('shared_catalog_media_grants', ['tenant_id','token_sha256','revoked_at','created_at','updated_at'])
            && !Schema::hasTable('patient_shared_article_refs'), 409);
    }
}
