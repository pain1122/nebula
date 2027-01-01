<?php
namespace App\Services\Provisioning;

use App\Models\HospitalProvisioningRun;
use App\Models\MarketplaceHospital;
use App\Models\TenantInstance;
use App\Models\User;
use App\Services\AuditLogger;
use App\Services\SiteLogo;
use App\Services\SiteAppearanceContract;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

final class HospitalProvisioning
{
    private const LOCALIZED = SiteAppearanceContract::LOCALIZED;
    private const LOGOS = SiteAppearanceContract::LOGOS;

    public static function enabled(): bool {
        if (config('hospital_provisioning.planning') === true) return self::planningEnabled();
        return app()->environment('local','testing') && config('hospital_provisioning.enabled') === true
            && config('settings.hospital_site') !== true;
    }

    public static function localEnabled(): bool {
        return config('hospital_provisioning.planning') !== true && self::enabled() && config('hospital_provisioning.local_execution') === true
            && config('settings.scope_keys.marketplace_site') === 'provision-dev'
            && config('database.connections.mysql.database') === 'checkupino_provision_dev';
    }

    // Exact plan-only admission; cannot enable the legacy infrastructure worker.
    public static function planningEnabled(): bool {
        if (config('hospital_provisioning.planning') !== true || config('hospital_provisioning.local_execution') === true ||
            config('hospital_provisioning.enabled') === true || config('settings.hospital_site') === true ||
            config('settings.scope_keys.marketplace_site') !== 'marketplace') return false;
        $normal = app()->environment('local') && config('database.default') === 'mysql' && DB::connection()->getDatabaseName() === 'checkupino';
        $test = app()->environment('testing') && config('database.default') === 'sqlite' && DB::connection()->getDatabaseName() === ':memory:';
        return ($normal || $test) && Schema::hasColumns('hospital_provisioning_runs',['tenant_instance_id','execution_plan','execution_plan_sha256']);
    }
    public static function mode(): string { return self::planningEnabled() ? 'plan' : (self::localEnabled() ? 'local' : 'simulation'); }
    public static function sharedDescriptor(string $tenantId): array {
        if (!preg_match('/\A[0-7][0-9a-hjkmnp-tv-z]{25}\z/',$tenantId)) throw new \RuntimeException('Invalid shared catalog owner.');
        return ['source_schema'=>'checkupino','projection_schema'=>'checkupino_catalog_public','reader'=>'cr_'.$tenantId,'media_owner'=>'marketplace'];
    }
    public static function planDigest(array $plan): string {
        $canonical=function(array $value) use (&$canonical): array {
            if (!array_is_list($value)) ksort($value,SORT_STRING);
            foreach ($value as $key=>$item) if (is_array($item)) $value[$key]=$canonical($item);
            return $value;
        };
        return hash('sha256',json_encode($canonical($plan),JSON_THROW_ON_ERROR|JSON_UNESCAPED_UNICODE));
    }
    public static function tenantPlanReserved(int $tenantId): bool {
        return Schema::hasTable('hospital_provisioning_runs') && Schema::hasColumn('hospital_provisioning_runs','tenant_instance_id') &&
            HospitalProvisioningRun::where('tenant_instance_id',$tenantId)->where('mode','plan')->exists();
    }

    public function authorize(Request $request): User {
        abort_unless(self::enabled(), 404);
        $actor = User::with('roles')->findOrFail($request->user()->id);
        abort_unless($actor->permitsAuthentication() && $actor->isRootAdmin(), 403);
        return $actor;
    }

    private function event(array $events, string $stage, string $code): array {
        $events[] = ['stage'=>$stage,'code'=>$code,'at'=>now()->toIso8601String()];
        return array_slice($events, -96);
    }

