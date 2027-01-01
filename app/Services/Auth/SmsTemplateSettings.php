<?php

namespace App\Services\Auth;

use App\Enums\SmsTemplatePurpose;
use App\Enums\UserRole;
use App\Models\SettingDefinition;
use App\Models\SettingValue;
use App\Models\User;
use App\Services\AuditLogger;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;
use RuntimeException;
use Throwable;

final class SmsTemplateSettings
{
    public const KEY = 'sms.templates';
    private const ACTION = 'settings.site.sms_templates.updated';
    public const MAX_PATTERN_ID = 2147483647;

    private function scope(): string
    {
        $site = config('settings.scope_keys.marketplace_site');
        $hospital = config('settings.hospital_site');
        abort_unless(is_bool($hospital) && is_string($site) && preg_match('/\A[A-Za-z0-9._-]{1,191}\z/', $site) === 1
            && (!$hospital || $site !== config('settings.scope_keys.marketplace_platform')), 503, 'SMS templates unavailable.');

        return $site;
    }

    public function actor(User $user, bool $lock = false): User
    {
        $query = User::whereKey($user->id);
        $actor = ($lock ? $query->lockForUpdate() : $query)->firstOrFail();
        if ($lock) {
            DB::table('model_has_roles')->where('model_type', User::class)->where('model_id', $actor->id)
                ->orderBy('role_id')->lockForUpdate()->get();
        }
        $roles = $actor->roles();
        $actor->setRelation('roles', $lock ? $roles->lockForUpdate()->get() : $roles->get());
        $role = config('settings.hospital_site') === true ? UserRole::Admin : UserRole::RootAdmin;
        abort_unless($actor->permitsAuthentication() && $actor->hasRole($role->value), 403);

        return $actor;
    }

    private function definition(bool $lock = false): ?SettingDefinition
    {
        $query = SettingDefinition::where('key', self::KEY);
        $definition = ($lock ? $query->lockForUpdate() : $query)->first();
        if ($definition !== null) {
            abort_unless($definition->group === 'sms' && $definition->value_type === 'array'
                && $definition->sensitivity === 'internal' && $definition->allowed_scopes === ['site']
                && $definition->default_value === [], 503, 'SMS templates unavailable.');
        }

        return $definition;
    }

    private function row(?SettingDefinition $definition, string $scope, bool $lock = false): ?SettingValue
    {
        if ($definition === null) return null;
        $query = SettingValue::where('setting_definition_id', $definition->id)->where('scope_type', 'site')
            ->where('scope_key', $scope);

        return ($lock ? $query->lockForUpdate() : $query)->first();
    }

    public static function validPattern(mixed $value): bool
    {
        return $value === null || (is_int($value) && $value >= 1 && $value <= self::MAX_PATTERN_ID);
    }

    /** Exact native integer or a canonical decimal runtime environment value. No coercion. */
    private function legacyPattern(SmsTemplatePurpose $purpose, string $scope): ?int
    {
        if ($purpose !== SmsTemplatePurpose::PatientOtp || config('settings.hospital_site') !== false
            || $scope !== 'marketplace' || $scope !== config('settings.scope_keys.marketplace_platform')) return null;
        $value = config('auth.patient_access.fara_payamak.body_id');
        if (is_string($value) && preg_match('/\A[1-9][0-9]{0,9}\z/', $value)) {
            if (strlen($value) === 10 && strcmp($value, (string) self::MAX_PATTERN_ID) > 0) return null;
            $value = (int) $value;
        }

        return self::validPattern($value) ? $value : null;
    }

    /** Missing per-purpose entries (for future code registrations) are unset, never inherited. */
    private function decode(?SettingValue $row): array
    {
        if ($row === null) return [];
        abort_unless($row->getRawOriginal('secret_reference') === null, 503, 'SMS templates unavailable.');
        try {
            $data = json_decode($row->getRawOriginal('value'), true, flags: JSON_THROW_ON_ERROR);
        } catch (Throwable) {
            abort(503, 'SMS templates unavailable.');
        }
        abort_unless(is_array($data) && !array_is_list($data), 503, 'SMS templates unavailable.');
        $used = [];
        foreach ($data as $purpose => $value) {
            abort_unless(is_string($purpose) && SmsTemplatePurpose::tryFrom($purpose) !== null && self::validPattern($value), 503, 'SMS templates unavailable.');
            if ($value !== null) {
                abort_if(isset($used[$value]), 503, 'SMS templates unavailable.');
                $used[$value] = true;
            }
        }

        return $data;
    }

