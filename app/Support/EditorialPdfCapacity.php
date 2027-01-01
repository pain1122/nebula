<?php

namespace App\Support;

use DomainException;

final class EditorialPdfCapacity
{
    public static function configured(): int
    {
        $value = config('editorial_pdf.max_bytes');
        if (config('editorial_pdf.enabled') !== true
            || (!is_int($value) && !(is_string($value) && ctype_digit($value)))
            || (int) $value < 1 || (int) $value > MedicalContentProtocol::EDITORIAL_PDF_MAX_BYTES) {
            throw new DomainException('Editorial PDF intake is unavailable.');
        }

        return (int) $value;
    }

    public static function socket(string $kind): string
    {
        self::configured();
        $expected = match ($kind) {
            'parser' => '/run/editorial-pdf-content/content.sock',
            'scanner' => '/run/editorial-pdf-scan/clamd.sock',
            default => throw new DomainException('Editorial PDF intake is unavailable.'),
        };
        if (config('editorial_pdf.'.$kind.'_socket') !== $expected) {
            throw new DomainException('Editorial PDF intake is unavailable.');
        }

        return $expected;
    }
}