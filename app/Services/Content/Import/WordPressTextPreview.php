<?php

namespace App\Services\Content\Import;

use App\Services\Content\ArticleBodyPolicy;
use InvalidArgumentException;
use Symfony\Component\HtmlSanitizer\HtmlSanitizer;
use Symfony\Component\HtmlSanitizer\HtmlSanitizerConfig;

/** Private text-only import preview. Never grants writer, publication or media authority. */
final class WordPressTextPreview
{
    public const MAX_UNITS = 250000;

    public const MAX_BYTES = 1000000;

    public function prepare(string $title, string $convertedHtml, string $language = 'fa'): array
    {
        $this->bounded($convertedHtml);
        if (! in_array($language, ['en', 'fa'], true) || ! mb_check_encoding($title, 'UTF-8') || mb_strlen($title) > 200 || preg_match('/[\x00-\x1f\x7f]/', $title)) {
            throw new InvalidArgumentException('Invalid preview title.');
        }
        $config = new HtmlSanitizerConfig;
        foreach (['p', 'br', 'strong', 'em', 'b', 'i', 'u', 'ul', 'ol', 'li', 'blockquote', 'h2', 'h3', 'h4'] as $tag) {
            $config = $config->allowElement($tag);
        }
        $sanitizer = new HtmlSanitizer($config->allowElement('a', ['href', 'title'])
            ->allowLinkSchemes(['http', 'https', 'mailto', 'tel'])->allowRelativeLinks(false)->withMaxInputLength(self::MAX_BYTES));
        $body = trim($sanitizer->sanitize($convertedHtml));
        $units = $this->bounded($body);

        return ['scope' => 'private_text_preview_only', 'content_language' => $language, 'title' => trim($title),
            'body_html' => $body,
            'utf16_units' => $units, 'utf8_bytes' => strlen($body),
            'fits_current_writer_bounds' => $units <= ArticleBodyPolicy::MAX_UTF16_UNITS && strlen($body) <= ArticleBodyPolicy::MAX_UTF8_BYTES,
            'media_included' => false, 'publication_authorized' => false];
    }

    private function bounded(string $html): int
    {
        if (! mb_check_encoding($html, 'UTF-8') || strlen($html) > self::MAX_BYTES
            || preg_match('/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/', $html)) {
            throw new InvalidArgumentException('Preview text exceeds its safe bounds.');
        }
        $units = (int) (strlen(mb_convert_encoding($html, 'UTF-16LE', 'UTF-8')) / 2);
        if ($units > self::MAX_UNITS) {
            throw new InvalidArgumentException('Preview text exceeds its safe bounds.');
        }

        return $units;
    }
}