    private function snapshot(?SettingValue $row, string $scope): array
    {
        $stored = $this->decode($row);
        $patterns = [];
        foreach (SmsTemplatePurpose::cases() as $purpose) {
            $has = array_key_exists($purpose->value, $stored);
            $legacy = $row === null ? $this->legacyPattern($purpose, $scope) : null;
            $patterns[] = ['purpose' => $purpose->value, 'pattern_id' => $has ? $stored[$purpose->value] : $legacy,
                'source' => $has ? 'site' : ($legacy !== null ? 'legacy_environment' : 'unset')];
        }
        // Prevent an old revision from becoming valid after changes and restoration of the same ID.
        $sequence = $row === null ? null : DB::table('audit_events')->where('action', self::ACTION)
            ->where('subject_type', SettingValue::class)->where('subject_id', $row->id)->max('id');

        return ['patterns' => $patterns, 'binding' => [$scope, $row?->id, $stored, $patterns, $sequence]];
    }

    private function editable(User $actor, array $snapshot): array
    {
        return ['patterns' => $snapshot['patterns'], 'revision' => hash_hmac('sha256',
            json_encode([$actor->id, $actor->roles->pluck('name')->sort()->values()->all(), $snapshot['binding']], JSON_THROW_ON_ERROR),
            (string) config('app.key'))];
    }

    public function read(User $user): array
    {
        $actor = $this->actor($user);
        $scope = $this->scope();

        return $this->editable($actor, $this->snapshot($this->row($this->definition(), $scope), $scope));
    }

    /** Runtime resolution deliberately has no client-supplied scope, no global fallback and no send side effect. */
    public function requiredPattern(SmsTemplatePurpose $purpose): int
    {
        try {
            $scope = $this->scope();
            $row = $this->row($this->definition(), $scope);
            $stored = $this->decode($row);
            $id = $row === null ? $this->legacyPattern($purpose, $scope) : ($stored[$purpose->value] ?? null);
            if ($id === null) throw new RuntimeException();
            return $id;
        } catch (Throwable) {
            throw new RuntimeException('SMS service is not configured.');
        }
    }

    private function validate(Request $request): array
    {
        abort_if(array_diff(array_keys($request->all()), ['revision', 'patterns', 'confirmed']), 422);
        $data = $request->validate([
            'revision' => ['required', 'regex:/\A[a-f0-9]{64}\z/'],
            'confirmed' => ['required', 'accepted'],
            'patterns' => ['required', 'array', 'list', 'size:'.count(SmsTemplatePurpose::cases())],
            'patterns.*' => ['required', 'array:purpose,pattern_id', 'required_array_keys:purpose,pattern_id'],
            'patterns.*.purpose' => ['required', 'string', 'distinct:strict', \Illuminate\Validation\Rule::enum(SmsTemplatePurpose::class)],
            'patterns.*.pattern_id' => ['present', 'nullable'],
        ]);
        if ($data['confirmed'] !== true) {
            throw ValidationException::withMessages(['confirmed' => 'Explicit confirmation is required.']);
        }
        $values = [];
        $used = [];
        foreach ($data['patterns'] as $row) {
            $id = $row['pattern_id'];
            if (!self::validPattern($id) || ($id !== null && isset($used[$id]))) {
                throw ValidationException::withMessages(['patterns' => 'Pattern IDs must be unique positive 32-bit integers or null.']);
            }
            if ($id !== null) $used[$id] = true;
            $values[$row['purpose']] = $id;
        }
        $ordered = [];
        foreach (SmsTemplatePurpose::cases() as $purpose) {
            if (!array_key_exists($purpose->value, $values)) {
                throw ValidationException::withMessages(['patterns' => 'Every supported purpose must be supplied exactly once.']);
            }
            $ordered[$purpose->value] = $values[$purpose->value];
        }

        return [$data['revision'], $ordered];
    }

    public function update(Request $request): array
    {
        $this->actor($request->user());
        $scope = $this->scope();
        [$revision, $values] = $this->validate($request);

        return DB::transaction(function () use ($request, $scope, $values, $revision): array {
            $actor = $this->actor($request->user(), true);
            // A single unique definition locks initial creation and later writes.
            SettingDefinition::firstOrCreate(['key' => self::KEY], [
                'group' => 'sms', 'value_type' => 'array', 'default_value' => [], 'sensitivity' => 'internal',
                'allowed_scopes' => ['site'],
            ]);
            $definition = $this->definition(true);
            $row = $this->row($definition, $scope, true);
            $current = $this->editable($actor, $this->snapshot($row, $scope));
            abort_unless(hash_equals($current['revision'], $revision), 409, 'SMS templates changed. Reload and review.');
            $previous = $this->decode($row);
            if ($row !== null && $previous === $values) return $current;
            $row ??= new SettingValue(['setting_definition_id' => $definition->id, 'scope_type' => 'site', 'scope_key' => $scope]);
            $row->value = $values;
            $row->updated_by = $actor->id;
            $row->save();
            $changed = [];
            foreach ($values as $purpose => $id) {
                if (!array_key_exists($purpose, $previous) || $previous[$purpose] !== $id) $changed[] = $purpose;
            }
            app(AuditLogger::class)->log($request, $actor, self::ACTION, $row, 'high', null, ['changed_purposes' => $changed]);

            return $this->editable($actor, $this->snapshot($row->fresh(), $scope));
        }, 3);
    }
}
