<?php

namespace App\Services\Content;

use App\Models\Article;
use App\Models\User;
use App\Services\AuditLogger;
use App\Services\Content\Import\ArticleImport;
use App\Services\Content\Import\ArticleImportPackage;
use App\Services\Health\HealthCatalog;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;

/** Draft persistence only. Catalog -> authority -> article -> sorted taxonomy references. */
final class ArticleDraftWrite
{
    public function __construct(private readonly ArticleContent $content, private readonly ArticleSnapshots $snapshots,
        private readonly ArticleAdministrationRead $reader, private readonly AuditLogger $audit,
        private readonly ArticleImportPackage $importPackage, private readonly ArticleImport $import) {}

    public function context(Request $request, ?string $id): array
    {
        $query = $request->query();
        abort_if($query !== [] && $id !== null, 422);
        $selection = $query === [] ? null : $this->importPackage->select($request, $query, 'post');

        return DB::transaction(function () use ($request, $id, $selection) {
            [$state, $actor, $row, $current] = $this->locked($request, $id);
            $hold = $row === null ? null : ArticleImport::publicationHoldInfo((int) $row->id);

            return ['id' => $current['id'] ?? null, 'current' => $current,
                'health_catalog' => HealthCatalog::response(),
                'revision' => $this->revision($state, $actor, $current, $hold), 'catalog_revision' => (int) $state->revision,
                'presentation_enabled' => config('article_content.presentation_enabled') === true && Schema::hasColumn('article_versions', 'presentation'),
                'composer_enabled' => true,
                'pdf_upload_max_bytes' => app(ArticlePdfUploads::class)->available() ? app(ArticlePdfUploads::class)->capacity() : null,
                'pdf_preview_enabled' => app(ArticlePdfUploads::class)->previewAvailable($request),
                'pdf_attachments' => app(ArticlePdfUploads::class)->attachments($row),
                'audience_enabled' => config('article_content.audience_enabled') === true && app(ArticleAudienceIndex::class)->available(),
                'translation_presence_enabled' => app(ArticleAudienceIndex::class)->presenceEnabled() && app(ArticleAudienceIndex::class)->available(),
                'media_enabled' => config('article_content.media_enabled') === true && Schema::hasTable('article_media_assets'),
                'scheduling_available' => config('article_content.presentation_enabled') === true
                    && Schema::hasColumn('article_versions', 'presentation') && Schema::hasTable('article_publication_schedules')
                    && ArticleDuePublisher::available(),
                'can_create' => $row === null, 'can_update' => $row !== null && $row->archived_at === null,
                'can_edit_slug' => $row === null || ($row->archived_at === null && $row->published_version === null),
                'limits' => ['title' => 200, 'summary' => 1000, ...$this->content->bodyLimits(),
                    'taxonomy' => 30, 'health_references' => 30, 'source_links' => 20, 'reason' => 1000]]
                + ($hold === null ? [] : ['import_publication_hold' => ['codes' => $hold['codes'], 'digest' => $hold['digest'], 'reconcilable' => $hold['reconcilable']]])
                + ($selection === null ? [] : ['import' => $this->import->context($selection, (int) $state->revision, $actor)]);
        });
    }

