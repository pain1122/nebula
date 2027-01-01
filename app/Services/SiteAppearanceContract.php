<?php

namespace App\Services;

/** Shared shape for initial provisioning and subsequent site-owned edits. */
final class SiteAppearanceContract
{
    public const LOCALIZED = ['name', 'slogan', 'login_intro', 'patient_welcome', 'footer', 'notice'];
    public const COPY = ['login_intro', 'patient_welcome', 'footer'];
    public const LOGOS = ['logo_url' => 'logo', 'logo_dark_url' => 'logo_dark', 'icon_url' => 'icon'];
    public const COLORS = ['accent_color', 'secondary_color'];

    public static function fields(): array
    {
        return [...self::LOCALIZED, ...array_keys(self::LOGOS), ...self::COLORS];
    }

    public static function rules(string $prefix, bool $initial): array
    {
        $rules = [];
        foreach (self::LOCALIZED as $field) {
            $rules["$prefix.$field"] = [...(!$initial && in_array($field, self::COPY, true) ? ['sometimes'] : []), 'required', 'array:en,fa,ar', 'required_array_keys:en,fa'];
            foreach (['en', 'fa', 'ar'] as $locale) {
                $rules["$prefix.$field.$locale"] = ['nullable', 'string', 'max:'.($field === 'name' ? 120 : ($field === 'notice' ? 1200 : 240))];
            }
        }
        foreach (self::LOGOS as $field => $file) {
            $rules["$prefix.$field"] = ['nullable', 'string', 'max:2048'];
            $rules[$file] = ['sometimes', 'required', 'file', 'mimes:png,jpg,jpeg', 'max:2048', 'dimensions:min_width=1,min_height=1,max_width=1200,max_height=1200'];
        }
        foreach (self::COLORS as $field) $rules["$prefix.$field"] = ['nullable', 'regex:/\\A#[0-9a-fA-F]{6}\\z/'];
        return $rules;
    }

    public static function localized(array $value): array
    {
        $result = ['en' => trim($value['en'] ?? ''), 'fa' => trim($value['fa'] ?? '')];
        $ar = trim($value['ar'] ?? '');
        // Preserve the exact legacy shape/fingerprints when Arabic is absent or empty.
        if ($ar !== '') $result['ar'] = $ar;
        return $result;
    }
}
