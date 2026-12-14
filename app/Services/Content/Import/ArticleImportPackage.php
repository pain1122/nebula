<?php

namespace App\Services\Content\Import;

use DateTimeImmutable;
use DateTimeZone;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Schema;
use JsonException;

/** Reads only the operator-selected, content-addressed draft pilot package. */
final class ArticleImportPackage
{
    private const SOURCE = 'sapiba-profile-wordpress';

    private const IDS = [
        'category' => [3, 6, 7, 8],
        'post' => [20295, 20634, 20743, 21162, 21220, 21323, 22204, 22832, 23799, 23839, 24288],
    ];

    private const MAX_BYTES = 8 * 1024 * 1024;

    public const RUN_FIELDS = ['source_instance', 'export_set_hash', 'profile_hash', 'plan_hash',
        'initial_target_snapshot_hash', 'initial_catalog_revision', 'initial_entities_hash'];

    private ?array $consoleManifest = null;

    private ?string $consoleDigest = null;

    /** The attended CLI authenticates the operator before binding this package in its own process. */
    public static function forConsole(array $manifest, string $digest): self
    {
        $package = new self;
        abort_unless(PHP_SAPI === 'cli' && $package->digest($digest)
            && $package->keys($manifest, [...self::RUN_FIELDS, 'schema_version', 'actor_public_id', 'pinned_terms', 'items'])
            && $manifest['schema_version'] === 2 && $manifest['source_instance'] === self::SOURCE
            && $package->publicId($manifest['actor_public_id'])
            && is_int($manifest['initial_catalog_revision']) && $manifest['initial_catalog_revision'] >= 0
            && $manifest['initial_catalog_revision'] <= 9007199254739991
            && is_array($manifest['items']) && array_is_list($manifest['items']) && count($manifest['items']) >= 1
            && count($manifest['items']) <= 900 && is_array($manifest['pinned_terms'])
            && count($manifest['pinned_terms']) <= count(self::IDS['category']), 503);
        foreach (['export_set_hash', 'profile_hash', 'plan_hash', 'initial_target_snapshot_hash', 'initial_entities_hash'] as $field) {
            abort_unless($package->digest($manifest[$field]), 503);
        }
        foreach ($manifest['pinned_terms'] as $key => $term) {
            abort_unless(in_array($key, array_map(fn ($id) => self::SOURCE.':category:'.$id, self::IDS['category']), true)
                && $package->keys($term, ['public_id', 'version', 'content_hash', 'state_hash'])
                && $package->publicId($term['public_id']) && $term['version'] === 1
                && $package->digest($term['content_hash']) && $package->digest($term['state_hash']), 503);
        }

        $items = $slugs = [];
        foreach ($manifest['items'] as $item) {
            $package->validateItem($item, bulk: true);
            $key = $item['source_key'];
            $slug = $item['kind'].':'.$item['draft']['slug'];
            abort_if(isset($items[$key]) || isset($manifest['pinned_terms'][$key]) || isset($slugs[$slug]), 503);
            $draft = $item['draft'];
            $dependencies = $draft['term_keys'] ?? (isset($draft['parent_key']) ? [$draft['parent_key']] : []);
            foreach ($dependencies as $dependency) {
                abort_unless(isset($manifest['pinned_terms'][$dependency]) || ($items[$dependency]['kind'] ?? null) === 'category', 503);
            }
            $items[$key] = $item;
            $slugs[$slug] = true;
        }
        $manifest['items'] = $items;
        $package->consoleManifest = $manifest;
        $package->consoleDigest = $digest;

        return $package;
    }

