<?php

namespace App\Services\Recommendations;

use App\Services\Content\ArticleSnapshots;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use InvalidArgumentException;
use SensitiveParameter;
use UnexpectedValueException;

final class RecommendationContent
{
    public function __construct(private readonly ArticleSnapshots $articles) {}

    public function input(#[SensitiveParameter] array $input, array $retainedTargets = []): array
    {
        $fields = ['definition', 'translations', 'population', 'limitations', 'sources', 'targets', 'priority'];
        if (array_diff($fields, array_keys($input)) || array_diff(array_keys($input), $fields) || ! is_array($input['definition'] ?? null)) {
            throw new InvalidArgumentException('Invalid recommendation content.');
        }
        $input['definition'] = RuleCondition::fromArray($input['definition'])->definition();
        $input['translations'] = $this->translations($input['translations']);
        foreach (['population', 'limitations'] as $field) {
            $input[$field] = $this->localized($input[$field], 2000);
        }
        if (! is_int($input['priority']) || $input['priority'] < 0 || $input['priority'] > 1000
            || ! is_array($input['sources']) || ! array_is_list($input['sources']) || count($input['sources']) > 20
            || ! is_array($input['targets']) || ! array_is_list($input['targets']) || count($input['targets']) < 1 || count($input['targets']) > 20) {
            throw new InvalidArgumentException('Invalid recommendation content.');
        }
        $sources = [];
        foreach ($input['sources'] as $source) {
            if (! is_array($source) || array_diff(array_keys($source), ['label', 'url'])) {
                throw new InvalidArgumentException('Invalid recommendation source.');
            }
            $url = $this->text($source['url'] ?? null, 2048);
            $parts = parse_url($url);
            if (! filter_var($url, FILTER_VALIDATE_URL) || ($parts['scheme'] ?? null) !== 'https' || empty($parts['host'])
                || isset($parts['user']) || isset($parts['pass'])) {
                throw new InvalidArgumentException('Invalid recommendation source.');
            }
            $sources[] = ['label' => $this->text($source['label'] ?? null, 200), 'url' => $url];
        }
        $targets = [];
        $retained = array_column($retainedTargets, null, 'id');
        foreach ($input['targets'] as $publicId) {
            if (! is_string($publicId) || ! preg_match('/\A[0-7][0-9a-hjkmnp-tv-z]{25}\z/', $publicId) || isset($targets[$publicId])) {
                throw new InvalidArgumentException('Invalid recommendation target.');
            }
            if (isset($retained[$publicId])) {
                $targets[$publicId] = $retained[$publicId];

                continue;
            }
            $article = DB::table('articles')->where('public_id', $publicId)->whereNull('archived_at')->sharedLock()->first();
            abort_unless($article !== null && $article->published_version !== null, 409);
            $row = DB::table('article_versions')->where('article_id', $article->id)->where('version', $article->published_version)->sharedLock()->first();
            abort_unless($row !== null, 409);
            $version = $this->articles->version($row);
            abort_unless($version['publishable_languages'] !== [], 409);
            $targets[$publicId] = ['kind' => 'article', 'id' => $publicId, 'version_id' => $row->public_id,
                'version' => (int) $row->version, 'content_hash' => $row->content_hash];
        }
        ksort($targets, SORT_STRING);

        return ['definition' => $input['definition'], 'translations' => $input['translations'],
            'population' => $input['population'], 'limitations' => $input['limitations'], 'sources' => $sources,
            'targets' => array_values($targets), 'priority' => $input['priority']];
    }

    public function hash(array $value): string
    {
        return hash('sha256', $this->canonical($value));
    }

    public function snapshot(object $row): array
    {
        $value = json_decode($row->content, true, 16, JSON_THROW_ON_ERROR);
        if (! is_array($value) || ! hash_equals($row->content_hash, $this->hash($value))) {
            throw new UnexpectedValueException('Stored recommendation rule is unavailable.');
        }

        return $value;
    }

    /** Load the publication pins for an entire set of rules under the article catalog lock. */
    public function publishedTargets(iterable $snapshots): Collection
    {
        $ids = [];
        foreach ($snapshots as $snapshot) {
            foreach ($snapshot['targets'] as $target) {
                $ids[$target['id']] = true;
            }
        }
        if ($ids === []) {
            return collect();
        }

        return DB::table('articles as a')
            ->join('article_versions as v', fn ($join) => $join
                ->on('v.article_id', '=', 'a.id')->on('v.version', '=', 'a.published_version'))
            ->whereIn('a.public_id', array_keys($ids))->whereNull('a.archived_at')->sharedLock()
            ->get(['a.public_id as article_id', 'v.id', 'v.public_id', 'v.version', 'v.content_hash'])
            ->keyBy('article_id');
    }

    public function targetPinsCurrent(array $snapshot, Collection $published): bool
    {
        if ($snapshot['targets'] === []) {
            return false;
        }
        foreach ($snapshot['targets'] as $target) {
            if (($target['kind'] ?? null) !== 'article') {
                return false;
            }
            $version = $published->get($target['id']);
            if ($version === null || (int) $version->version !== $target['version'] || $version->public_id !== $target['version_id']
                || ! hash_equals($version->content_hash, $target['content_hash'])) {
                return false;
            }
        }

        return true;
    }

    /** Full verification used by the article metadata apply tool. */
    public function targetsCurrent(array $snapshot): bool
    {
        $published = $this->publishedTargets([$snapshot]);
        if (! $this->targetPinsCurrent($snapshot, $published)) {
            return false;
        }
        foreach ($published as $target) {
            $row = DB::table('article_versions')->where('id', $target->id)->sharedLock()->first();
            if ($row === null || $this->articles->version($row)['publishable_languages'] === []) {
                return false;
            }
        }

        return true;
    }

    public function languages(array $value): array
    {
        return array_values(array_filter(['en', 'fa'], fn ($language) => $value['translations'][$language]['title'] !== ''
            && $value['translations'][$language]['explanation'] !== '' && $value['population'][$language] !== '' && $value['limitations'][$language] !== ''));
    }

    private function translations(mixed $input): array
    {
        if (! is_array($input) || array_diff(array_keys($input), ['en', 'fa']) || count($input) !== 2) {
            throw new InvalidArgumentException('Invalid recommendation translations.');
        }
        $value = [];
        foreach (['en', 'fa'] as $language) {
            $row = $input[$language];
            if (! is_array($row) || array_diff(array_keys($row), ['title', 'explanation']) || count($row) !== 2) {
                throw new InvalidArgumentException('Invalid recommendation translations.');
            }
            $value[$language] = ['title' => $this->text($row['title'], 200), 'explanation' => $this->text($row['explanation'], 1000)];
        }

        return $value;
    }

    private function localized(mixed $input, int $limit): array
    {
        if (! is_array($input) || array_diff(array_keys($input), ['en', 'fa']) || count($input) !== 2) {
            throw new InvalidArgumentException('Invalid recommendation text.');
        }

        return ['en' => $this->text($input['en'], $limit), 'fa' => $this->text($input['fa'], $limit)];
    }

    private function text(mixed $value, int $limit): string
    {
        if (! is_string($value) || ! mb_check_encoding($value, 'UTF-8') || mb_strlen($value) > $limit || preg_match('/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/', $value)) {
            throw new InvalidArgumentException('Invalid recommendation text.');
        }

        return trim($value);
    }

    public function canonical(mixed $value): string
    {
        $sort = function ($item) use (&$sort) {
            if (! is_array($item)) {
                return $item;
            }
            if (! array_is_list($item)) {
                ksort($item, SORT_STRING);
            }

            return array_map($sort, $item);
        };

        return json_encode($sort($value), JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    }
}
