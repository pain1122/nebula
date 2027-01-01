<?php

namespace App\Services\Provisioning;

use App\Models\HospitalProvisioningRun as Run;
use App\Models\MarketplaceHospital;
use App\Models\TenantInstance;
use App\Models\User;
use App\Services\AuditLogger;
use App\Services\SiteAppearanceContract as Appearance;
use App\Services\SiteLogo;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

final class ProductionReservation
{
    public const MODE = 'production_plan';
    private const DETAILS = [
        'province' => 'string|max:120', 'city' => 'string|max:120', 'address' => 'string|max:2000',
        'contact_phone' => 'string|max:30', 'contact_email' => 'email|max:255',
        'website_url' => 'url:https|max:2048', 'profile' => 'string|max:5000',
    ];

    public function __construct(private ProductionAuthority $authority, private SiteLogo $logos) {}

    public static function protects(int $tenantId): bool
    {
        return Schema::hasColumn('hospital_provisioning_runs', 'tenant_instance_id')
            && Run::where('tenant_instance_id', $tenantId)->where('mode', self::MODE)->exists();
    }

    public function reserve(Request $request): Run
    {
        $approved = $this->authority->verify($request);
        $user = $request->user();
        abort_unless($user instanceof User && $user->permitsAuthentication() && $user->isRootAdmin(), 403);
        $this->recent($request);
        [$key, $appearance, $details, $operator, $uploads] = $this->payload($request, $approved);

        try {
            return DB::transaction(function () use ($request, $user, $approved, $key, $appearance, $details, $operator, $uploads) {
                $actor = User::lockForUpdate()->find($user->id);
                abort_unless($actor && $actor->public_id === $user->public_id && $actor->permitsAuthentication()
                    && $actor->roles()->where('name', 'root-admin')->where('guard_name', 'sanctum')->lockForUpdate()->first(), 403);
                $this->recent($request);
                abort_unless($approved === $this->authority->verify($request), 409);

                $domain = $approved['target_host'];
                $intent = [
                    'installation' => 'production', 'version' => 3, 'authority' => $approved,
                    'actor' => $actor->public_id, 'operator' => $operator, 'domain' => $domain,
                    'idempotency_key' => $key, 'appearance_sha256' => HospitalProvisioning::planDigest($appearance),
                    'hospital_details_sha256' => HospitalProvisioning::planDigest($details),
                ];
                $fingerprint = HospitalProvisioning::planDigest($intent);
                $run = Run::where('idempotency_key', $key)->lockForUpdate()->first();
                if ($run) {
                    abort_unless($run->claim_hash === null && $run->lease_until === null, 409);
                    $this->assertLockedOwner($run, $actor, $intent);
                    return $run;
                }

                abort_if(TenantInstance::where('domain', $domain)->exists() || Run::where('domain', $domain)->exists()
                    || MarketplaceHospital::where('slug', $details['slug'])->exists(), 409);
                $hospital = new MarketplaceHospital();
                $hospital->forceFill($details)->save();
                $tenant = new TenantInstance(['domain' => $domain, 'display_name' => $details['name'],
                    'marketplace_hospital_id' => $hospital->id]);
                $tenant->forceFill(['state' => 'disabled'])->save();
                $run = Run::create([
                    'actor_id' => $actor->id, 'tenant_instance_id' => $tenant->id, 'mode' => self::MODE,
                    'status' => 'reserved', 'idempotency_key' => $key, 'fingerprint' => $fingerprint,
                    'domain' => $domain, 'appearance' => $appearance, 'hospital_details' => $details,
                    'stages' => [], 'events' => [['code' => 'production_reserved', 'at' => now()->toIso8601String()]],
                    'available_at' => now(),
                ]);
                $plan = $this->plan($intent, $run, $tenant, $hospital);
                $run->update(['execution_plan' => $plan, 'execution_plan_sha256' => HospitalProvisioning::planDigest($plan)]);
                app(AuditLogger::class)->log(request: $request, actor: $actor, action: 'hospital.production.reserved',
                    subject: $run, riskLevel: 'high', before: null,
                    after: ['id' => $run->public_id, 'domain' => $domain, 'plan_sha256' => $run->execution_plan_sha256]);
                foreach ($uploads as $bytes) {
                    $this->logos->store('provisioning:'.$run->public_id, $bytes);
                }
                return $run;
            }, 3);
        } catch (UniqueConstraintViolationException) {
            abort(409, 'Reservation conflict.');
        }
    }

