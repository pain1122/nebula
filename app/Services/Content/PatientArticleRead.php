<?php

namespace App\Services\Content;

use App\Models\User;
use App\Services\Content\Import\SapibaArticlePresentation;
use DOMDocument;
use Illuminate\Database\Query\Builder;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Validator;

/** Published-only patient reads; never authorizes staff inventory or patient-health access. */
final class PatientArticleRead
{
    private const SEARCH_TERM_RULE = 'sometimes|string|max:120|not_regex:/[\x00-\x1f\x7f]/';

    private const ARTICLE_SEARCH_COLUMNS = ['a.slug', 'v.translations->en->title', 'v.translations->fa->title',
        'v.translations->en->summary', 'v.translations->fa->summary'];

    public function __construct(private readonly ArticleSnapshots $snapshots, private readonly ArticleMediaEligibility $eligibility,
        private readonly ArticleMediaStorage $storage, private readonly SapibaArticlePresentation $sapiba) {}

    public function read(Request $request, string $operation, ?string $id = null, ?string $assetId = null): array
    {
        return $this->withPublishedCatalog(function () use ($request, $operation, $id, $assetId) {
            $actor = User::query()->whereKey($request->user()->getAuthIdentifier())->lockForUpdate()->first();
            abort_unless($actor !== null && $actor->permitsAuthentication(), 403);
            $actor->setRelation('roles', $actor->roles()->sharedLock()->get());
            abort_unless($actor->hasRole('patient'), 403);

            return match ($operation) {
                'articles' => $this->articles($request, $actor),
                'taxonomies' => $this->taxonomies($request),
                'article' => $this->detail($request, strtolower($id)),
                'media' => $this->media($request, strtolower($id), strtolower($assetId)),
                'education' => $this->education($request, $id),
                'education-article' => $this->detail($request, strtolower($id), education: true),
            };
        });
    }

    public function withPublishedCatalog(callable $operation, int $attempts = 1): array
    {
        abort_unless(config('article_content.enabled') === true, 503);
        foreach (['article_catalog_state', 'articles', 'article_versions', 'article_terms', 'article_term_versions', 'article_version_terms'] as $table) {
            abort_unless(Schema::hasTable($table), 503);
        }

        return DB::transaction(function () use ($operation) {
            $catalog = DB::table('article_catalog_state')->sharedLock()->get(['id']);
            $this->snapshots->require($catalog->count() === 1 && (int) $catalog->first()->id === 1);

            return $operation();
        }, $attempts);
    }

    /** Called after the assignment service has checked the doctor and reservation in the catalog transaction. */
    public function assignmentOptions(Request $request, int $patientId): array
    {
        $parameters = $this->parameters($request, [
            'q' => 'sometimes|string|max:120|not_regex:/[\x00-\x1f\x7f]/',
            'assigned' => 'sometimes|in:1',
        ], true);
        $query = $this->published()
            ->leftJoin('patient_article_assignments as assignment', fn ($join) => $join
                ->on('assignment.article_id', '=', 'a.id')
                ->where('assignment.patient_id', $patientId))
            ->addSelect('assignment.article_id as assigned_article_id')
            ->orderByDesc('v.recorded_at')->orderByDesc('a.id');
        if (isset($parameters['q'])) {
            $this->search($query, $parameters['q'], ['a.slug', 'v.translations->en->title', 'v.translations->fa->title']);
        }
        if (isset($parameters['assigned'])) {
            $query->whereNotNull('assignment.article_id');
        }

        return $this->paginate($query, $parameters, function ($article) use ($parameters) {
            $version = $this->version($article);
            $language = $this->language($version, $parameters['language'] ?? 'en');

            return [
                'id' => $article->public_id,
                'title' => ((array) $version['translations'])[$language]['title'],
                'content_language' => $language,
                'assigned' => $article->assigned_article_id !== null,
            ];
        });
    }

    public function assignableArticleId(string $id): int
    {
        $article = $this->article($id);
        $this->version($article);

        return (int) $article->id;
    }

    private function parameters(Request $request, array $extra = [], bool $paging = false): array
    {
        $rules = ['language' => 'sometimes|in:en,fa'] + $extra + ($paging ? [
            'page' => 'sometimes|integer|min:1|max:10000', 'per_page' => 'sometimes|integer|min:1|max:24',
        ] : []);
        abort_if(array_diff(array_keys($request->query()), array_keys($rules)) !== [], 422);

        return Validator::make($request->query(), $rules)->validate();
    }

