<?php

namespace App\Services\Content;

use UnexpectedValueException;

/** Audience is a versioned publication decision, not a translation fallback. */
final class ArticleAudience
{
    public const LEGACY_LANGUAGES = ['en', 'fa'];

    public const LANGUAGES = ['en', 'fa', 'ar'];

    public function __construct(private readonly ArticleContent $content) {}

    /** Only accept canonical prepared/stored content; preserve legacy version identities. */
    public function eligibleLanguages(array $prepared): array
    {
        $schema = $prepared['schema_version'] ?? null;
        if (! in_array($schema, [1, 2, 3, 4, 5], true)) {
            throw new UnexpectedValueException('Invalid article audience schema.');
        }
        $publishable = $this->content->publishableLanguages($prepared);

        if ($schema < 4) {
            if (array_key_exists('audience_language', $prepared) || array_diff($publishable, self::LEGACY_LANGUAGES)) {
                throw new UnexpectedValueException('Invalid legacy article audience.');
            }

            return $publishable;
        }

        if ($schema === 5) {
            if (array_key_exists('audience_language', $prepared)) throw new UnexpectedValueException('Invalid translation-presence schema.');
            return $publishable;
        }
        $audience = $prepared['audience_language'] ?? null;
        if (! in_array($audience, self::LANGUAGES, true)) {
            throw new UnexpectedValueException('Invalid article audience.');
        }

        return in_array($audience, $publishable, true) ? [$audience] : [];
    }
}
