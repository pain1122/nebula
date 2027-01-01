<?php

namespace App\Services\Provisioning;

final class ProvisioningPlan
{
    public const STAGES = ['validate', 'database', 'storage', 'application', 'defaults', 'shared_content', 'routing', 'verify'];

    private const RESERVED_LABELS = [
        'www',
        'api',
        'admin',
        'root',
        'main',
        'mail',
        'smtp',
        'ftp',
        'dev',
        'staging',
        'localhost',
        'checkupino',
        'panel',
        'auth',
        'ns1',
        'ns2',
    ];

    public static function validLabel(string $label): bool
    {
        $length = strlen($label);

        if ($length < 1 || $length > 63) {
            return false;
        }

        if (str_starts_with($label, 'xn--')) {
            return false;
        }

        if (in_array($label, self::RESERVED_LABELS, true)) {
            return false;
        }

        if (preg_match('/\A[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\z/', $label) !== 1) {
            return false;
        }

        return true;
    }

    public static function initialStages(): array
    {
        $stages = [];

        foreach (self::STAGES as $stage) {
            $stages[$stage] = [
                'status' => 'queued',
                'attempts' => 0,
                'started_at' => null,
                'finished_at' => null,
                'code' => null,
            ];
        }

        return $stages;
    }

    public static function nextStage(array $stages): ?string
    {
        foreach (self::STAGES as $stage) {
            if (!array_key_exists($stage, $stages)) {
                return null;
            }

            $entry = $stages[$stage];

            if (!is_array($entry) || !array_key_exists('status', $entry) || !is_string($entry['status'])) {
                return null;
            }

            if ($entry['status'] === 'complete') {
                continue;
            }

            if ($entry['status'] === 'queued') {
                return $stage;
            }

            return null;
        }

        return null;
    }
}