    private function published(?bool $education = false): Builder
    {
        $query = DB::table('articles as a')->join('article_versions as v', fn ($join) => $join
            ->on('v.article_id', '=', 'a.id')->on('v.version', '=', 'a.published_version'))
            ->whereNull('a.archived_at')->select('a.*');

        return $education === null ? $query : SapibaEducationCatalog::scope($query, $education);
    }

    private function filterTerm(Builder $query, string $kind, string $id): void
    {
        $query->whereExists(fn (Builder $sub) => $sub->selectRaw('1')->from('article_version_terms as l')
            ->join('article_terms as t', 't.id', '=', 'l.term_id')->whereColumn('l.article_version_id', 'v.id')
            ->where('t.kind', $kind)->where('t.public_id', $id));
    }

    /** Called with an authenticated patient and the catalog locked by the recommendation service. */
    public function recommendationCatalog(string $id, string $categoryId): bool
    {
        $article = $this->published(null)->where('a.public_id', $id);
        $this->filterTerm($article, 'category', $categoryId);
        abort_unless($article->exists(), 404);

        return SapibaEducationCatalog::scope($article, true)->exists();
    }

    /** Published recommendation targets in the requested library. */
    public function recommendationPlacements(array $versionIds, ?string $categoryId, bool $education): array
    {
        if ($versionIds === []) {
            return [];
        }
        $query = $this->published($education)->whereIn('v.id', $versionIds);
        if ($categoryId !== null) {
            $this->filterTerm($query, 'category', $categoryId);
        }
        return array_fill_keys($query->select('v.id')->pluck('v.id')->all(), true);
    }

    /** Store bilingual category references for all of the assessment's regular-library matches. */
    public function assessmentCategories(array $versionIds): array
    {
        if ($versionIds === []) {
            return [];
        }
        $rows = $this->published(false)->whereIn('v.id', $versionIds)
            ->join('article_version_terms as placement', 'placement.article_version_id', '=', 'v.id')
            ->join('article_terms as category', fn ($join) => $join
                ->on('category.id', '=', 'placement.term_id')->where('category.kind', 'category'))
            ->join('article_term_versions as pinned', fn ($join) => $join
                ->on('pinned.id', '=', 'placement.term_version_id')->on('pinned.term_id', '=', 'category.id'))
            ->select('v.id as version_id', 'category.public_id as category_id', 'pinned.labels')
            ->orderBy('category.public_id')->get();

        $placements = [];
        foreach ($rows as $row) {
            $id = $this->snapshots->publicId($row->category_id);
            $placements[$row->version_id][$id] = ['id' => $id, 'labels' => $this->snapshots->termLabels($row->labels)];
        }

        $categories = [];
        foreach ($versionIds as $version) {
            $categories += $placements[$version] ?? [];
        }

        return array_values($categories);
    }

    public function savedRecommendationCategories(array $categories, string $language): array
    {
        return array_map(fn ($term) => $this->term($term, $language), $categories);
    }

    /** Hydrate only the selected cards. The caller has already verified their publication pins. */
    public function recommendationCards(array $selection, string $language, bool $sourceThumbnails, bool $education): array
    {
        if ($selection === []) {
            return [];
        }

        $articleIds = array_flip($selection);
        $cards = [];
        foreach (DB::table('article_versions')->whereIn('id', array_values($selection))->cursor() as $row) {
            $id = $articleIds[$row->id];
            $cards[$id] = $this->present((object) ['public_id' => $id], $language, sourceThumbnails: $sourceThumbnails || $education,
                coverSizes: $education, version: $this->snapshots->version($row));
        }
        $this->snapshots->require(count($cards) === count($selection));

        return $cards;
    }

    private function search(Builder $query, string $term, array $columns): void
    {
        $pattern = '%'.strtr(trim($term), ['!' => '!!', '%' => '!%', '_' => '!_']).'%';
        $query->where(function (Builder $nested) use ($pattern, $columns) {
            foreach ($columns as $column) {
                $nested->orWhereRaw($nested->getGrammar()->wrap($column)." LIKE ? ESCAPE '!'", [$pattern]);
            }
        });
    }

    private function paginate(Builder $query, array $parameters, callable $present): array
    {
        $page = $query->paginate((int) ($parameters['per_page'] ?? 12), ['*'], 'page', (int) ($parameters['page'] ?? 1));

        return ['data' => $page->getCollection()->map($present)->all(), 'meta' => ['pagination' => [
            'current_page' => $page->currentPage(), 'last_page' => $page->lastPage(), 'per_page' => $page->perPage(), 'total' => $page->total(),
        ]]];
    }