    public function select(Request $request, mixed $reference, string $kind): array
    {
        abort_unless($this->keys($reference, ['package_sha256', 'source_key']) && $this->digest($reference['package_sha256'])
            && is_string($reference['source_key']) && strlen($reference['source_key']) <= 64, 422);
        $sessionActor = Auth::guard('web')->user();
        abort_unless($request->hasSession() && $sessionActor !== null && $request->user() !== null
            && (string) $sessionActor->getAuthIdentifier() === (string) $request->user()->getAuthIdentifier(), 403);

        $approved = $this->consoleDigest ?? config('article_content.import_pilot_package_sha256');
        abort_unless($this->digest($approved), 503);
        abort_unless(hash_equals($approved, $reference['package_sha256']), 403);
        foreach (['article_import_runs', 'article_import_bindings', 'article_import_items'] as $table) {
            abort_unless(Schema::hasTable($table), 503);
        }

        $manifest = $this->consoleManifest ?? $this->read($approved);
        abort_unless($manifest['actor_public_id'] === $sessionActor->public_id, 403);
        $item = $manifest['items'][$reference['source_key']] ?? null;
        abort_unless($item !== null && $item['kind'] === $kind, 404);

        return ['digest' => $approved, 'manifest' => $manifest, 'item' => $item, 'item_hash' => self::hash($item)];
    }

    public function input(Request $request, array $input, string $kind, bool $creating): array
    {
        if (! array_key_exists('import', $input)) {
            return [$input, null];
        }

        abort_unless($creating && array_diff(array_keys($input), ['expected_revision', 'confirmed', 'reason', 'import']) === [], 422);
        $selection = $this->select($request, $input['import'], $kind);
        unset($input['import']);
        $draft = $selection['item']['draft'];
        unset($draft['term_keys'], $draft['parent_key']);

        return [$input + $draft, $selection];
    }

    private function read(string $digest): array
    {
        $file = storage_path('app/private/article-import/approved/'.$digest.'.json');
        abort_unless(is_file($file) && ! is_link($file) && is_readable($file), 503);
        $bytes = file_get_contents($file, false, null, 0, self::MAX_BYTES + 1);
        abort_unless($bytes !== false && strlen($bytes) <= self::MAX_BYTES && hash_equals($digest, hash('sha256', $bytes)), 503);
        try {
            $manifest = json_decode($bytes, true, 32, JSON_THROW_ON_ERROR);
        } catch (JsonException) {
            abort(503);
        }

        abort_unless($this->keys($manifest, [...self::RUN_FIELDS, 'schema_version', 'actor_public_id', 'items'])
            && $manifest['schema_version'] === 1 && $manifest['source_instance'] === self::SOURCE
            && is_string($manifest['actor_public_id']) && preg_match('/\A[0-7][0-9a-hjkmnp-tv-z]{25}\z/', $manifest['actor_public_id']) === 1
            && is_int($manifest['initial_catalog_revision']) && $manifest['initial_catalog_revision'] >= 0
            && $manifest['initial_catalog_revision'] <= 9007199254740991 && is_array($manifest['items'])
            && array_is_list($manifest['items']) && count($manifest['items']) >= 1 && count($manifest['items']) <= 15, 503);
        foreach (['export_set_hash', 'profile_hash', 'plan_hash', 'initial_target_snapshot_hash', 'initial_entities_hash'] as $field) {
            abort_unless($this->digest($manifest[$field]), 503);
        }

        $items = [];
        $slugs = [];
        foreach ($manifest['items'] as $item) {
            $this->validateItem($item);
            $key = $item['source_key'];
            $slug = $item['kind'].':'.$item['draft']['slug'];
            abort_if(isset($items[$key]) || isset($slugs[$slug]), 503);
            $items[$key] = $item;
            $slugs[$slug] = true;
        }
        foreach ($items as $item) {
            foreach ($item['draft']['term_keys'] ?? [] as $dependency) {
                abort_unless(($items[$dependency]['kind'] ?? null) === 'category', 503);
            }
        }
        $manifest['items'] = $items;

        return $manifest;
    }

