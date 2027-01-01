<?php

namespace App\Services\Content;

use App\Models\ArticleTerm;
use App\Models\User;
use App\Services\AuditLogger;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Database\Connection;
use Illuminate\Support\Facades\Schema;
use UnexpectedValueException;

/** Display-only projection; never included in a canonical taxonomy or article hash. */
final class ArticleDisplayLabels
{
    public function __construct(private readonly ArticleSnapshots $snapshots) {}

    public function enabled(): bool
    {
        return config('article_content.localized_labels_enabled') === true;
    }

    private function meaningful(mixed $label): bool
    {
        return is_string($label) && mb_check_encoding($label, 'UTF-8') && mb_strlen($label) <= 200
            && preg_match('/[^\s\p{Z}\p{Cf}]/u', $label) === 1 && ! preg_match('/[\x00-\x1f\x7f]/', $label);
    }

    public function augment(array $base, string $versionId, ?Connection $sharedCatalog = null): array
    {
        if (! $this->enabled()) {
            return $base;
        }
        abort_unless($sharedCatalog !== null || Schema::hasTable('article_term_localized_labels'), 503);
        $catalog = $sharedCatalog ?? DB::connection();
        $version = $catalog->table('article_term_versions')->where('public_id', $versionId)->first();
        $this->snapshots->require($version !== null);
        ksort($base);
        $this->snapshots->require($this->snapshots->termLabels($version->labels) === $base);
        $hash = hash('sha256', $version->labels);
        foreach ($catalog->table('article_term_localized_labels')->where('term_version_id', $version->id)->get() as $row) {
            $this->snapshots->require(hash_equals($hash, $row->source_sha256) && in_array($row->language, ['en', 'ar'], true)
                && $this->meaningful($row->label) && ! $this->meaningful($base[$row->language] ?? null));
            $base[$row->language] = $row->label;
        }

        return $base;
    }

    /** An attended, exact-version, reviewed import. Never edits source text or article publication. */
    public function importApproved(array $entries, User $actor): int
    {
        if (config('settings.hospital_site') === true || ! Schema::hasTable('article_term_localized_labels') || ! array_is_list($entries) || $entries === [] || count($entries) > 10000) {
            throw new UnexpectedValueException('Localized label import scope is invalid.');
        }

        return DB::transaction(function () use ($entries, $actor) {
            $state = DB::table('article_catalog_state')->lockForUpdate()->get();
            $this->snapshots->require($state->count() === 1 && (int) $state->first()->id === 1);
            $actor = User::query()->whereKey($actor->id)->lockForUpdate()->first();
            abort_unless($actor !== null && $actor->permitsAuthentication(), 403);
            $actor->setRelation('roles', $actor->roles()->sharedLock()->get());
            abort_unless($actor->isRootAdmin(), 403);
            $count = 0;
            foreach ($entries as $entry) {
                $this->snapshots->require(is_array($entry) && ($entry['status'] ?? null) === 'approved'
                    && is_string($entry['term_id'] ?? null) && is_string($entry['term_version_id'] ?? null)
                    && is_string($entry['source_sha256'] ?? null));
                $term = DB::table('article_terms')->where('public_id', $entry['term_id'])->first();
                $version = DB::table('article_term_versions')->where('public_id', $entry['term_version_id'])->first();
                $this->snapshots->require($term !== null && $version !== null && (int) $version->term_id === (int) $term->id
                    && hash_equals(hash('sha256', $version->labels), $entry['source_sha256']));
                $base = $this->snapshots->term($term, $version)['labels'];
                $inserted = [];
                foreach (['en', 'ar'] as $language) {
                    if (! array_key_exists($language, $entry)) {
                        continue;
                    }
                    $label = $entry[$language];
                    $this->snapshots->require($this->meaningful($label));
                    if ($this->meaningful($base[$language] ?? null)) {
                        $this->snapshots->require($base[$language] === $label);

                        continue;
                    }
                    $existing = DB::table('article_term_localized_labels')->where('term_version_id', $version->id)->where('language', $language)->first();
                    if ($existing !== null) {
                        $this->snapshots->require($existing->label === $label && hash_equals($entry['source_sha256'], $existing->source_sha256));

                        continue;
                    }
                    DB::table('article_term_localized_labels')->insert(['term_version_id' => $version->id, 'language' => $language,
                        'label' => $label, 'source_sha256' => $entry['source_sha256'], 'actor_user_id' => $actor->id, 'created_at' => now()]);
                    $inserted[] = $language;
                    $count++;
                }
                if ($inserted !== []) {
                    $subject = new ArticleTerm;
                    $subject->setRawAttributes((array) $term, true);
                    $subject->exists = true;
                    app(AuditLogger::class)->log(Request::create('/internal/localized-label-import', 'POST'), $actor,
                        'admin.article_term.localized_label_imported', $subject, 'high', null,
                        ['id' => $term->public_id, 'version_id' => $version->public_id, 'source_sha256' => $entry['source_sha256'], 'languages' => $inserted]);
                }
            }
            if ($count > 0) {
                $this->snapshots->require((int) $state->first()->revision < 9007199254740991);
                DB::table('article_catalog_state')->where('id', 1)->increment('revision', 1, ['updated_at' => now()]);
            }

            return $count;
        });
    }
}