    private function articles(Request $request, User $owner): array
    {
        $parameters = $this->parameters($request, ['q' => self::SEARCH_TERM_RULE,
            'category_id' => 'sometimes|string|ulid', 'tag_id' => 'sometimes|string|ulid', 'bookmarked' => 'sometimes|in:1',
            'assigned' => 'sometimes|in:1', 'source_thumbnails' => 'sometimes|in:1'], true);
        $query = $this->published();
        if (isset($parameters['bookmarked'])) {
            abort_unless(Schema::hasTable('patient_article_bookmarks'), 503);
            $query->whereExists(fn (Builder $sub) => $sub->selectRaw('1')->from('patient_article_bookmarks as b')
                ->whereColumn('b.article_id', 'a.id')->where('b.user_id', $owner->id));
        }
        if (isset($parameters['assigned'])) {
            abort_unless($owner->roles->pluck('name')->all() === ['patient'], 403);
            abort_unless(Schema::hasTable('patient_article_assignments'), 503);
            $query->whereExists(fn (Builder $sub) => $sub->selectRaw('1')->from('patient_article_assignments as assignment')
                ->whereColumn('assignment.article_id', 'a.id')->where('assignment.patient_id', $owner->id));
        }
        if (isset($parameters['q'])) {
            $this->search($query, $parameters['q'], self::ARTICLE_SEARCH_COLUMNS);
        }
        foreach (['category', 'tag'] as $kind) {
            if (isset($parameters[$kind.'_id'])) {
                $this->filterTerm($query, $kind, strtolower($parameters[$kind.'_id']));
            }
        }
        $query->orderByDesc('v.recorded_at')->orderByDesc('a.id');

        return $this->paginate($query, $parameters, fn ($article) => $this->present($article, $parameters['language'] ?? 'en',
            sourceThumbnails: isset($parameters['source_thumbnails'])));
    }

    private function taxonomies(Request $request): array
    {
        $parameters = $this->parameters($request, ['kind' => 'required|in:category,tag',
            'q' => self::SEARCH_TERM_RULE, 'options' => 'sometimes|in:1'], true);
        if (isset($parameters['options'])) {
            abort_if($parameters['kind'] !== 'category' || array_intersect(['q', 'page', 'per_page'], array_keys($parameters)) !== [], 422);
        }
        $references = DB::table('article_version_terms as l')->join('article_versions as v', 'v.id', '=', 'l.article_version_id')
            ->join('articles as a', fn ($join) => $join->on('a.id', '=', 'v.article_id')->on('a.published_version', '=', 'v.version'))
            ->join('article_term_versions as pinned', 'pinned.id', '=', 'l.term_version_id')->whereNull('a.archived_at')
            ->select('l.term_id')->selectRaw('MAX(pinned.version) as pinned_version')->groupBy('l.term_id');
        SapibaEducationCatalog::scope($references, false);
        $query = DB::query()->fromSub($references, 'refs')->join('article_terms as t', 't.id', '=', 'refs.term_id')
            ->join('article_term_versions as tv', fn ($join) => $join->on('tv.term_id', '=', 't.id')->on('tv.version', '=', 'refs.pinned_version'))
            ->where('t.kind', $parameters['kind'])->select('t.*', 'tv.id as pinned_id')->orderBy('t.public_id');
        if (isset($parameters['q'])) {
            $this->search($query, $parameters['q'], ['tv.labels->en', 'tv.labels->fa']);
        }

        if (isset($parameters['options'])) {
            $language = $parameters['language'] ?? 'en';

            return ['data' => $query->select('t.public_id', 'tv.labels')->get()->map(fn ($term) => $this->term([
                'id' => $this->snapshots->publicId($term->public_id),
                'labels' => $this->snapshots->termLabels($term->labels),
            ], $language))->all()];
        }

        return $this->paginate($query, $parameters, function ($term) use ($parameters) {
            $pinned = DB::table('article_term_versions')->where('id', $term->pinned_id)->first();
            $snapshot = $this->snapshots->term($term, $pinned);

            return $this->term($snapshot, $parameters['language'] ?? 'en');
        });
    }

    private function education(Request $request, string $section): array
    {
        $parameters = $this->parameters($request, ['category_id' => 'required_with:q|string|ulid',
            'cover_sizes' => 'sometimes|in:1', 'q' => self::SEARCH_TERM_RULE], true);
        $language = $parameters['language'] ?? 'en';
        $categoryId = isset($parameters['category_id']) ? strtolower($parameters['category_id']) : null;
        $category = app(SapibaEducationCatalog::class)->categoryPage($section, $categoryId, $language);
        $articles = $this->published(education: true)->whereExists(fn (Builder $link) => $link->selectRaw('1')
            ->from('article_version_terms as placement')->whereColumn('placement.article_version_id', 'v.id')
            ->where('placement.term_id', $category['term_id']))
            ->orderByDesc('v.recorded_at')->orderByDesc('a.id');
        if (isset($parameters['q'])) {
            $this->search($articles, $parameters['q'], self::ARTICLE_SEARCH_COLUMNS);
        }

        $page = $this->paginate($articles, $parameters, fn ($article) => $this->present($article, $language,
            sourceThumbnails: true, coverSizes: isset($parameters['cover_sizes'])));
        $page['meta']['education'] = ['trail' => $category['trail'], 'children' => $category['children']];

        return $page;
    }