    public function save(Request $request, ?string $id): array
    {
        abort_if($request->query(), 422);
        // Read the original JSON so global trimming cannot hide invalid control bytes.
        abort_unless($request->isJson() && strlen($request->getContent()) <= ArticleBodyPolicy::MAX_JSON_BYTES, 422);
        $input = json_decode($request->getContent(), true, 20);
        abort_unless(is_array($input) && ! array_is_list($input), 422);
        [$input, $importSelection] = $this->importPackage->input($request, $input, 'post', $id === null);
        abort_if($importSelection !== null && strlen(json_encode($input, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR))
            > ArticleBodyPolicy::MAX_JSON_BYTES, 422);
        $reconcile = array_key_exists('import_holds_reconciled', $input);
        abort_if($reconcile && ($input['import_holds_reconciled'] !== true || $id === null || $importSelection !== null
            || !in_array($input['intent'] ?? null, ['publish', 'schedule'], true)), 422);
        $audienceEnabled = config('article_content.audience_enabled') === true;
        $presenceEnabled = app(ArticleAudienceIndex::class)->presenceEnabled();
        $languages = $audienceEnabled ? ArticleAudience::LANGUAGES : ArticleAudience::LEGACY_LANGUAGES;
        abort_if($audienceEnabled && ! app(ArticleAudienceIndex::class)->available(), 503);
        $rules = ['expected_revision' => 'required|string|regex:/\A[a-f0-9]{64}\z/', 'confirmed' => 'sometimes|accepted',
            'reason' => 'sometimes|string|max:1000', 'slug' => 'required|string|regex:/\A[a-z0-9][a-z0-9-]{1,158}[a-z0-9]\z/',
            'translations' => 'sometimes|array:'.implode(',', $languages), 'health_references' => 'sometimes|array|max:30', 'source_links' => 'sometimes|array|max:20',
            'presentation' => 'sometimes|array:publication,thumbnail,inline', 'intent' => 'sometimes|required|in:draft,publish,schedule',
            'editorial_confirmed' => 'sometimes|accepted', 'import_holds_reconciled' => 'sometimes|accepted',
            'taxonomy' => 'sometimes|array|max:30', 'taxonomy.*' => 'required|array:id,kind',
            'taxonomy.*.id' => 'required|string|ulid', 'taxonomy.*.kind' => 'required|in:category,topic,tag'];
        $rules['pdf_upload_id'] = 'sometimes|required|string|ulid';
        $allowed = ['pdf_upload_id', 'expected_revision', 'confirmed', 'reason', 'slug', 'translations', 'health_references', 'source_links', 'taxonomy', 'presentation', 'intent', 'editorial_confirmed', 'import_holds_reconciled'];
        if ($audienceEnabled && !$presenceEnabled) {
            $allowed[] = 'audience_language';
            $rules['audience_language'] = 'required|string|in:'.implode(',', $languages);
        }
        abort_if(array_diff(array_keys($input), $allowed) !== [], 422);
        if (($input['intent'] ?? null) === 'schedule') {
            abort_unless(config('article_content.presentation_enabled') === true && config('article_content.scheduling_enabled') === true
                && ArticleDuePublisher::available(), 503);
            app(ArticleScheduleState::class)->requireSchema();
        }
        if (array_key_exists('presentation', $input)) {
            abort_unless(config('article_content.presentation_enabled') === true && Schema::hasColumn('article_versions', 'presentation'), 503);
        }
        $data = validator($input, $rules)->validate();
        $reason = $data['reason'] ?? ($reconcile ? 'Staff confirmed the retained source-import publication holds were reviewed and resolved for this edited version.' : 'Article editor action: '.($data['intent'] ?? 'draft').'.');
        abort_unless(mb_check_encoding($reason, 'UTF-8') && ! preg_match('/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/', $reason)
            && preg_match('/[^\s\p{Z}\p{Cf}]/u', $reason), 422);
        $selected = $data['taxonomy'] ?? [];
        abort_unless(array_is_list($selected), 422);
        $seen = [];
        foreach ($selected as &$selection) {
            $selection['id'] = strtolower($selection['id']);
            abort_if(isset($seen[$selection['id']]), 422);
            $seen[$selection['id']] = true;
        }
        unset($selection);
        usort($selected, fn ($a, $b) => strcmp($a['id'], $b['id']));

        // No automatic transaction replay; uncertain delivery requires a fresh context/read.
        return DB::transaction(function () use ($request, $id, $data, $reason, $selected, $importSelection, $audienceEnabled, $presenceEnabled, $languages, $reconcile) {
            [$state, $actor, $row, $before] = $this->locked($request, $id);
            $hold = $row === null ? null : ArticleImport::publicationHoldInfo((int) $row->id);
            if ($audienceEnabled) {
                app(ArticleAudienceIndex::class)->requirePublishedReady();
            }
            abort_unless(hash_equals($this->revision($state, $actor, $before, $hold), $data['expected_revision']), 409);
            abort_if($row !== null && $row->archived_at !== null, 409);
            abort_if($reconcile && $hold === null, 422);
            abort_if($reconcile && !$hold['reconcilable'], 409);
            $attempt = $importSelection === null ? null : $this->import->begin($importSelection, (int) $state->revision, $actor);
            if ($attempt !== null) {
                if ($attempt['replayed']) {
                    return $this->reader->read($request, 'article', $attempt['target']['public_id'])['data'] + ['import' => $attempt];
                }
                $selected = $attempt['terms'];
                usort($selected, fn ($a, $b) => strcmp($a['id'], $b['id']));
            }
            $contentInput = array_intersect_key($data, array_flip(['translations', 'health_references', 'source_links', 'presentation', 'audience_language']));
            $hasMedia = ($data['presentation']['thumbnail'] ?? null) !== null || ($data['presentation']['inline'] ?? []) !== [];
            if ($hasMedia) {
                try {
                    $contentInput['presentation'] = app(ArticleMediaReferences::class)->resolve($data['presentation'], $languages);
                } catch (\InvalidArgumentException) {
                    throw \Illuminate\Validation\ValidationException::withMessages(['presentation' => 'Invalid editorial media references.']);
                }
            }
            $prepared = $this->content->prepare($contentInput, $presenceEnabled ? 5 : null, $hasMedia);
            // An old client must not silently discard a newer version's preferences/media manifest.
            abort_if(($before['working']['schema_version'] ?? 1) >= 3 && $prepared['schema_version'] < 3, 409);
            // Do not downgrade an audience-bound historical version through an older writer.
            abort_if(($before['working']['schema_version'] ?? 1) >= 4 && $prepared['schema_version'] < 4, 409);
            abort_if(($before['working']['schema_version'] ?? 1) === 5 && $prepared['schema_version'] < 5, 409);
            abort_if(isset($before['working']['presentation']) && ! isset($prepared['presentation']), 409);
            abort_if($row !== null && $row->published_version !== null && $row->slug !== $data['slug'], 409);
            abort_if(DB::table('articles')->where('slug', $data['slug'])->when($row !== null, fn ($q) => $q->where('id', '<>', $row->id))->exists(), 409);
            [$snapshots, $links] = $this->taxonomy($selected);
            $hash = $this->content->hash($prepared, $snapshots);
            $unchanged = $before !== null && $before['slug'] === $data['slug'] && hash_equals($before['working']['content_hash'], $hash);
            if ($unchanged && !isset($data['pdf_upload_id'])) {
                abort_unless(in_array($data['intent'] ?? null, ['publish', 'schedule'], true), 409);

                if ($reconcile) {
                    ArticleImport::reconcile($request, $actor, $row, $before, $hold, trim($reason));
                }
                return app(ArticleComposer::class)->finish($request, $before, $data['intent'], trim($reason));
            }
            $version = ($row === null ? 0 : (int) $row->working_version) + 1;
            $this->snapshots->require($version <= 4294967295 && (int) $state->revision < 9007199254740991);
            $now = now();
            $articleId = $row?->id ?? DB::table('articles')->insertGetId(['public_id' => strtolower((string) Str::ulid()), 'slug' => $data['slug'],
                'author_user_id' => $actor->id, 'working_version' => 0, 'working_state' => 'draft', 'created_at' => $now, 'updated_at' => $now]);
            $versionId = DB::table('article_versions')->insertGetId(['public_id' => strtolower((string) Str::ulid()), 'article_id' => $articleId,
                'version' => $version, 'schema_version' => $prepared['schema_version'], 'translations' => json_encode((object) $prepared['translations'], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR),
                'health_catalog_version' => $prepared['health_catalog_version'], 'health_references' => json_encode($prepared['health_references'], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR),
                'source_links' => json_encode($prepared['source_links'], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR), 'content_hash' => $hash, 'actor_user_id' => $actor->id, 'recorded_at' => $now]
                + (isset($prepared['presentation']) ? ['presentation' => json_encode($prepared['presentation'], JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR)] : [])
                + ($prepared['schema_version'] === 4 ? ['audience_language' => $prepared['audience_language']] : []));
            app(ArticlePdfUploads::class)->bind($request, $actor, (int) $articleId, $version,
                $row === null ? null : (int) $row->working_version, $data['pdf_upload_id'] ?? null, $prepared);
            foreach ($links as $link) {
                DB::table('article_version_terms')->insert(['article_version_id' => $versionId] + $link);
            }
            if (isset($prepared['presentation'])) {
                app(ArticleMediaReferences::class)->store($articleId, $version, $prepared['presentation'], $languages);
            }
            $audienceIndex = app(ArticleAudienceIndex::class);
            if ($audienceIndex->available()) {
                $audienceIndex->record(DB::table('article_versions')->find($versionId));
            }
            DB::table('articles')->where('id', $articleId)->update(['slug' => $data['slug'], 'working_version' => $version, 'working_state' => 'draft',
                'reviewed_version' => null, 'reviewed_hash' => null, 'reviewed_by_user_id' => null, 'reviewed_at' => null, 'updated_at' => $now]);
            app(ArticleScheduleState::class)->invalidate($request, $actor, DB::table('articles')->find($articleId), 'draft_changed');
            DB::table('article_catalog_state')->where('id', 1)->update(['revision' => (int) $state->revision + 1, 'updated_at' => $now]);
            $stored = DB::table('articles')->find($articleId);
            $after = $this->reader->read($request, 'article', $stored->public_id)['data'];
            $subject = new Article;
            $subject->setRawAttributes((array) $stored, true);
            $subject->exists = true;
            $audit = $this->audit->log($request, $actor, $row === null ? 'admin.article.created' : 'admin.article.draft_saved', $subject, 'high',
                $before === null ? null : $this->auditSnapshot($before), $this->auditSnapshot($after),
                batchId: $attempt['run_id'] ?? null, reason: trim($reason));
            if ($attempt !== null) {
                return $after + ['import' => $this->import->complete($importSelection, $attempt['run_id'], (int) $articleId, $audit)];
            }

            if ($reconcile) {
                ArticleImport::reconcile($request, $actor, $stored, $after, $hold, trim($reason));
            }
            return app(ArticleComposer::class)->finish($request, $after, $data['intent'] ?? 'draft', trim($reason));
        });
    }

