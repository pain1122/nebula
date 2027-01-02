<?php

namespace App\Support;

use DateTimeImmutable;
use DateTimeZone;

final class MedicalScannerPolicy
{
    public const CURRENT_ENGINE = '1.5.5';

    public const MAX_DEFINITION_AGE_SECONDS = 172800;

    public const MAX_FUTURE_SKEW_SECONDS = 300;

    public static function currentEngine(mixed $engine): bool
    {
        return $engine === self::CURRENT_ENGINE;
    }

    public static function historicalEngine(mixed $engine): bool
    {
        return in_array($engine, ['1.5.4', self::CURRENT_ENGINE], true);
    }

    public static function freshAge(int $now, int $updated): bool
    {
        $age = $now - $updated;

        return $age >= -self::MAX_FUTURE_SKEW_SECONDS && $age <= self::MAX_DEFINITION_AGE_SECONDS;
    }

    /** @return array{string, string, string}|null */
    public static function currentObservation(string $response, int $now): ?array
    {
        if (! preg_match('/\AClamAV ([0-9]+\.[0-9]+\.[0-9]+)\/([1-9][0-9]*)\/((?:Sun|Mon|Tue|Wed|Thu|Fri|Sat) (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) {1,2}(?:[1-9]|[12][0-9]|3[01]) [0-9]{2}:[0-9]{2}:[0-9]{2} [0-9]{4})\z/D', $response, $matches)
            || ! self::currentEngine($matches[1])) {
            return null;
        }

        $normalized = preg_replace('/ +/', ' ', $matches[3]);
        $updated = DateTimeImmutable::createFromFormat('!D M j H:i:s Y', $normalized, new DateTimeZone('UTC'));
        if ($updated === false || $updated->format('D M j H:i:s Y') !== $normalized
            || ! self::freshAge($now, $updated->getTimestamp())) {
            return null;
        }

        return [$matches[1], $matches[2], $updated->format(DATE_ATOM)];
    }
}