    public function create(Request $request, SiteLogo $logo): HospitalProvisioningRun {
        $actor = $this->authorize($request);
        $rules = [
            'subdomain'=>['required','string','max:63'],
            'idempotency_key'=>['required','uuid'],
            'appearance'=>['required','array:'.implode(',', SiteAppearanceContract::fields())],
            'hospital_details'=>['sometimes','array:province,city,address,contact_phone,contact_email,website_url,profile'],
            'hospital_details.province'=>['nullable','string','max:120'],
            'hospital_details.city'=>['nullable','string','max:120'],
            'hospital_details.address'=>['nullable','string','max:2000'],
            'hospital_details.contact_phone'=>['nullable','string','max:30'],
            'hospital_details.contact_email'=>['nullable','email','max:255'],
            'hospital_details.website_url'=>['nullable','url:http,https','max:2048'],
            'hospital_details.profile'=>['nullable','string','max:5000'],
            'fail_stage'=>['nullable', Rule::in(ProvisioningPlan::STAGES)],
        ];
        $mode = self::mode();
        $rules += SiteAppearanceContract::rules('appearance', true);
        if ($mode === 'plan') $rules += [
            'operator'=>['required','array:first_name,last_name,email','required_array_keys:first_name,last_name,email'],
            'operator.first_name'=>['required','string','max:120'],
            'operator.last_name'=>['required','string','max:120'],
            'operator.email'=>['required','email','max:255'],
        ];
        abort_if(array_diff(array_keys($request->all()), array_filter(array_keys($rules), fn ($key)=>!str_contains($key,'.'))), 422);
        $input = $request->validate($rules);
        if (!ProvisioningPlan::validLabel($input['subdomain'])) {
            throw ValidationException::withMessages(['subdomain'=>'Invalid or reserved subdomain.']);
        }
        $domain = $input['subdomain'].'.'.config('hospital_provisioning.base_domain');
        $appearance = [];
        foreach (self::LOCALIZED as $field) {
            $appearance[$field] = SiteAppearanceContract::localized($input['appearance'][$field]);
        }
        if ($appearance['name']['en'] === '' && $appearance['name']['fa'] === '') {
            throw ValidationException::withMessages(['appearance.name'=>'At least one name is required.']);
        }
        foreach (['accent_color','secondary_color'] as $field) {
            $appearance[$field] = strtoupper($input['appearance'][$field] ?? '');
        }
        $hospitalDetails = ['name'=>$appearance['name']['fa'] ?: $appearance['name']['en'],
            'slug'=>$input['subdomain'],'timezone'=>'Asia/Tehran','country_code'=>'IR','is_active'=>false];
        foreach (['province','city','address','contact_phone','contact_email','website_url','profile'] as $field) {
            $value = trim($input['hospital_details'][$field] ?? '');
            $hospitalDetails[$field] = $value === '' ? null : $value;
        }
        $uploads = [];
        foreach (self::LOGOS as $field=>$file) {
            $url = trim($input['appearance'][$field] ?? '');
            if ($request->hasFile($file)) {
                $bytes = $logo->normalize($request->file($file));
                $uploads[$field] = $bytes;
                $appearance[$field] = 'sha256:'.hash('sha256',$bytes);
            } else {
                if ($url !== '' && (!filter_var($url,FILTER_VALIDATE_URL) || parse_url($url,PHP_URL_SCHEME) !== 'https'
                    || parse_url($url,PHP_URL_USER) !== null || parse_url($url,PHP_URL_PASS) !== null)) {
                    throw ValidationException::withMessages(["appearance.$field"=>'An HTTPS URL without credentials is required.']);
                }
                $appearance[$field] = $url;
            }
        }
        $operator = $mode === 'plan' ? ['first_name'=>trim($input['operator']['first_name']),'last_name'=>trim($input['operator']['last_name']),'email'=>strtolower(trim($input['operator']['email']))] : null;
        if ($operator !== null && ($operator['first_name'] === '' || $operator['last_name'] === '')) throw ValidationException::withMessages(['operator'=>'Operator names cannot be blank.']);
        $fail = $input['fail_stage'] ?? null;
        if ($mode !== 'simulation' && $fail !== null) throw ValidationException::withMessages(['fail_stage'=>'Failure injection is simulation only.']);
        $key = strtolower($input['idempotency_key']);
        // Preserve matching fingerprints for old clients with no directory details.
        $fingerprintData = [$domain,$appearance,$fail];
        if (array_key_exists('hospital_details',$input)) $fingerprintData[] = $hospitalDetails;
        if ($mode === 'local') $fingerprintData[] = 'local';
        if ($mode === 'plan') $fingerprintData[] = ['mode'=>'plan','version'=>1,'operator'=>$operator];
        $fingerprint = hash('sha256',json_encode($fingerprintData, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE));
        $replay = function (HospitalProvisioningRun $run) use ($actor,$fingerprint): HospitalProvisioningRun {
            abort_unless($run->actor_id === $actor->id && hash_equals($run->fingerprint,$fingerprint),409,'Conflicting provisioning request.');
            return $run;
        };
        try {
            return DB::transaction(function () use ($request,$actor,$key,$fingerprint,$domain,$appearance,$hospitalDetails,$fail,$uploads,$logo,$replay,$mode,$operator) {
                // Recheck the actor under lock so revoked accounts cannot enqueue new work.
                $fresh = User::with('roles')->lockForUpdate()->findOrFail($actor->id);
                abort_unless($fresh->permitsAuthentication() && $fresh->isRootAdmin(),403);
                $previous = HospitalProvisioningRun::where('idempotency_key',$key)->first();
                if ($previous) return $replay($previous);
                abort_if(TenantInstance::where('domain',$domain)->exists() || HospitalProvisioningRun::where('domain',$domain)->exists(),409,'Hostname is already reserved.');
                if ($mode === 'plan') {
                    abort_unless(self::planningEnabled(),409,'Plan admission no longer available.');
                    abort_if(MarketplaceHospital::where('slug',$hospitalDetails['slug'])->exists(),409,'Hospital directory slug is already reserved.');
                }
                $run = HospitalProvisioningRun::create([
                    'actor_id'=>$fresh->id,'domain'=>$domain,'idempotency_key'=>$key,'fingerprint'=>$fingerprint,
                    'status'=>$mode === 'plan' ? 'planned' : 'queued','mode'=>$mode,'appearance'=>$appearance,'hospital_details'=>$hospitalDetails,'fail_stage'=>$fail,'stages'=>ProvisioningPlan::initialStages(),
                    'events'=>$this->event([], 'validate','request_queued'),'available_at'=>now(),
                ]);
                if ($mode === 'local') {
                    $tenant = new TenantInstance(['display_name'=>$hospitalDetails['name'],'domain'=>$domain]);
                    $tenant->forceFill(['state'=>'disabled'])->save();
                }
                if ($mode === 'plan') {
                    $hospital = new MarketplaceHospital(array_diff_key($hospitalDetails,['is_active'=>true]));
                    $hospital->forceFill(['is_active'=>false])->save();
                    $tenant = new TenantInstance(['display_name'=>$hospitalDetails['name'],'domain'=>$domain,'marketplace_hospital_id'=>$hospital->id]);
                    $tenant->forceFill(['state'=>'disabled'])->save();
                    $namespace='cp_h_'.strtolower($run->public_id);
                    $plan=['version'=>1,'installation'=>'local','run_id'=>$run->public_id,'tenant_id'=>$tenant->public_id,'hospital_id'=>$hospital->public_id,'domain'=>$domain,'namespace'=>$namespace,'database'=>$namespace,'database_user'=>$namespace,'storage'=>$namespace,'cache'=>$namespace,'operator'=>$operator,'appearance_sha256'=>self::planDigest($appearance),'hospital_details_sha256'=>self::planDigest($hospitalDetails),'request_sha256'=>$fingerprint];
                    if (config('hospital_provisioning.shared_catalog')===true) {
                        $plan['version']=2;$plan['shared_catalog']=self::sharedDescriptor($tenant->public_id);
                    }
                    $stages=$run->stages;
                    $stages['validate']=['status'=>'complete','attempts'=>1,'started_at'=>now()->toIso8601String(),'finished_at'=>now()->toIso8601String(),'code'=>'plan_reserved'];
                    $run->update(['tenant_instance_id'=>$tenant->id,'execution_plan'=>$plan,'execution_plan_sha256'=>self::planDigest($plan),'stages'=>$stages,'events'=>$this->event($run->events,'validate','plan_reserved')]);
                }
                foreach ($uploads as $field=>$bytes) $logo->store('provisioning:'.$run->public_id,$bytes);
                app(AuditLogger::class)->log(request:$request, actor:$fresh, action:$mode === 'plan' ? 'hospital.provisioning.plan.reserved' : ($mode === 'local' ? 'hospital.provisioning.local.requested' : 'hospital.provisioning.simulation.requested'), subject:$run, riskLevel:'high', before:null, after:['id'=>$run->public_id,'domain'=>$domain,'simulation'=>$mode === 'simulation','plan_sha256'=>$run->execution_plan_sha256]);
                return $run;
            },3);
        } catch (UniqueConstraintViolationException $error) {
            $previous = HospitalProvisioningRun::where('idempotency_key',$key)->first();
            if ($previous) return $replay($previous);
            abort(409,'Hostname is already reserved.');
        }
    }