    private function article(string $id, ?bool $education = false): object
    {
        $article = $this->published($education)->where('a.public_id', $id)->first();
        abort_unless($article !== null, 404);

        return $article;
    }

    private function version(object $article): array
    {
        $row = DB::table('article_versions')->where('article_id', $article->id)->where('version', $article->published_version)->first();
        $this->snapshots->require($row !== null);
        $version = $this->snapshots->version($row);
        $this->snapshots->require($version['publishable_languages'] !== []);

        return $version;
    }

    private function language(array $version, string $requested): string
    {
        return in_array($requested, $version['publishable_languages'], true) ? $requested : $version['publishable_languages'][0];
    }

    private function term(array $term, string $language): array
    {
        $labels = (array) $term['labels'];

        return ['id' => $term['id'], 'label' => $labels[$language] ?? $labels[$language === 'en' ? 'fa' : 'en'] ?? ''];
    }

    private function image(object $article, array $version, array $reference, string $language, string $alt = ''): ?array
    {
        if (config('article_content.media_enabled') !== true) {
            return null;
        }
        $asset = DB::table('article_media_assets')->where('public_id', $reference['id'])->first();
        if ($asset === null || $this->eligibility->snapshot($asset) !== $reference || $this->eligibility->blocker($asset) !== null) {
            return null;
        }

        return $this->imageCard($article, $version, $reference, $language, $alt);
    }

    private function imageCard(object $article, array $version, array $reference, string $language, string $alt = ''): array
    {
        return ['content_path' => '/api/my/articles/'.$article->public_id.'/media/'.$reference['id'].'?'.http_build_query([
            'version_id' => $version['id'], 'language' => $language,
        ]), 'alt' => $alt, 'width' => $reference['width'], 'height' => $reference['height']];
    }

    private function present(object $article, string $requested, bool $detail = false, bool $sourceThumbnails = false, bool $coverSizes = false, ?array $version = null): array
    {
        $version ??= $this->version($article);
        $language = $this->language($version, $requested);
        $translation = ((array) $version['translations'])[$language];
        $thumbnail = $version['presentation']['thumbnail'] ?? null;
        $source = $detail || ($sourceThumbnails && $thumbnail === null) ? $this->sapiba->article($article->public_id) : [];
        $result = ['id' => $article->public_id, 'version_id' => $version['id'], 'title' => $translation['title'],
            'summary' => $translation['summary'], 'content_language' => $language, 'fallback_used' => $language !== $requested,
            'categories' => [], 'tags' => [], 'thumbnail' => $thumbnail === null ? null
                : $this->image($article, $version, $thumbnail['asset'], $language, $thumbnail['alt'][$language] ?? '')];
        if ($sourceThumbnails && $thumbnail === null) {
            $local = $this->sapiba->localThumbnail($article->public_id);
            if ($local !== null) {
                $result['thumbnail'] = $this->imageCard($article, $version, $local, $language);
                if ($coverSizes && $local['variants'] !== []) {
                    $result['thumbnail']['variants'] = array_map(fn ($size) => $this->imageCard($article, $version, $size, $language), $local['variants']);
                }
            } elseif (isset($source['thumbnail'])) {
                $result['source_thumbnail'] = 'https://profile.sapiba.ir/wp-content/uploads/'.$source['thumbnail'];
            }
        }
        foreach ($version['taxonomy'] as $term) {
            if (in_array($term['kind'], ['category', 'tag'], true)) {
                $result[$term['kind'] === 'category' ? 'categories' : 'tags'][] = $this->term($term, $requested);
            }
        }
        if ($detail) {
            $images = [];
            foreach ($version['presentation']['inline'] ?? [] as $reference) {
                if ($reference['language'] === $language) {
                    $images[$reference['asset']['id']] = $this->image($article, $version, $reference['asset'], $language);
                }
            }
            $author = DB::table('users')->where('id', $article->author_user_id)->value('name');
            $this->snapshots->require(is_string($author));
            $html = $translation['body_html'];
            if ($language === 'fa' && isset($source['version'])) {
                $html = SapibaArticlePresentation::withoutLegacyContents($html);
            }
            $result += ['author' => ['display_name' => $author], 'source_links' => $version['source_links'],
                'body_html' => $this->body($html, $images)];
        }

        return $result;
    }

