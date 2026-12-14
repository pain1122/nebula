<?php

namespace App\Services\Content\Import;

use App\Models\Article;
use App\Models\ArticleTerm;
use App\Models\AuditEvent;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;

/** The attended pilot creates new drafts and root categories. All writes share the ordinary writer transaction. */
final class ArticleImport
{
    public const PUBLICATION_BLOCKER = 'import_publication_hold';

    public function __construct(private readonly ArticleImportCatalog $catalog) {}

    public static function publicationHeld(int $articleId): bool
    {
        if (! Schema::hasTable('article_import_bindings')) {
            return false;
        }
        $binding = DB::table('article_import_bindings')->where('article_id', $articleId)->first(['publication_holds']);

        return $binding !== null && json_decode((string) $binding->publication_holds) !== [];
    }

    public function context(array $selection, int $revision, User $actor): array
    {
        return $this->inspect($selection, $revision, $actor)['status'];
    }

    public function begin(array $selection, int $revision, User $actor): array
    {
        $observed = $this->inspect($selection, $revision, $actor);
        $status = $observed['status'];
        if ($status['outcome'] === 'applied') {
            return $status + ['replayed' => true];
        }
        abort_unless($status['eligible'], 409);

        $runId = $status['run_id'];
        if ($runId === null) {
            $runId = (string) Str::uuid();
            DB::table('article_import_runs')->insert(array_intersect_key($selection['manifest'], array_flip(ArticleImportPackage::RUN_FIELDS))
                + ['id' => $runId, 'package_sha256' => $selection['digest'], 'actor_user_id' => $actor->id, 'created_at' => now('UTC')]);
        }

        return ['run_id' => $runId, 'terms' => $observed['terms'], 'replayed' => false];
    }

    public function complete(array $selection, string $runId, int $targetId, AuditEvent $audit): array
    {
        abort_unless(DB::transactionLevel() > 0, 503);
        $item = $selection['item'];
        $kind = $item['kind'];
        $post = $kind === 'post';
        abort_unless($audit->batch_id === $runId && (int) $audit->subject_id === $targetId
            && $audit->subject_type === ($post ? Article::class : ArticleTerm::class), 503);
        $target = $this->catalog->target($kind, $targetId);
        abort_unless($target['version'] === 1, 503);
        $clock = $item['source_modified_utc'];
        $now = now('UTC');
        $binding = DB::table('article_import_bindings')->insertGetId([
            ...$this->sourceKey($selection['manifest'], $item),
            'article_id' => $post ? $targetId : null, 'term_id' => $post ? null : $targetId,
            'source_modified_utc' => $clock === null ? null : str_replace('T', ' ', substr($clock, 0, -1)),
            'source_hash' => $item['source_hash'], 'transform_hash' => $item['transform_hash'], 'profile_hash' => $selection['manifest']['profile_hash'],
            'target_version' => $target['version'], 'target_content_hash' => $target['content_hash'], 'target_state_hash' => $target['state_hash'],
            'publication_holds' => json_encode($item['publication_holds'], JSON_THROW_ON_ERROR), 'last_run_id' => $runId,
            'created_at' => $now, 'updated_at' => $now,
        ]);
        DB::table('article_import_items')->insert([
            'run_id' => $runId, 'kind' => $kind, 'source_id' => $item['source_id'], 'item_hash' => $selection['item_hash'],
            'source_hash' => $item['source_hash'], 'transform_hash' => $item['transform_hash'], 'outcome' => 'applied', 'reason_code' => 'created',
            'binding_id' => $binding, 'target_version' => $target['version'], 'target_content_hash' => $target['content_hash'],
            'audit_event_id' => $audit->getKey(), 'recorded_at' => $now,
        ]);

        return $this->status($runId, 'applied', 'created', target: $target) + ['replayed' => false];
    }

    private function inspect(array $selection, int $revision, User $actor): array
    {
        abort_unless(DB::transactionLevel() > 0, 503);
        $manifest = $selection['manifest'];
        $item = $selection['item'];
        abort_unless($actor->public_id === $manifest['actor_public_id'], 403);
        $run = DB::table('article_import_runs')->where('package_sha256', $selection['digest'])->lockForUpdate()->first();
        if ($run !== null) {
            abort_unless((int) $run->actor_user_id === (int) $actor->id, 403);
            foreach (ArticleImportPackage::RUN_FIELDS as $field) {
                abort_unless((string) $run->{$field} === (string) $manifest[$field], 503);
            }
            if (isset($manifest['pinned_terms'])) {
                $applied = DB::table('article_import_items')->where('run_id', $run->id)->count();
                if ($revision !== $manifest['initial_catalog_revision'] + $applied) {
                    return ['status' => $this->status($run->id, 'conflict', 'catalog_changed_during_import'), 'terms' => []];
                }
            }
        }
        $committed = $this->observeItem($manifest, $item, $run?->id);
        if ($committed !== null && $committed['outcome'] !== 'applied') {
            return ['status' => $committed, 'terms' => []];
        }

        if ($run === null && ($revision !== $manifest['initial_catalog_revision']
            || ! hash_equals($manifest['initial_entities_hash'], $this->catalog->initialEntitiesHash()))) {
            return ['status' => $this->status(null, 'conflict', 'initial_catalog_changed'), 'terms' => []];
        }
        $draft = $item['draft'];
        $slugs = $item['kind'] === 'post' ? DB::table('articles') : DB::table('article_terms')->where('kind', $item['kind']);
        if ($committed === null && $slugs->where('slug', $draft['slug'])->exists()) {
            return ['status' => $this->status($run?->id, 'conflict', 'slug_collision'), 'terms' => []];
        }

        $terms = [];
        $dependencies = $draft['term_keys'] ?? (isset($draft['parent_key']) ? [$draft['parent_key']] : []);
        foreach ($dependencies as $key) {
            $dependency = isset($manifest['pinned_terms'][$key])
                ? $this->observePinnedTerm($manifest, $key, $run?->id)
                : $this->observeItem($manifest, $manifest['items'][$key], $run?->id);
            if ($dependency === null) {
                abort_if($committed !== null, 503);

                return ['status' => $this->status($run?->id, 'pending', 'dependency_not_applied'), 'terms' => []];
            }
            if ($dependency['outcome'] !== 'applied') {
                return ['status' => $this->status($run?->id, 'conflict', 'dependency_changed', target: $committed['target'] ?? null), 'terms' => []];
            }
            $terms[] = ['id' => $dependency['target']['public_id'], 'kind' => 'category'];
        }

        return ['status' => $committed ?? $this->status($run?->id, 'pending', 'ready', eligible: true), 'terms' => $terms];
    }