    public function retry(Request $request, string $id): HospitalProvisioningRun {
        $actor = $this->authorize($request);
        return DB::transaction(function () use ($request,$actor,$id) {
            $fresh = User::with('roles')->lockForUpdate()->findOrFail($actor->id);
            abort_unless($fresh->permitsAuthentication() && $fresh->isRootAdmin(),403);
            $run = HospitalProvisioningRun::where('public_id',$id)->lockForUpdate()->firstOrFail();
            abort_unless($run->mode === 'plan' ? ($run->status === 'execution_failed' && config('hospital_provisioning.execute_plans') === true) : $run->status === 'failed',409);
            $stages = $run->stages;
            $stage = collect($stages)->search(fn ($row) => $row['status'] === 'failed');
            abort_unless(is_string($stage) && in_array($stage,ProvisioningPlan::STAGES,true) && $stages[$stage]['attempts'] < 3,409);
            $stages[$stage]['status'] = 'queued';
            $stages[$stage]['code'] = null;
            $stages[$stage]['started_at'] = $stages[$stage]['finished_at'] = null;
            $run->update(['status'=>$run->mode === 'plan' ? 'execution_queued' : 'queued','stages'=>$stages,'events'=>$this->event($run->events,$stage,'retry_requested'),'available_at'=>now(),'claim_hash'=>null,'lease_until'=>null]);
            app(AuditLogger::class)->log(request:$request,actor:$fresh,action:$run->mode === 'plan' ? 'hospital.provisioning.plan.retried' : ($run->mode === 'local' ? 'hospital.provisioning.local.retried' : 'hospital.provisioning.simulation.retried'),subject:$run,riskLevel:'high',before:null,after:['stage'=>$stage,'simulation'=>$run->mode === 'simulation']);
            return $run;
        },3);
    }

