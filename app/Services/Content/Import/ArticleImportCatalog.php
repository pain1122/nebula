<?php

namespace App\Services\Content\Import;

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/** Read projections taken under the ordinary article catalog lock. */
final class ArticleImportCatalog
{
    public function initialEntitiesHash(): string
    {
        $articles = DB::table('articles as a')->leftJoin('article_versions as v', fn ($join) => $join
            ->on('v.article_id', '=', 'a.id')->on('v.version', '=', 'a.working_version'))
            ->orderBy('a.id')->limit(1001)->get(['a.public_id', 'a.slug', 'a.working_state', 'a.published_version',
                'a.archived_at', 'v.version as revision', 'v.content_hash']);
        $terms = DB::table('article_terms as t')->leftJoin('article_term_versions as v', fn ($join) => $join
            ->on('v.term_id', '=', 't.id')->on('v.version', '=', 't.current_version'))
            ->orderBy('t.id')->limit(1001)->get(['t.public_id', 't.kind', 't.slug', 't.current_version',
                't.parent_id', 't.is_active', 'v.labels', 'v.descriptions']);
        abort_if($articles->count() > 1000 || $terms->count() > 1000, 503);

        // Match the accepted read-only snapshot's field order and PHP JSON encoding.
        $entities = [];
        foreach ($articles as $article) {
            abort_unless($article->revision !== null && $article->content_hash !== null, 503);
            $entities[] = ['kind' => 'post', 'target_id' => $article->public_id, 'slug' => $article->slug,
                'revision' => (int) $article->revision, 'content_hash' => $article->content_hash,
                'working_state' => $article->working_state, 'published_version' => $this->number($article->published_version),
                'archived' => $article->archived_at !== null];
        }
        foreach ($terms as $term) {
            $entities[] = ['kind' => $term->kind, 'target_id' => $term->public_id, 'slug' => $term->slug,
                'revision' => (int) $term->current_version, 'content_hash' => $this->termHash($term, $term),
                'archived' => ! $term->is_active];
        }

        return hash('sha256', json_encode($entities, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR));
    }

    public function target(string $kind, int $id): array
    {
        if ($kind === 'post') {
            $article = DB::table('articles')->find($id);
            abort_unless($article !== null, 503);
            $working = $this->version($id, (int) $article->working_version);
            $published = $article->published_version === null ? null : $this->version($id, (int) $article->published_version);
            $schedule = Schema::hasTable('article_publication_schedules')
                ? DB::table('article_publication_schedules')->where('article_id', $id)->first(['public_id', 'revision', 'version',
                    'content_hash', 'publish_at', 'timezone', 'actor_user_id', 'status', 'blocker', 'finished_at']) : null;
            $state = ['kind' => $kind, 'public_id' => $article->public_id, 'slug' => $article->slug,
                'author' => (int) $article->author_user_id, 'working' => $working, 'published' => $published,
                'working_state' => $article->working_state, 'archived_at' => $article->archived_at,
                'reviewed_version' => $this->number($article->reviewed_version), 'reviewed_hash' => $article->reviewed_hash,
                'reviewer' => $this->number($article->reviewed_by_user_id), 'reviewed_at' => $article->reviewed_at,
                'schedule' => $schedule === null ? null : (array) $schedule];

            return ['public_id' => $article->public_id, 'version' => $working['version'],
                'content_hash' => $working['content_hash'], 'state_hash' => ArticleImportPackage::hash($state)];
        }

        $term = DB::table('article_terms')->find($id);
        abort_unless($term !== null && $term->kind === $kind, 503);
        $version = DB::table('article_term_versions')->where('term_id', $id)->where('version', $term->current_version)->first();
        abort_unless($version !== null, 503);
        $hash = $this->termHash($term, $version);
        $state = ['kind' => $kind, 'public_id' => $term->public_id, 'slug' => $term->slug,
            'version_id' => $version->public_id, 'version' => (int) $term->current_version,
            'parent_id' => $this->number($term->parent_id), 'active' => (bool) $term->is_active, 'content_hash' => $hash];

        return ['public_id' => $term->public_id, 'version' => (int) $term->current_version,
            'content_hash' => $hash, 'state_hash' => ArticleImportPackage::hash($state)];
    }

    private function version(int $articleId, int $version): array
    {
        $row = DB::table('article_versions')->where('article_id', $articleId)->where('version', $version)
            ->first(['public_id', 'version', 'schema_version', 'content_hash']);
        abort_unless($row !== null, 503);

        return ['public_id' => $row->public_id, 'version' => (int) $row->version,
            'schema_version' => (int) $row->schema_version, 'content_hash' => $row->content_hash];
    }

    private function termHash(object $term, object $version): string
    {
        abort_unless(is_string($version->labels), 503);
        $labels = json_decode($version->labels, true, 8, JSON_THROW_ON_ERROR);
        $descriptions = json_decode($version->descriptions ?? '{}', true, 8, JSON_THROW_ON_ERROR);
        abort_unless(is_array($labels) && is_array($descriptions), 503);
        ksort($labels);
        ksort($descriptions);

        return hash('sha256', json_encode([$labels, $descriptions, $term->parent_id, (bool) $term->is_active],
            JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR));
    }

    private function number(mixed $value): ?int
    {
        return $value === null ? null : (int) $value;
    }
}