    /** Caller holds the requester and run locks. Recompute the plan and lock both disabled owners. */
    public function assertLockedOwner(Run $run, User $actor, array $intent): void
    {
        abort_unless($run->mode === self::MODE && $run->status === 'reserved'
            && $run->actor_id === $actor->id && $run->domain === $intent['domain']
            && $run->local_url === null
            && $run->fail_stage === null && $run->stages === []
            && hash_equals($run->fingerprint, HospitalProvisioning::planDigest($intent))
            && is_array($run->appearance) && HospitalProvisioning::planDigest($run->appearance) === $intent['appearance_sha256']
            && is_array($run->hospital_details)
            && HospitalProvisioning::planDigest($run->hospital_details) === $intent['hospital_details_sha256'], 409);
        $tenant = TenantInstance::lockForUpdate()->find($run->tenant_instance_id);
        $hospital = $tenant ? MarketplaceHospital::lockForUpdate()->find($tenant->marketplace_hospital_id) : null;
        abort_unless($hospital && $tenant->state === 'disabled' && $tenant->domain === $intent['domain']
            && $tenant->display_name === $run->hospital_details['name'] && $hospital->archived_at === null
            && HospitalProvisioning::planDigest($hospital->only(array_keys($run->hospital_details))) === $intent['hospital_details_sha256'], 409);
        $expected = HospitalProvisioning::planDigest($this->plan($intent, $run, $tenant, $hospital));
        abort_unless(is_array($run->execution_plan) && $run->execution_plan_sha256 === $expected
            && HospitalProvisioning::planDigest($run->execution_plan) === $expected, 409);
    }

    private function recent(Request $request): void
    {
        $time = $request->hasSession() ? (int) $request->session()->get('auth.password_confirmed_at') : 0;
        $ttl = (int) config('auth.high_authority_password_timeout');
        abort_unless($ttl > 0 && $time > 0 && $time <= time() && $time + $ttl >= time(), 423);
    }

    private function plan(array $intent, Run $run, TenantInstance $tenant, MarketplaceHospital $hospital): array
    {
        $hash = hash('sha256', 'production:v3:'.$run->public_id.':'.$tenant->public_id);
        $ns = 'hp_'.substr($hash, 0, 28);
        abort_if(in_array($ns, [$intent['authority']['database'], $intent['authority']['projection_schema']], true), 409);
        return $intent + [
            'run_id' => $run->public_id, 'tenant_id' => $tenant->public_id, 'hospital_id' => $hospital->public_id,
            'request_sha256' => $run->fingerprint, 'namespace' => $ns, 'database' => $ns, 'database_user' => $ns,
            'storage' => $ns.'_storage', 'cache' => $ns.'_redis', 'app_key_slot' => $ns.'_app',
            'catalog_reader' => 'cr_'.substr($hash, 0, 28), 'media_grant_slot' => $ns.'_media',
        ];
    }

    private function payload(Request $request, array $approved): array
    {
        $rules = [
            'idempotency_key' => 'required|uuid', 'subdomain' => 'required|string|max:63',
            'operator_confirmed' => 'required|accepted',
            'operator' => 'required|array:first_name,last_name,email',
            'operator.first_name' => 'required|string|max:120', 'operator.last_name' => 'required|string|max:120',
            'operator.email' => 'required|email|max:255',
            'appearance' => 'required|array:'.implode(',', Appearance::fields()),
            'hospital_details' => 'sometimes|array:'.implode(',', array_keys(self::DETAILS)),
        ] + Appearance::rules('appearance', true);
        foreach (self::DETAILS as $field => $rule) {
            $rules['hospital_details.'.$field] = 'nullable|'.$rule;
        }
        abort_if($request->query->count() || array_diff(array_keys($request->all()),
            array_filter(array_keys($rules), fn ($key) => !str_contains($key, '.'))), 422);
        $data = $request->validate($rules);
        $label = $data['subdomain'];
        abort_unless(ProvisioningPlan::validLabel($label)
            && $label.'.'.config('hospital_provisioning.base_domain') === $approved['target_host'], 422);
        $operator = array_map('trim', $data['operator']);
        $operator['email'] = strtolower($operator['email']);
        abort_unless(hash_equals($approved['operator_email_sha256'], hash('sha256', $operator['email'])), 422);

        $appearance = $uploads = [];
        foreach (Appearance::LOCALIZED as $field) {
            $appearance[$field] = Appearance::localized($data['appearance'][$field]);
        }
        foreach (Appearance::COLORS as $field) {
            $appearance[$field] = strtoupper($data['appearance'][$field] ?? '');
        }
        foreach (Appearance::LOGOS as $field => $file) {
            // A production reservation accepts normalized local uploads only.
            abort_if(trim($data['appearance'][$field] ?? '') !== '', 422);
            $appearance[$field] = '';
            if ($request->hasFile($file)) {
                $bytes = $this->logos->normalize($request->file($file));
                $appearance[$field] = 'sha256:'.hash('sha256', $bytes);
                $uploads[] = $bytes;
            }
        }
        $name = $appearance['name']['fa'] ?: $appearance['name']['en'];
        abort_if($name === '', 422);
        $details = ['name' => $name, 'slug' => $label, 'timezone' => 'Asia/Tehran', 'country_code' => 'IR', 'is_active' => false];
        foreach (array_keys(self::DETAILS) as $field) {
            $value = trim($data['hospital_details'][$field] ?? '');
            $details[$field] = $value === '' ? null : $value;
        }
        return [strtolower($data['idempotency_key']), $appearance, $details, $operator, $uploads];
    }
}
