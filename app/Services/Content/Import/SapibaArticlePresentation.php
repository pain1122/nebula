<?php

namespace App\Services\Content\Import;

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/** Presentation of the accepted Sapiba posts, keyed by native article identity. */
final class SapibaArticlePresentation
{
    private const CONTENTS_TITLE = '~<h4>[ \t\r\n]*فهرست مطالب[ \t\r\n]*</h4>~u';

    private const CONTENTS_LABEL = '~^([ \t]*)فهرست(?=[ \t]*\r?\n[ \t\r\n]*<(?:h[234]|p)>)~mu';

    private ?array $articles = null;

    private ?array $thumbnails = null;

    private ?array $educationThumbnails = null;

    public function article(string $id): array
    {
        $this->articles ??= json_decode(file_get_contents(__DIR__.'/sapiba-article-presentation.json'), true, flags: JSON_THROW_ON_ERROR);

        return $this->articles[$id] ?? [];
    }

    public function withSourcePresentation(array $article): array
    {
        if (isset($this->article($article['id'])['version'])) {
            $article['sapiba_imported'] = true;
        }

        $cover = $this->localThumbnail($article['id']);

        return $cover === null ? $article : $article + [
            'source_thumbnail_id' => $cover['id'],
            'source_thumbnail_sizes' => [
                'width' => $cover['width'],
                'height' => $cover['height'],
                'variants' => array_map(fn ($size) => array_intersect_key($size, array_flip(['id', 'width', 'height'])), $cover['variants']),
            ],
        ];
    }

    public function localThumbnail(string $id): ?array
    {
        if (! app()->environment('local') && config('article_content.sapiba_local_thumbnails_enabled') !== true) {
            return null;
        }
        $source = $this->article($id);
        if (isset($source['thumbnail'])) {
            $this->thumbnails ??= $this->thumbnailIndex('index.json');
            $cover = $this->thumbnails[$id] ?? null;
            $sourceId = $source['source'];
        } else {
            $this->educationThumbnails ??= $this->thumbnailIndex('edu-index.json');
            $cover = $this->educationThumbnails[$id] ?? null;
            if (! is_array($cover) || ! Schema::hasTable('article_import_bindings')) {
                return null;
            }
            $sourceId = (int) DB::table('article_import_bindings as b')
                ->join('articles as a', 'a.id', '=', 'b.article_id')
                ->where('a.public_id', $id)->where('b.source_instance', 'sapiba-edu-wordpress')->where('b.kind', 'post')
                ->value('b.source_id');
        }
        if ($sourceId < 1 || ($cover['source_id'] ?? null) !== $sourceId || ! $this->availableThumbnail($cover)) {
            return null;
        }

        $variants = $cover['variants'] ?? [];
        $cover['variants'] = [];
        if (is_array($variants) && array_is_list($variants) && count($variants) <= 2) {
            $width = 0;
            $seen = [$cover['id'] => true];
            foreach ($variants as $size) {
                if (! $this->availableThumbnail($size) || isset($seen[$size['id']])
                    || $size['width'] <= $width || $size['width'] >= $cover['width']
                    || $size['height'] > $cover['height'] || $size['bytes'] >= $cover['bytes']
                    || $size['height'] !== max(1, (int) round($cover['height'] * $size['width'] / $cover['width']))) {
                    continue;
                }
                $cover['variants'][] = $size;
                $width = $size['width'];
                $seen[$size['id']] = true;
            }
        }

        return $cover;
    }

    private function availableThumbnail(mixed $cover): bool
    {
        if (! is_array($cover) || ! is_string($cover['id'] ?? null) || ! preg_match('/\A[0-7][0-9a-hjkmnp-tv-z]{25}\z/', $cover['id'])
            || ! is_string($cover['sha256'] ?? null) || ! preg_match('/\A[0-9a-f]{64}\z/', $cover['sha256'])) {
            return false;
        }
        foreach (['width' => 1600, 'height' => 1600, 'bytes' => 4194304] as $field => $limit) {
            if (! is_int($cover[$field] ?? null) || $cover[$field] < 1 || $cover[$field] > $limit) {
                return false;
            }
        }
        $file = $this->thumbnailPath($cover['id']);

        return is_file($file) && ! is_link($file);
    }

    public function openLocalThumbnail(string $articleId, string $assetId): ?array
    {
        $cover = $this->localThumbnail($articleId);
        if ($cover === null) {
            return null;
        }
        $cover = $cover['id'] === $assetId ? $cover : collect($cover['variants'])->firstWhere('id', $assetId);
        if ($cover === null) {
            return null;
        }
        $stream = @fopen($this->thumbnailPath($assetId), 'rb');
        if ($stream === false) {
            return null;
        }
        $stat = fstat($stream);
        $hash = hash_init('sha256');
        if ($stat === false || ($stat['mode'] & 0170000) !== 0100000 || $stat['size'] !== $cover['bytes']
            || hash_update_stream($hash, $stream, $cover['bytes']) !== $cover['bytes']
            || ! hash_equals($cover['sha256'], hash_final($hash)) || ! rewind($stream)) {
            fclose($stream);

            return null;
        }

        return ['stream' => $stream, 'mime' => 'image/jpeg', 'bytes' => $cover['bytes']];
    }

    private function thumbnailIndex(string $filename): array
    {
        $path = storage_path('app/private/sapiba-thumbnails/'.$filename);
        $index = is_file($path) && ! is_link($path) && filesize($path) <= 2 * 1024 * 1024 ? json_decode(file_get_contents($path), true) : null;

        return ($index['schema_version'] ?? null) === 1 && is_array($index['files'] ?? null) ? $index['files'] : [];
    }

    private function thumbnailPath(string $id): string
    {
        return storage_path('app/private/sapiba-thumbnails/'.$id.'.jpg');
    }

    public static function withoutLegacyContents(string $html, ?int &$removed = null): string
    {
        $clean = preg_replace(self::CONTENTS_TITLE, '', $html, -1, $removed);
        if ($removed === 0 || $clean === null) {
            return $html;
        }

        $body = preg_replace(self::CONTENTS_LABEL, '$1', $clean, -1, $labels);
        $removed += $labels;

        return $body ?? $html;
    }
}
