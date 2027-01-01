<?php

namespace App\Services\Content;

use InvalidArgumentException;

/** Native database identities stay unchanged; only the shared-facing API adds an owner namespace. */
final class ArticleSourceIdentity
{
    public const ULID = '[0-7][0-9a-hjkmnp-tv-z]{25}';
    public const ROUTE_PATTERN = '(?i:(?:h[0-7][0-9a-hjkmnp-tv-z]{25}_)?[0-7][0-9a-hjkmnp-tv-z]{25})';
    private const LOCAL = 'local';
    private const CENTRAL = 'central';

    public function enabled(): bool
    {
        return config('settings.hospital_site') === true && config('article_content.shared_catalog_enabled') === true;
    }

    public function prefix(): string
    {
        $owner = config('article_content.content_owner');
        if (!is_string($owner) || !preg_match('/\A'.self::ULID.'\z/', $owner)) {
            throw new InvalidArgumentException('Hospital content owner is unavailable.');
        }
        return 'h'.$owner.'_';
    }

    public function encode(string $source, string $nativeId): string
    {
        if (!preg_match('/\A'.self::ULID.'\z/', $nativeId) || !in_array($source, [self::LOCAL, self::CENTRAL], true)) {
            throw new InvalidArgumentException('Invalid article reference.');
        }
        if (!$this->enabled()) {
            if ($source !== self::LOCAL) throw new InvalidArgumentException('Shared content is disabled.');
            return $nativeId;
        }
        return $source === self::LOCAL ? $this->prefix().$nativeId : $nativeId;
    }

    /** Reject foreign prefixes, malformed identities and ambiguous native local IDs. */
    public function decode(string $publicId): array
    {
        if (preg_match('/\A'.self::ULID.'\z/', $publicId)) {
            return ['source' => $this->enabled() ? self::CENTRAL : self::LOCAL, 'id' => $publicId];
        }
        if ($this->enabled() && str_starts_with($publicId, $this->prefix())) {
            $nativeId = substr($publicId, strlen($this->prefix()));
            if (preg_match('/\A'.self::ULID.'\z/', $nativeId)) {
                return ['source' => self::LOCAL, 'id' => $nativeId];
            }
        }
        throw new InvalidArgumentException('Unknown article reference.');
    }
}