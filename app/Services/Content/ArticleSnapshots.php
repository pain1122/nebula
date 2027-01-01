<?php

namespace App\Services\Content;

use App\Services\Health\HealthCatalog;
use Illuminate\Support\Facades\DB;
use Illuminate\Database\Connection;
use Illuminate\Validation\ValidationException;
use UnexpectedValueException;

/** Bounded explicit resources. Identity/contact/health records are never serialized. */
final class ArticleSnapshots
{
    public function __construct(private readonly ArticleContent $content) {}

    public function actor(int $id): array
    {
        $user = DB::table('users')->where('id', $id)->first(['public_id', 'name']);
        $this->require($user !== null);

        return ['id' => $this->publicId($user->public_id), 'name' => $user->name];
    }

    public function publicId(mixed $id): string
    {
        $this->require(is_string($id) && preg_match('/\A[0-7][0-9a-hjkmnp-tv-z]{25}\z/i', $id) === 1);

        return strtolower($id);
    }

    public function term(object $term, object $version, ?Connection $sharedCatalog = null): array
    {
        $schema = (int) $version->schema_version;
        $this->require((int) $version->term_id === (int) $term->id && in_array($schema, [1, 2], true)
            && (int) $version->version > 0 && in_array($term->kind, ['category', 'topic', 'tag'], true)
            && preg_match('/\A[a-z0-9][a-z0-9-]{1,158}[a-z0-9]\z/', $term->slug) === 1);
        $parent = null;
        if ($version->parent_id !== null) {
            $row = ($sharedCatalog ?? DB::connection())->table('article_terms')->where('id', $version->parent_id)->first();
            $this->require($term->kind === 'category' && $row !== null && $row->kind === 'category' && (int) $row->id !== (int) $term->id);
            $parent = $this->publicId($row->public_id);
        }
        if ((int) $term->current_version === (int) $version->version) {
            $this->require((bool) $term->is_active === (bool) $version->is_active && $term->parent_id === $version->parent_id);
        }

        $editorial = $schema === 1
            ? ['descriptions' => $this->localized($version->descriptions ?? '{}', 1000, false)]
            : $this->termEditorial($version->descriptions ?? '');

        return ['id' => $this->publicId($term->public_id), 'version_id' => $this->publicId($version->public_id),
            'kind' => $term->kind, 'slug' => $term->slug, 'version' => (int) $version->version,
            'labels' => $this->termLabels($version->labels)] + $editorial + [
                'is_active' => (bool) $version->is_active, 'parent_id' => $parent,
            ];
    }

    public function termLabels(string $labels): array
    {
        return $this->localized($labels, 200, true);
    }

    private function termEditorial(string $stored): array
    {
        $input = $this->decode($stored, ArticleContent::TAXONOMY_EDITORIAL_BYTES);
        try {
            $prepared = $this->content->taxonomyEditorial($input);
        } catch (ValidationException) {
            throw new UnexpectedValueException('Stored taxonomy content is unavailable.');
        }
        $this->require(hash_equals($this->content->hash($input), $this->content->hash($prepared)));

        return $prepared + ['description_format' => 'html'];
    }