    private function observePinnedTerm(array $manifest, string $key, ?string $runId): array
    {
        $expected = $manifest['pinned_terms'][$key];
        $binding = DB::table('article_import_bindings')->where(['source_instance' => $manifest['source_instance'],
            'kind' => 'category', 'source_id' => (int) substr($key, strrpos($key, ':') + 1)])->lockForUpdate()->first();
        if ($binding?->term_id === null || (int) $binding->target_version !== $expected['version']
            || $binding->target_content_hash !== $expected['content_hash'] || $binding->target_state_hash !== $expected['state_hash']) {
            return $this->status($runId, 'conflict', 'pinned_term_binding_changed');
        }
        $target = $this->catalog->target('category', (int) $binding->term_id);

        return $expected === $target
            ? $this->status($runId, 'applied', 'existing_category', target: $target)
            : $this->status($runId, 'conflict', 'pinned_term_changed');
    }

    private function observeItem(array $manifest, array $item, ?string $runId): ?array
    {
        $source = $this->sourceKey($manifest, $item);
        $binding = DB::table('article_import_bindings')->where($source)->lockForUpdate()->first();
        $checkpoint = $runId === null ? null : DB::table('article_import_items')->where('run_id', $runId)
            ->where(array_intersect_key($source, array_flip(['kind', 'source_id'])))->lockForUpdate()->first();
        if ($checkpoint === null) {
            return $binding === null ? null : $this->status($runId, 'conflict', 'source_already_bound');
        }

        abort_unless($binding !== null && (int) $checkpoint->binding_id === (int) $binding->id
            && $checkpoint->outcome === 'applied' && $binding->last_run_id === $runId
            && $binding->profile_hash === $manifest['profile_hash'] && $binding->source_hash === $item['source_hash']
            && $binding->transform_hash === $item['transform_hash'] && $checkpoint->source_hash === $item['source_hash']
            && $checkpoint->transform_hash === $item['transform_hash'] && $checkpoint->item_hash === ArticleImportPackage::hash($item)
            && (int) $checkpoint->target_version === (int) $binding->target_version
            && $checkpoint->target_content_hash === $binding->target_content_hash && $checkpoint->audit_event_id !== null, 503);
        $post = $item['kind'] === 'post';
        $targetId = (int) ($post ? $binding->article_id : $binding->term_id);
        $audit = DB::table('audit_events')->find($checkpoint->audit_event_id, ['batch_id', 'actor_public_id', 'subject_id', 'subject_type', 'action', 'outcome']);
        abort_unless($audit !== null && $audit->batch_id === $runId && $audit->actor_public_id === $manifest['actor_public_id']
            && (int) $audit->subject_id === $targetId && $audit->subject_type === ($post ? Article::class : ArticleTerm::class)
            && $audit->action === ($post ? 'admin.article.created' : 'admin.article_term.created') && $audit->outcome === 'succeeded', 503);
        $target = $this->catalog->target($item['kind'], $targetId);
        $confirmed = ['public_id' => $target['public_id'], 'version' => (int) $binding->target_version,
            'content_hash' => $binding->target_content_hash, 'state_hash' => $binding->target_state_hash];
        if ($confirmed !== $target) {
            return $this->status($runId, 'conflict', 'local_target_changed', target: $confirmed) + ['current_target' => $target];
        }

        return $this->status($runId, 'applied', $checkpoint->reason_code, target: $target);
    }

    private function sourceKey(array $manifest, array $item): array
    {
        return ['source_instance' => $manifest['source_instance'], 'kind' => $item['kind'], 'source_id' => $item['source_id']];
    }

    private function status(?string $runId, string $outcome, string $reason, bool $eligible = false, ?array $target = null): array
    {
        return ['run_id' => $runId, 'outcome' => $outcome, 'reason' => $reason, 'eligible' => $eligible, 'target' => $target];
    }
}
