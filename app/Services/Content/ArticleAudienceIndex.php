<?php

namespace App\Services\Content;

use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use UnexpectedValueException;

/** Query-time eligibility is derived from verified immutable snapshots rather than JSON heuristics. */
final class ArticleAudienceIndex
{
    private const TABLE = 'article_version_audience_index';

    public function __construct(private readonly ArticleSnapshots $snapshots) {}

    public function available(): bool
    {
        return Schema::hasColumn('article_versions', 'audience_language') && Schema::hasTable(self::TABLE);
    }

    /** Caller holds the exclusive catalog lock in its article write transaction. */
    public function record(object $row): void
    {
        if (! $this->available() || DB::transactionLevel() < 1) {
            throw new UnexpectedValueException('Article audience index transaction is unavailable.');
        }
        $expected = $this->expected($row);
        $existing = DB::table(self::TABLE)->where('article_version_id', $row->id)->first();
        if ($existing === null) {
            DB::table(self::TABLE)->insert($expected);

            return;
        }
        // An existing exact receipt is idempotent. Never repair a conflicting receipt silently.
        $this->assertExact($expected, $existing);
    }

    public function presenceEnabled(): bool
    {
        return config('article_content.audience_enabled') === true && config('article_content.translation_presence_enabled') === true;
    }

    private function expected(object $row, ?bool $presence = null): array
    {
        $version = $this->snapshots->version($row);
        $languages = ($presence ?? $this->presenceEnabled()) ? $version['publishable_languages']
            : ($version['schema_version'] === 4 ? $version['audience_languages'] : $version['publishable_languages']);
        $expected = ['article_version_id' => (int) $row->id, 'content_hash' => $version['content_hash']];
        foreach (ArticleAudience::LANGUAGES as $language) {
            $expected['audience_'.$language] = in_array($language, $languages, true);
        }

        return $expected;
    }

    private function assertExact(array $expected, object $existing): void
    {
        foreach ($expected as $key => $value) {
            $actual = $existing->{$key};
            if (is_bool($value) ? (int) $actual !== (int) $value : (is_int($value) ? (int) $actual !== $value : $actual !== $value)) {
                throw new UnexpectedValueException('Article audience index disagrees with its immutable version.');
            }
        }
    }

    /** Publication and scheduling contexts must never implicitly write or repair a projection. */
    public function verify(object $row): void
    {
        if (! $this->available() || DB::transactionLevel() < 1) {
            throw new UnexpectedValueException('Article audience index transaction is unavailable.');
        }
        $existing = DB::table(self::TABLE)->where('article_version_id', $row->id)->first();
        if ($existing === null) {
            throw new UnexpectedValueException('Article audience index version is missing.');
        }
        $this->assertExact($this->expected($row), $existing);
    }

    /** Explicitly invoked by an attended backfill, not a request handler. */
    public function backfill(): int
    {
        if (! $this->available()) {
            throw new UnexpectedValueException('Article audience index schema is unavailable.');
        }

        return DB::transaction(function () {
            $catalog = DB::table('article_catalog_state')->lockForUpdate()->get(['id']);
            $this->snapshots->require($catalog->count() === 1 && (int) $catalog->first()->id === 1);
            $count = 0;
            DB::table('article_versions')->chunkById(50, function ($rows) use (&$count) {
                foreach ($rows as $row) {
                    $this->record($row);
                    $count++;
                }
            });

            return $count;
        });
    }

    /** Caller holds the shared catalog lock; do not silently conceal missing or stale projection. */
    public function requirePublishedReady(): void
    {
        abort_unless($this->available() && DB::transactionLevel() > 0, 503);
        $missing = DB::table('articles as a')->leftJoin('article_versions as v', fn ($join) => $join
            ->on('v.article_id', '=', 'a.id')->on('v.version', '=', 'a.published_version'))
            ->leftJoin(self::TABLE.' as audience', 'audience.article_version_id', '=', 'v.id')
            ->whereNull('a.archived_at')->whereNotNull('a.published_version')
            ->where(fn ($query) => $query->whereNull('v.id')->orWhereNull('audience.article_version_id')
                ->orWhereColumn('audience.content_hash', '<>', 'v.content_hash'))->exists();
        abort_if($missing, 503, 'The published article audience index is not ready.');
    }

    /** Attended projection transition; verify historical receipts and never rewrite article versions. */
    public function reprojectTranslationPresence(bool $apply = false): array
    {
        if (!$this->available()) throw new UnexpectedValueException('Article language index is unavailable.');
        return DB::transaction(function () use ($apply) {
            $state = DB::table('article_catalog_state')->where('id', 1)->lockForUpdate()->first();
            $this->snapshots->require($state !== null && DB::table('article_catalog_state')->count() === 1);
            $this->requirePublishedReady();
            $checked = 0;
            $changed = 0;
            DB::table('article_versions')->where('schema_version', 4)->chunkById(50, function ($rows) use ($apply, &$checked, &$changed) {
                foreach ($rows as $row) {
                    $existing = DB::table(self::TABLE)->where('article_version_id', $row->id)->lockForUpdate()->first();
                    if ($existing === null) throw new UnexpectedValueException('Article language index is incomplete.');
                    $wanted = $this->expected($row, true);
                    $matches = true;
                    try { $this->assertExact($wanted, $existing); }
                    catch (UnexpectedValueException) { $matches = false; }
                    if (!$matches) {
                        $this->assertExact($this->expected($row, false), $existing);
                        if ($apply) DB::table(self::TABLE)->where('article_version_id', $row->id)->update([
                            'audience_en' => $wanted['audience_en'], 'audience_fa' => $wanted['audience_fa'], 'audience_ar' => $wanted['audience_ar'],
                        ]);
                        $changed++;
                    }
                    $checked++;
                }
            });
            if ($apply && $changed > 0) DB::table('article_catalog_state')->where('id', 1)
                ->update(['revision' => (int) $state->revision + 1, 'updated_at' => now()]);
            return ['checked' => $checked, 'changed' => $changed, 'applied' => $apply];
        });
    }

    /** Compose before counts/limits; the caller's published-version alias is always v. */
    public function scope(Builder $query, string $language): Builder
    {
        abort_unless(in_array($language, ArticleAudience::LANGUAGES, true), 422);

        // Explicit v4 identity is also checked directly, including count-only and ID-only paths.
        if (!$this->presenceEnabled()) {
            $query->where(fn ($version) => $version->where('v.schema_version', '<', 4)->orWhere('v.schema_version', 5)->orWhere('v.audience_language', $language));
        }

        return $query->whereExists(fn ($sub) => $sub->selectRaw('1')->from(self::TABLE.' as audience')
            ->whereColumn('audience.article_version_id', 'v.id')
            ->whereColumn('audience.content_hash', 'v.content_hash')
            ->where('audience.audience_'.$language, true));
    }

    public function languages(array $snapshot): array
    {
        return !$this->presenceEnabled() && $snapshot['schema_version'] === 4 ? $snapshot['audience_languages'] : $snapshot['publishable_languages'];
    }

    /** Final authorization uses the validated snapshot, not just its SQL projection. */
    public function requireLanguage(array $snapshot, string $language): void
    {
        abort_unless(in_array($language, ArticleAudience::LANGUAGES, true) && in_array($language, $this->languages($snapshot), true), 404);
    }
}
