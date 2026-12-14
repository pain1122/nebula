<?php

namespace App\Services\Content;

use InvalidArgumentException;

/** Article-only representation bounds. Stored reads remain stable if writes are reduced. */
final readonly class ArticleBodyPolicy
{
    public const MAX_UTF16_UNITS = 500000;

    public const MAX_UTF8_BYTES = 2000000;

    public const MAX_JSON_BYTES = 8388608;

    // Thirty authorized image URLs may expand when converted to private reader URLs.
    public const RENDER_UTF16_UNITS = self::MAX_UTF16_UNITS + 8192;

    public const RENDER_UTF8_BYTES = self::MAX_UTF8_BYTES + 32768;

    public function __construct(public int $writeUnits = self::MAX_UTF16_UNITS, public int $writeBytes = self::MAX_UTF8_BYTES)
    {
        if ($writeUnits < 1 || $writeUnits > self::MAX_UTF16_UNITS || $writeBytes < 1 || $writeBytes > self::MAX_UTF8_BYTES) {
            throw new InvalidArgumentException('Invalid article write limits.');
        }
    }

    public function prepare(mixed $value, bool $reading = false): string
    {
        self::check($value, $reading ? self::MAX_UTF16_UNITS : $this->writeUnits, $reading ? self::MAX_UTF8_BYTES : $this->writeBytes);

        return trim($value);
    }

    public static function readable(mixed $value, bool $rendered = false): void
    {
        self::check($value, $rendered ? self::RENDER_UTF16_UNITS : self::MAX_UTF16_UNITS,
            $rendered ? self::RENDER_UTF8_BYTES : self::MAX_UTF8_BYTES);
    }

    private static function check(mixed $value, int $units, int $bytes): void
    {
        if (! is_string($value) || strlen($value) > $bytes || ! mb_check_encoding($value, 'UTF-8')
            || preg_match('/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/', $value)
            || strlen(mb_convert_encoding($value, 'UTF-16LE', 'UTF-8')) / 2 > $units) {
            throw new InvalidArgumentException('Invalid article body.');
        }
    }

    public function limits(): array
    {
        return ['body_utf16_units' => $this->writeUnits, 'body_utf8_bytes' => $this->writeBytes, 'json_bytes' => self::MAX_JSON_BYTES];
    }
}