    private function locked(Request $request, ?string $id): array
    {
        $state = DB::table('article_catalog_state')->where('id', 1)->lockForUpdate()->first();
        $this->snapshots->require($state !== null && (int) $state->revision >= 0 && DB::table('article_catalog_state')->count() === 1);
        $actor = User::query()->select(['id', 'public_id', 'name', 'account_state', 'updated_at'])
            ->whereKey($request->user()->getAuthIdentifier())->lockForUpdate()->first();
        abort_unless($actor !== null && $actor->permitsAuthentication(), 403);
        $actor->setRelation('roles', $actor->roles()->sharedLock()->get());
        abort_unless($actor->canAccessAdminPanel(), 403);
        $row = $id === null ? null : DB::table('articles')->where('public_id', strtolower($id))->lockForUpdate()->first();
        abort_if($id !== null && $row === null, 404);
        $current = $row === null ? null : $this->reader->read($request, 'article', $row->public_id)['data'];

        return [$state, $actor, $row, $current];
    }

    private function revision(object $state, User $actor, ?array $current, ?array $hold): string
    {
        $key = config('app.key');
        $this->snapshots->require(is_string($key) && $key !== '');
        $normalized = json_decode(json_encode($current, JSON_THROW_ON_ERROR), true, 32, JSON_THROW_ON_ERROR);
        $hash = $this->content->hash(['purpose' => 'article-draft-write-v1', 'catalog' => (int) $state->revision, 'current' => $normalized, 'import_hold' => $hold,
            'actor' => [$actor->public_id, $actor->getRawOriginal('updated_at'), $actor->roles->pluck('name')->sort()->values()->all()]]);

        return hash_hmac('sha256', $hash, $key);
    }