    // The durable run row is the local simulation queue. One atomic transition per tick.
    // No DB creation, shell execution, DNS, HTTP calls, deployment, or tenant mutation.
    public function tick(): bool {
        if (!self::enabled() || config("hospital_provisioning.planning") === true) return false;
        return DB::transaction(function () {
            $run = HospitalProvisioningRun::where('mode','simulation')->whereIn('status',['queued','running'])->where('available_at','<=',now())
                ->orderBy('available_at')->orderBy('id')->lockForUpdate()->first();
            if (!$run) return false;
            $stages = $run->stages;
            $events = $run->events;
            $running = collect($stages)->search(fn ($row) => $row['status'] === 'running');
            if (is_string($running)) {
                if ($run->fail_stage === $running && $stages[$running]['attempts'] === 1) {
                    $stages[$running]['status'] = 'failed';
                    $code = 'simulated_failure';
                    $status = 'failed';
                } else {
                    $stages[$running]['status'] = 'complete';
                    $code = 'simulated_complete';
                    $status = collect(ProvisioningPlan::STAGES)->every(fn ($stage) => ($stages[$stage]['status'] ?? null) === 'complete') ? 'simulated_complete' : 'queued';
                }
                $stages[$running]['finished_at'] = now()->toIso8601String();
                $stages[$running]['code'] = $code;
                $events = $this->event($events,$running,$code);
            } else {
                $stage = ProvisioningPlan::nextStage($stages);
                if ($stage === null) {
                    $run->update(['status'=>'failed','events'=>$this->event($events,'validate','invalid_state')]);
                    return true;
                }
                $stages[$stage]['status'] = 'running';
                $stages[$stage]['attempts']++;
                $stages[$stage]['started_at'] = now()->toIso8601String();
                $stages[$stage]['finished_at'] = null;
                $events = $this->event($events,$stage,'simulated_started');
                $status = 'running';
            }
            $run->update(['status'=>$status,'stages'=>$stages,'events'=>$events,'available_at'=>now()->addSeconds(2)]);
            return true;
        },3);
    }

    public function project(HospitalProvisioningRun $run): array {
        return ['id'=>$run->public_id,'domain'=>$run->domain,'name'=>$run->appearance['name'],'mode'=>$run->mode ?? 'simulation','local_url'=>$run->local_url,
            'status'=>$run->status,'plan_sha256'=>$run->execution_plan_sha256,'stages'=>$run->stages,'created_at'=>$run->created_at->toIso8601String(),
            'updated_at'=>$run->updated_at->toIso8601String()];
    }
}
