<?php

namespace App\Http\Controllers\Api;

use App\Enums\UserRole;
use App\Models\SettingDefinition;
use App\Models\SettingValue;
use App\Services\AuditLogger;
use App\Services\SiteLogo;
use App\Services\SiteAppearanceContract;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpFoundation\StreamedResponse;

final class SiteAppearanceController
{
    private const KEY = 'site.appearance';

    private const LOGO_FIELDS = SiteAppearanceContract::LOGOS;
    private const COPY_FIELDS = SiteAppearanceContract::COPY;
    private const DEFAULTS = [
        'name' => ['en' => '', 'fa' => ''],
        'slogan' => ['en' => '', 'fa' => ''],
        'logo_url' => '',
        'logo_dark_url' => '',
        'icon_url' => '',
        'login_intro' => ['en' => '', 'fa' => ''],
        'patient_welcome' => ['en' => '', 'fa' => ''],
        'footer' => ['en' => '', 'fa' => ''],
        'accent_color' => '',
        'secondary_color' => '',
        'notice' => ['en' => '', 'fa' => ''],
    ];

    /** The same public owner-scoped projection is used by both transport paths. */
    private function publicAppearance(): array
    {
        $settings = $this->settings($this->row());
        unset($settings['notice']);

        return $settings + ['hospital_site' => config('settings.hospital_site') === true]
            + (app(\App\Services\Content\ArticleSourceIdentity::class)->enabled() ? ['shared_catalog_mode' => app(\App\Services\Content\SharedCatalogMode::class)->read()] : []);
    }

    public function show(): JsonResponse
    {
        return $this->response($this->publicAppearance());
    }