    public function version(object $row, ?Connection $sharedCatalog = null): array
    {
        $catalog = $sharedCatalog ?? DB::connection();
        $schema = (int) $row->schema_version;
        $this->require(in_array($schema, [1, 2, 3, 4, 5], true) && (int) $row->version > 0 && $row->health_catalog_version === HealthCatalog::VERSION);
        $audience = $row->audience_language ?? null;
        $this->require($schema === 4 ? in_array($audience, ArticleAudience::LANGUAGES, true) : $audience === null);
        $hasPresentation = ($row->presentation ?? null) !== null;
        $this->require($schema === 3 ? $hasPresentation : ($schema >= 4 || ! $hasPresentation));
        $raw = ['schema_version' => (int) $row->schema_version, 'translations' => $this->decode($row->translations, ArticleBodyPolicy::MAX_JSON_BYTES),
            'health_catalog_version' => $row->health_catalog_version, 'health_references' => $this->decode($row->health_references),
            'source_links' => $this->decode($row->source_links)];
        if ($hasPresentation) {
            $this->require(is_string($row->presentation));
            $raw['presentation'] = $this->decode($row->presentation);
        }
        if ($schema === 4) {
            $raw['audience_language'] = $audience;
        }
        $this->require(array_is_list($raw['health_references']) && count($raw['health_references']) <= 30);
        $ids = [];
        foreach ($raw['health_references'] as $reference) {
            $this->require(is_array($reference) && is_string($reference['id'] ?? null));
            $ids[] = $reference['id'];
        }
        try {
            $input = ['translations' => $raw['translations'], 'health_references' => $ids, 'source_links' => $raw['source_links']];
            if ($hasPresentation) {
                $input['presentation'] = $raw['presentation'];
            }
            if ($schema === 4) {
                $input['audience_language'] = $audience;
            }
            $prepared = $this->content->prepare($input, $schema, true, true);
        } catch (ValidationException) {
            throw new UnexpectedValueException('Stored article content is unavailable.');
        }
        $snapshots = [];
        $current = [];
        $links = $catalog->table('article_version_terms')->where('article_version_id', $row->id)->orderBy('term_id')->limit(31)->get();
        $this->require($links->count() <= 30);
        foreach ($links as $link) {
            $term = $catalog->table('article_terms')->where('id', $link->term_id)->first();
            $version = $catalog->table('article_term_versions')->where('id', $link->term_version_id)->where('term_id', $link->term_id)->first();
            $this->require($term !== null && $version !== null);
            $snapshot = $this->term($term, $version, $sharedCatalog);
            $snapshots[] = $snapshot;
            $current[$snapshot['id']] = (bool) $term->is_active;
        }
        usort($snapshots, fn ($a, $b) => strcmp($a['id'], $b['id']));
        $this->require(is_string($row->content_hash) && preg_match('/\A[a-f0-9]{64}\z/', $row->content_hash) === 1
            && hash_equals($row->content_hash, $this->content->hash($raw, $snapshots))
            && hash_equals($row->content_hash, $this->content->hash($prepared, $snapshots)));
        if ($hasPresentation) {
            app(ArticleMediaReferences::class)->assertStored($row, $prepared['presentation'], $schema >= 4 ? ArticleAudience::LANGUAGES : ArticleAudience::LEGACY_LANGUAGES, $sharedCatalog);
        }

        return ['id' => $this->publicId($row->public_id), 'version' => (int) $row->version, 'schema_version' => (int) $row->schema_version,
            'translations' => (object) $prepared['translations'], 'health_catalog_version' => $prepared['health_catalog_version'],
            'health_references' => $prepared['health_references'], 'source_links' => $prepared['source_links'],
            'taxonomy' => array_map(fn ($term) => $this->termResource($term, $sharedCatalog) + ['currently_active' => $current[$term['id']]], $snapshots),
            'content_hash' => $row->content_hash, 'publishable_languages' => $this->content->publishableLanguages($prepared)]
            + ($sharedCatalog === null ? ['actor' => $this->actor((int) $row->actor_user_id)] : []) + ['recorded_at' => $row->recorded_at]
            + ($hasPresentation ? ['presentation' => $prepared['presentation']] : [])
            + ($schema === 4 ? ['audience_language' => $audience, 'audience_languages' => app(ArticleAudience::class)->eligibleLanguages($prepared)] : []);
    }

    public function decode(string $value, int $maxBytes = 500000): array
    {
        $this->require(strlen($value) <= $maxBytes);
        $data = json_decode($value, true, 24, JSON_THROW_ON_ERROR);
        $this->require(is_array($data));

        return $data;
    }

    public function termResource(array $snapshot, ?Connection $sharedCatalog = null): array
    {
        $display = app(ArticleDisplayLabels::class)->augment($snapshot['labels'], $snapshot['version_id'], $sharedCatalog);
        if ($display !== $snapshot['labels']) {
            $snapshot['display_labels'] = (object) $display;
        }
        $snapshot['labels'] = (object) $snapshot['labels'];
        $snapshot['descriptions'] = (object) $snapshot['descriptions'];
        if (isset($snapshot['seo'])) {
            $snapshot['seo'] = (object) $snapshot['seo'];
        }

        return $snapshot;
    }

    private function localized(string $json, int $limit, bool $required): array
    {
        $values = $this->decode($json);
        $this->require(array_diff(array_keys($values), ['en', 'fa']) === []);
        foreach ($values as $value) {
            $this->require(is_string($value) && mb_check_encoding($value, 'UTF-8') && mb_strlen($value) <= $limit
                && ! preg_match('/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/', $value));
        }
        $this->require(! $required || collect($values)->contains(fn ($v) => preg_match('/[^\s\p{Z}\p{Cf}]/u', $v) === 1));
        ksort($values);

        return $values;
    }

    public function require(bool $valid): void
    {
        if (! $valid) {
            throw new UnexpectedValueException('Stored article context is unavailable.');
        }
    }
}
