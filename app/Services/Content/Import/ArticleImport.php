<?php

namespace App\Services\Content\Import;

use App\Models\Article;
use App\Models\ArticleTerm;
use App\Models\AuditEvent;
use App\Models\User;
use App\Services\AuditLogger;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;

/** The attended pilot creates new drafts and root categories. All writes share the ordinary writer transaction. */
final class ArticleImport
{
    public const PUBLICATION_BLOCKER = 'import_publication_hold';

    public function __construct(private readonly ArticleImportCatalog $catalog) {}

    private const RECONCILED = 'admin.article.import_hold_reconciled';

    private const HOLD_CODES = [
        'unconverted_source_shortcodes', 'inline_media_not_admitted', 'unsupported_source_elements',
        'elementor_layout_review', 'elementor_external_query_review', 'elementor_media_not_admitted',
        'elementor_controls_review', 'legacy_enclosure_review', 'unresolved_document_fragments',
        'unresolved_anchor_destinations',
        // Sapiba Edu retained screening flags (prepare-sapiba-edu.mjs merges row.holds and row.flags).
        'builder_layout_review', 'elementor_unmapped_widget_review', 'inline_media_review', 'shortcode_review',
        'builder_additional_text_review', 'multiple_builder_snapshots', 'short_booklet_review',
        'script_markup_review', 'short_visible_body', 'table_review',
    ];

    /** Caller already holds the article/catalog lock. Never change a historical import binding. */
    public static function publicationHoldInfo(int $articleId): ?array
    {
        if (! Schema::hasTable('article_import_bindings')) {
            return null;
        }
        $query = DB::table('article_import_bindings')->where('article_id', $articleId);
        $binding = (DB::transactionLevel() > 0 ? $query->lockForUpdate() : $query)->first();
        if ($binding === null) {
            return null;
        }
        $holds = json_decode((string) $binding->publication_holds);
        if ($holds === []) {
            return null;
        }
        $codes = is_array($holds) ? array_values(array_filter($holds,
            fn ($hold) => is_string($hold) && in_array($hold, self::HOLD_CODES, true))) : [];
        $known = is_array($holds) && array_is_list($holds) && count($codes) === count($holds)
            && count(array_unique($codes)) === count($codes);
        $codes = array_values(array_unique($codes)); // Display distinct recognized codes; malformed originals remain held.
        $original = DB::table('article_versions')->where('article_id', $articleId)
            ->where('version', $binding->target_version)->first(['public_id', 'content_hash']);
        $validBinding = $binding->kind === 'post' && $binding->term_id === null
            && (int) $binding->target_version > 0 && $original !== null
            && is_string($binding->target_content_hash) && preg_match('/\A[a-f0-9]{64}\z/', $binding->target_content_hash)
            && is_string($original->content_hash) && hash_equals($binding->target_content_hash, $original->content_hash);
        $digest = ArticleImportPackage::hash([
            'binding_id' => (int) $binding->id, 'article_id' => $articleId,
            'source_instance' => $binding->source_instance, 'kind' => $binding->kind, 'source_id' => (string) $binding->source_id,
            'source_modified_utc' => $binding->source_modified_utc, 'source_hash' => $binding->source_hash,
            'transform_hash' => $binding->transform_hash, 'profile_hash' => $binding->profile_hash,
            'target_version' => (int) $binding->target_version, 'target_content_hash' => $binding->target_content_hash,
            'target_state_hash' => $binding->target_state_hash, 'last_run_id' => $binding->last_run_id, 'holds' => $holds,
        ]);
        return ['binding_id' => (int) $binding->id, 'digest' => $digest, 'codes' => $codes,
            'original_version' => (int) $binding->target_version, 'original_hash' => (string) $binding->target_content_hash,
            'reconcilable' => $known && $validBinding && Schema::hasTable('audit_events')];
    }

    /** Only an exact, explicitly reconciled edited version may pass; absence or ambiguous history remains held. */
    public static function publicationHeld(int $articleId, ?array $article = null): bool
    {
        $hold = self::publicationHoldInfo($articleId);
        return $hold !== null && ($article === null || !self::hasReceipt($articleId, $article, $hold));
    }

    /** Called only by the authenticated composer write, inside its outer transaction. */
    public static function reconcile(Request $request, User $actor, object $row, array $article, array $expectedHold, string $reason): void
    {
        abort_unless(DB::transactionLevel() > 0, 503);
        $hold = self::publicationHoldInfo((int) $row->id);
        abort_unless($hold !== null && $hold === $expectedHold && $article['id'] === $row->public_id, 409);
        $receipt = self::receipt($article, $hold);
        abort_unless($receipt !== null, 409);
        if (self::hasReceipt((int) $row->id, $article, $hold)) {
            return;
        }
        $subject = new Article;
        $subject->setRawAttributes((array) $row, true);
        $subject->exists = true;
        app(AuditLogger::class)->log($request, $actor, self::RECONCILED, $subject, 'high',
            $receipt['before'], $receipt['after'], reason: $reason);
        // Fail atomically if the receipt was not retained exactly as authorized.
        abort_unless(self::hasReceipt((int) $row->id, $article, $hold), 503);
    }

    private static function receipt(array $article, array $hold): ?array
    {
        $version = $article['working'];
        if (!$hold['reconcilable'] || $version['version'] <= $hold['original_version']
            || hash_equals($hold['original_hash'], $version['content_hash'])) {
            return null;
        }
        $before = ['binding_id' => $hold['binding_id'], 'binding_digest' => $hold['digest'],
            'original_version' => $hold['original_version'], 'original_hash' => $hold['original_hash'], 'holds' => $hold['codes']];
        return ['before' => $before, 'after' => $before + ['version_id' => $version['id'],
            'version' => $version['version'], 'content_hash' => $version['content_hash']]];
    }

    private static function hasReceipt(int $articleId, array $article, array $hold): bool
    {
        $receipt = self::receipt($article, $hold);
        if ($receipt === null) {
            return false;
        }
        return AuditEvent::query()->where('action', self::RECONCILED)->where('subject_type', Article::class)
            ->where('subject_id', $articleId)->where('subject_public_id', $article['id'])
            ->where('outcome', 'succeeded')->where('risk_level', 'high')->whereNotNull('actor_public_id')
            ->whereNotNull('reason')->get(['before', 'after', 'reason'])
            ->contains(fn (AuditEvent $event) => trim($event->reason) !== ''
                && self::exactSnapshot($event->before, $receipt['before']) && self::exactSnapshot($event->after, $receipt['after']));
    }

    private static function exactSnapshot(?array $actual, array $expected): bool
    {
        if ($actual === null || count($actual) !== count($expected)) {
            return false;
        }
        foreach ($expected as $key => $value) {
            if (!array_key_exists($key, $actual) || $actual[$key] !== $value) {
                return false;
            }
        }
        return true;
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