    /** Inert, escaped HTML-head fragment for the same-origin gateway's internal include.
     * No user/session/catalog content, credentials or caller-selected tenant are included. */
    public function bootstrap(): \Illuminate\Http\Response
    {
        $appearance = $this->publicAppearance();
        $hospital = $appearance['hospital_site'];
        $name = $appearance['name']['fa'] ?: ($appearance['name']['en'] ?: ($appearance['name']['ar'] ?? ''));
        abort_if($hospital && trim($name) === '', 503);
        $name = $name ?: 'Checkupino';
        $candidate = $appearance['icon_url'] ?: $appearance['logo_url'];
        $validIcon = preg_match('/\A\/api\/site-appearance\/logo\/[a-f0-9]{64}\z/', $candidate)
            || (filter_var($candidate, FILTER_VALIDATE_URL) && strtolower((string) parse_url($candidate, PHP_URL_SCHEME)) === 'https'
                && parse_url($candidate, PHP_URL_USER) === null && parse_url($candidate, PHP_URL_PASS) === null);
        $icon = $validIcon ? $candidate : ($hospital ? 'data:,' : '/favicon.ico');
        $color = preg_match('/\A#[a-f0-9]{6}\z/i', $appearance['accent_color']) ? $appearance['accent_color'] : ($hospital ? '#475569' : '#000000');
        // HEX escaping neutralizes HTML/script terminators, SSI directives and attribute injection.
        $json = json_encode(['data' => $appearance], JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
        $html = '<link rel="icon" href="'.e($icon).'"><meta name="theme-color" content="'.e($color).'"><meta name="description" content="'.e($name).'"><title>'.e($name).'</title>'
            .'<script id="checkupino-site-bootstrap" type="application/json">'.$json.'</script>';

        return response($html, 200, [
            'Content-Type' => 'text/html; charset=UTF-8',
            'Cache-Control' => 'private, no-store, max-age=0',
            'X-Content-Type-Options' => 'nosniff',
            'Content-Security-Policy' => "default-src 'none'; sandbox",
        ]);
    }
    public function notice(): JsonResponse
    {
        return $this->response($this->settings($this->row())['notice']);
    }

    public function edit(Request $request): JsonResponse
    {
        $this->authorizeEditor($request);

        return $this->response($this->editable($this->row()));
    }

    public function logo(string $digest, SiteLogo $logo): StreamedResponse
    {
        $settings = $this->settings($this->row());
        abort_unless(in_array(SiteLogo::PREFIX.$digest, array_intersect_key($settings, self::LOGO_FIELDS), true), 404);
        $disk = Storage::disk('local');
        $path = $logo->path($this->scope(), $digest);
        abort_unless($disk->exists($path), 404);

        return $disk->response($path, 'logo.png', [
            'Content-Type' => 'image/png',
            'Cache-Control' => 'no-cache',
            'X-Content-Type-Options' => 'nosniff',
        ]);
    }

    public function update(Request $request, AuditLogger $audit, SiteLogo $logo): JsonResponse
    {
        $this->authorizeEditor($request);
        $input = $request->validate([
            'revision' => ['required', 'regex:/\A[a-f0-9]{64}\z/'],
            'settings' => ['required', 'array:'.implode(',', SiteAppearanceContract::fields()), 'required_array_keys:name,slogan,logo_url,accent_color,notice'],
            ...SiteAppearanceContract::rules('settings', false),
        ]);
        $value = $this->normalize($input['settings']);
        $uploadedLogos = [];
        foreach (self::LOGO_FIELDS as $field => $file) {
            if ($request->hasFile($file)) {
                $uploadedLogos[$field] = $logo->normalize($request->file($file));
            }
        }

        $saved = DB::transaction(function () use ($audit, $input, $logo, $request, $uploadedLogos, $value): array {
            $definition = SettingDefinition::query()->firstOrCreate(['key' => self::KEY], [
                'group' => 'site',
                'value_type' => 'array',
                'default_value' => self::DEFAULTS,
                'sensitivity' => 'internal',
                'allowed_scopes' => ['site'],
            ]);
            // Serialize the initial write as well as subsequent changes.
            SettingDefinition::query()->whereKey($definition->id)->lockForUpdate()->firstOrFail();
            $row = $this->row($definition->id);
            $current = $this->editable($row);
            abort_unless(hash_equals($current['revision'], $input['revision']), 409, 'Site appearance has changed. Reload and try again.');
            // Older clients omit the optional fields; keep their existing values.
            foreach (['secondary_color', 'logo_dark_url', 'icon_url', ...self::COPY_FIELDS] as $field) {
                if (! array_key_exists($field, $input['settings'])) {
                    $value[$field] = $current['settings'][$field];
                }
            }
            foreach (SiteAppearanceContract::LOCALIZED as $field) {
                // Older editors omit Arabic: retain it. Explicit empty Arabic deliberately clears it.
                if (!array_key_exists('ar', $input['settings'][$field] ?? []) && isset($current['settings'][$field]['ar'])) {
                    $value[$field]['ar'] = $current['settings'][$field]['ar'];
                }
            }
            foreach (self::LOGO_FIELDS as $field => $file) {
                if (isset($uploadedLogos[$field])) {
                    $value[$field] = $logo->store($this->scope(), $uploadedLogos[$field]);
                } elseif ($value[$field] !== '' && $value[$field] !== $current['settings'][$field]) {
                    $url = $value[$field];
                    if (! filter_var($url, FILTER_VALIDATE_URL) || strtolower((string) parse_url($url, PHP_URL_SCHEME)) !== 'https'
                        || parse_url($url, PHP_URL_USER) !== null || parse_url($url, PHP_URL_PASS) !== null) {
                        throw ValidationException::withMessages(['settings.'.$field => 'The logo URL must be an HTTPS image URL.']);
                    }
                }
            }
            if ($current['settings'] === $value) {
                return $current;
            }

            $row ??= new SettingValue([
                'setting_definition_id' => $definition->id,
                'scope_type' => 'site',
                'scope_key' => $this->scope(),
            ]);
            $row->value = $value;
            $row->updated_by = $request->user()->id;
            $row->save();
            $audit->log($request, $request->user(), 'settings.site.appearance.updated', $row, 'medium',
                null, ['changed_fields' => array_keys(array_filter($value, fn ($item, $key) => $item !== $current['settings'][$key], ARRAY_FILTER_USE_BOTH))]);

            return $this->editable($row);
        }, 3);

        return $this->response($saved);
    }

    private function scope(): string
    {
        $site = config('settings.scope_keys.marketplace_site');
        abort_unless(is_string($site) && $site !== '' && strlen($site) <= 191, 503);

        return $site;
    }

    private function authorizeEditor(Request $request): void
    {
        $role = config('settings.hospital_site') === true ? UserRole::Admin : UserRole::RootAdmin;
        abort_unless($request->user()->hasRole($role->value), 403);
    }

    private function row(?int $definitionId = null): ?SettingValue
    {
        return SettingValue::query()
            ->where('setting_definition_id', $definitionId ?? SettingDefinition::query()->select('id')->where('key', self::KEY))
            ->where('scope_type', 'site')->where('scope_key', $this->scope())
            ->when($definitionId !== null, fn ($query) => $query->lockForUpdate())->first();
    }

    private function settings(?SettingValue $row): array
    {
        return $this->normalize($row?->value ?? []);
    }

    private function normalize(array $value): array
    {
        $result = self::DEFAULTS;
        foreach (SiteAppearanceContract::LOCALIZED as $field) {
            $result[$field] = SiteAppearanceContract::localized($value[$field] ?? []);
        }
        foreach (self::LOGO_FIELDS as $field => $file) {
            $result[$field] = trim($value[$field] ?? '');
        }
        $result['accent_color'] = strtoupper($value['accent_color'] ?? '');
        $result['secondary_color'] = strtoupper($value['secondary_color'] ?? '');

        return $result;
    }

    private function editable(?SettingValue $row): array
    {
        $settings = $this->settings($row);

        return ['settings' => $settings, 'revision' => hash('sha256', json_encode($settings, JSON_THROW_ON_ERROR))];
    }

    private function response(array $data): JsonResponse
    {
        return response()->json(['data' => $data])->header('Cache-Control', 'no-store');
    }
}