    private function validateItem(mixed $item, bool $bulk = false): void
    {
        abort_unless($this->keys($item, ['source_key', 'kind', 'source_id', 'source_modified_utc', 'source_hash', 'transform_hash', 'publication_holds', 'draft'])
            && is_string($item['kind']) && isset(self::IDS[$item['kind']]) && is_int($item['source_id'])
            && ($bulk ? $this->bulkId($item['kind'], $item['source_id']) : in_array($item['source_id'], self::IDS[$item['kind']], true))
            && $item['source_key'] === self::SOURCE.':'.$item['kind'].':'.$item['source_id']
            && $this->digest($item['source_hash']) && $this->digest($item['transform_hash'])
            && is_array($item['draft']) && is_string($item['draft']['slug'] ?? null)
            && preg_match('/\A[a-z0-9][a-z0-9-]{1,158}[a-z0-9]\z/', $item['draft']['slug']) === 1, 503);

        $draft = $item['draft'];
        if ($item['kind'] === 'category') {
            abort_unless($this->keys($draft, ['slug', 'kind', 'labels', 'descriptions', 'parent_key']) && $draft['kind'] === 'category'
                && ($draft['parent_key'] === null || ($bulk && is_string($draft['parent_key'])))
                && $this->keys($draft['labels'], ['fa']) && $this->keys($draft['descriptions'], ['fa'])
                && is_string($draft['labels']['fa']) && is_string($draft['descriptions']['fa'])
                && $item['source_modified_utc'] === null && $item['publication_holds'] === [], 503);

            return;
        }

        abort_unless($this->keys($draft, ['slug', 'translations', 'health_references', 'source_links', 'term_keys', 'intent'])
            && $draft['intent'] === 'draft' && $draft['health_references'] === [] && $draft['source_links'] === []
            && $this->keys($draft['translations'], ['fa']) && is_array($draft['translations']['fa'])
            && is_array($draft['term_keys']) && array_is_list($draft['term_keys']) && count($draft['term_keys']) >= 1
            && count($draft['term_keys']) <= ($bulk ? 30 : 1) && $this->validClock($item['source_modified_utc']), 503);
        foreach ($draft['term_keys'] as $term) {
            abort_unless(is_string($term), 503);
        }
        abort_unless(count(array_unique($draft['term_keys'])) === count($draft['term_keys']), 503);

        $holds = $item['publication_holds'];
        $allowed = ['unconverted_source_shortcodes', 'inline_media_not_admitted', 'unsupported_source_elements'];
        if ($bulk) {
            $allowed = [...$allowed, 'elementor_layout_review', 'elementor_external_query_review', 'elementor_media_not_admitted',
                'elementor_controls_review', 'legacy_enclosure_review', 'unresolved_document_fragments', 'unresolved_anchor_destinations'];
        }
        abort_unless(is_array($holds) && array_is_list($holds)
            && in_array($bulk ? 'elementor_layout_review' : 'unconverted_source_shortcodes', $holds, true)
            && count($holds) <= count($allowed), 503);
        foreach ($holds as $hold) {
            abort_unless(in_array($hold, $allowed, true), 503);
        }
        abort_unless(count(array_unique($holds)) === count($holds), 503);
    }

    private function bulkId(string $kind, int $id): bool
    {
        return ! in_array($id, self::IDS[$kind], true)
            && ($kind === 'post' ? ($id >= 20951 && $id <= 44756) : ($id >= 1 && $id <= 100000));
    }

    private function publicId(mixed $value): bool
    {
        return is_string($value) && preg_match('/\A[0-7][0-9a-hjkmnp-tv-z]{25}\z/', $value) === 1;
    }

    private function validClock(mixed $value): bool
    {
        if (! is_string($value) || preg_match('/\A\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z\z/', $value) !== 1) {
            return false;
        }
        $parsed = DateTimeImmutable::createFromFormat('!Y-m-d\TH:i:s.v\Z', $value, new DateTimeZone('UTC'));

        return $parsed !== false && $parsed->format('Y-m-d\TH:i:s.v\Z') === $value;
    }

    private function keys(mixed $value, array $keys): bool
    {
        return is_array($value) && count($value) === count($keys) && array_diff($keys, array_keys($value)) === [];
    }

    private function digest(mixed $value): bool
    {
        return is_string($value) && preg_match('/\A[a-f0-9]{64}\z/', $value) === 1;
    }

    public static function hash(array $value): string
    {
        return hash('sha256', json_encode($value, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR));
    }
}