    private function taxonomy(array $selected): array
    {
        $snapshots = [];
        $links = [];
        foreach ($selected as $selection) {
            $term = DB::table('article_terms')->where('public_id', $selection['id'])->lockForUpdate()->first();
            abort_unless($term !== null && $term->kind === $selection['kind'] && (bool) $term->is_active, 422);
            $version = $this->termVersion($term);
            $snapshots[] = $this->snapshots->term($term, $version);
            $links[] = ['term_id' => $term->id, 'term_version_id' => $version->id];
            $seen = [$term->id => true];
            for ($depth = 1; $term->parent_id !== null; $depth++) {
                $this->snapshots->require($depth < 64 && ! isset($seen[$term->parent_id]));
                $seen[$term->parent_id] = true;
                $term = DB::table('article_terms')->where('id', $term->parent_id)->lockForUpdate()->first();
                $this->snapshots->require($term !== null && $term->kind === 'category');
                abort_unless((bool) $term->is_active, 422);
                $this->snapshots->term($term, $this->termVersion($term));
            }
        }

        return [$snapshots, $links];
    }

    private function termVersion(object $term): object
    {
        $version = DB::table('article_term_versions')->where('term_id', $term->id)->where('version', $term->current_version)->first();
        $this->snapshots->require($version !== null && (int) DB::table('article_term_versions')->where('term_id', $term->id)->max('version') === (int) $term->current_version);

        return $version;
    }

    private function auditSnapshot(array $article): array
    {
        return ['id' => $article['id'], 'version_id' => $article['working']['id'], 'slug' => $article['slug'],
            'version' => $article['working']['version'], 'content_hash' => $article['working']['content_hash'],
            'working_state' => $article['working_state'], 'published_version' => $article['published']['version'] ?? null,
            'taxonomy_count' => count($article['working']['taxonomy']), 'reference_count' => count($article['working']['health_references']),
            'source_count' => count($article['working']['source_links'])];
    }
}