    private function detail(Request $request, string $id, bool $education = false): array
    {
        $parameters = $this->parameters($request, [
            'include_related' => 'required_with:category_id|in:1', 'category_id' => 'sometimes|string|ulid',
        ] + ($education ? ['cover_sizes' => 'sometimes|in:1'] : ['source_thumbnails' => 'sometimes|in:1']));
        $language = $parameters['language'] ?? 'en';
        $sourceThumbnails = $education || isset($parameters['source_thumbnails']);
        $coverSizes = isset($parameters['cover_sizes']);
        $data = $this->present($this->article($id, $education), $language, true, $sourceThumbnails, $coverSizes);
        if (isset($parameters['include_related'])) {
            $categories = array_column($data['categories'], 'id');
            $requested = strtolower($parameters['category_id'] ?? '');
            $categoryId = in_array($requested, $categories, true) ? $requested : ($categories[0] ?? null);
            $items = [];
            if ($categoryId !== null) {
                $query = $this->published($education)->where('a.public_id', '!=', $id);
                $this->filterTerm($query, 'category', $categoryId);
                $items = $query->orderByDesc('v.recorded_at')->orderByDesc('a.id')->limit(12)->get()
                    ->map(fn ($article) => $this->present($article, $language, sourceThumbnails: $sourceThumbnails, coverSizes: $coverSizes))->all();
            }
            $data['related'] = ['category_id' => $categoryId, 'items' => $items];
        }

        return ['data' => $data];
    }

    private function body(string $html, array $images): string
    {
        $document = new DOMDocument('1.0', 'UTF-8');
        $document->loadHTML('<?xml encoding="UTF-8"><div>'.$html.'</div>', LIBXML_NONET | LIBXML_NOERROR | LIBXML_NOWARNING);
        $root = $document->getElementsByTagName('div')->item(0);
        foreach (iterator_to_array($root->getElementsByTagName('img')) as $image) {
            $source = $image->getAttribute('src');
            $reference = preg_match('~\A/api/admin/article-media/([0-7][0-9a-hjkmnp-tv-z]{25})/content\z~', $source, $match)
                ? ($images[$match[1]] ?? null) : null;
            if ($reference === null) {
                $image->parentNode->removeChild($image);
            } else {
                $image->setAttribute('src', $reference['content_path']);
                $image->setAttribute('class', 'img-fluid');
                $image->setAttribute('loading', 'lazy');
            }
        }
        foreach (iterator_to_array($root->getElementsByTagName('figure')) as $figure) {
            if ($figure->getElementsByTagName('img')->length === 0 && trim($figure->textContent) === '') {
                $figure->parentNode->removeChild($figure);
            }
        }
        $output = '';
        foreach ($root->childNodes as $child) {
            $output .= $document->saveHTML($child);
        }

        ArticleBodyPolicy::readable($output, true);

        return $output;
    }

    private function media(Request $request, string $id, string $assetId): array
    {
        $parameters = $this->parameters($request, ['version_id' => 'required|string|ulid']);
        $article = $this->article($id, education: null);
        $version = $this->version($article);
        abort_unless($version['id'] === strtolower($parameters['version_id']), 404);
        if (! isset($version['presentation']['thumbnail'])) {
            $local = $this->sapiba->openLocalThumbnail($article->public_id, $assetId);
            if ($local !== null) {
                return $local;
            }
        }
        abort_unless(config('article_content.media_enabled') === true, 404);
        $language = $this->language($version, $parameters['language'] ?? 'en');
        $references = [];
        if (isset($version['presentation']['thumbnail']['asset'])) {
            $references[] = $version['presentation']['thumbnail']['asset'];
        }
        foreach ($version['presentation']['inline'] ?? [] as $reference) {
            if ($reference['language'] === $language) {
                $references[] = $reference['asset'];
            }
        }
        $reference = collect($references)->first(fn ($reference) => $reference['id'] === $assetId);
        abort_unless($reference !== null, 404);
        $asset = DB::table('article_media_assets')->where('public_id', $assetId)->sharedLock()->first();
        abort_unless($asset !== null && $this->eligibility->snapshot($asset) === $reference && $this->eligibility->blocker($asset) === null, 404);

        return ['stream' => $this->storage->copy($asset), 'mime' => $asset->mime_type, 'bytes' => (int) $asset->size_bytes];
    }
}
