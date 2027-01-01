<?php

namespace App\Services\Content;

use App\Models\User;
use App\Services\Content\Import\SapibaArticlePresentation;
use DOMDocument;
use Illuminate\Database\Query\Builder;
use Illuminate\Database\Connection;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Validator;

/** Published-only education reads; staff may browse content, never patient-specific state or staff inventory. */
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
            $staff = $actor->canAccessAdminPanel();
            abort_unless($actor->hasRole('patient') || $staff, 403);
            // Staff browse published content as themselves, never a patient-specific view.
            if ($staff) {
                abort_if(array_key_exists('bookmarked', $request->query()) || array_key_exists('assigned', $request->query()), 403);
            }
            $this->requireAudienceReady();

            $identity=app(ArticleSourceIdentity::class);
            if (!$identity->enabled()) {
                if (!in_array($operation,['articles','taxonomies','education'],true)) abort_unless(is_string($id)&&preg_match('/\A'.ArticleSourceIdentity::ULID.'\z/i',$id),404);
                if ($assetId!==null) abort_unless(preg_match('/\A'.ArticleSourceIdentity::ULID.'\z/i',$assetId),404);
                return $this->readSource($request,$actor,$operation,$id,$assetId);
            }
            abort_unless($this->audienceEnabled(),503);

            [$request,$source,$id,$assetId]=$this->sourceRequest($request,$operation,$id,$assetId,$identity);
            if ($source==='combined') return $operation==='articles'?$this->combinedArticles($request,$actor):$this->combinedTaxonomies($request);
            if ($source==='central') {
                return app(SharedCatalogConnection::class)->read(
                    fn(Connection $connection) => $this->forShared($connection)->readSource($request,$actor,$operation,$id,$assetId)
                );
            }
            return $this->readSource($request,$actor,$operation,$id,$assetId);
        });
    }

    private ?Connection $sharedCatalog = null;

    private function forShared(Connection $connection): self
    {
        $reader=clone $this;
        $reader->sharedCatalog=$connection;
        return $reader;
    }

    private function catalog(): Connection
    {
        return $this->sharedCatalog ?? DB::connection();
    }

    private function publicRef(string $id): string
    {
        return app(ArticleSourceIdentity::class)->encode($this->sharedCatalog===null?'local':'central',$id);
    }

    private function sourceRequest(Request $request,string $operation,?string $id,?string $assetId,ArticleSourceIdentity $identity): array
    {
        $query=$request->query();
        $source=$query['source']??null;
        $isList=in_array($operation,['articles','taxonomies','education'],true);
        abort_if($source!==null&&(!$isList||!in_array($source,['central','local','combined'],true)),422);
        abort_if($source==='combined'&&$operation==='education',422);
        unset($query['source']);
        try {
            if (!$isList) {
                $reference=$identity->decode(strtolower((string)$id));
                $source=$reference['source'];$id=$reference['id'];
            }
            if ($assetId!==null) {
                $reference=$identity->decode(strtolower($assetId));
                abort_unless($reference['source']===$source,404);$assetId=$reference['id'];
            }
            foreach (['category_id','tag_id','version_id','release_id'] as $key) {
                if (!array_key_exists($key,$query)) continue;
                abort_unless(is_string($query[$key]),422);
                $reference=$identity->decode(strtolower($query[$key]));
                if ($source===null||$source==='combined') $source=$reference['source'];
                abort_unless($source===$reference['source'],404);
                $query[$key]=$reference['id'];
            }
        } catch (\InvalidArgumentException) {
            abort(404);
        }
        if($source===null && in_array($operation,['articles','taxonomies'],true) && (app(SharedCatalogMode::class)->read()==='combined'||isset($query['bookmarked'])||isset($query['assigned']))) $source='combined';
        return [$request->duplicate($query),$source??'central',$id,$assetId];
    }

    private function readSource(Request $request,User $actor,string $operation,?string $id,?string $assetId): array
    {
        return match ($operation) {
            'articles' => $this->articles($request,$actor),
            'taxonomies' => $this->taxonomies($request),
            'article' => $this->detail($request,strtolower($id), staffPreview: $actor->canAccessAdminPanel()),
            'media' => $this->media($request,strtolower($id),strtolower($assetId)),
            'documents' => $this->pdfDocuments($request,strtolower($id)),
            'document' => $this->pdfDocuments($request,strtolower($id),strtolower($assetId)),
            'education' => $this->education($request,$id),
            'education-article' => $this->detail($request,strtolower($id),education:true),
        };
    }

    /** Internal owner-only adapter; caller must authenticate a scoped grant before invoking. */
    public function ownerMedia(Request $request,string $id,string $operation): array
    {
        abort_unless(config('article_content.shared_media_owner_enabled')===true&&config('settings.hospital_site')!==true,404);
        $query=$request->query();
        $asset=$query['asset_id']??null;unset($query['asset_id']);
        abort_unless(($operation==='documents'&&$asset===null)||(in_array($operation,['media','document'],true)
            &&is_string($asset)&&preg_match('/\A'.ArticleSourceIdentity::ULID.'\z/',$asset)),404);
        $request=$request->duplicate($query);
        return $this->withPublishedCatalog(function()use($request,$id,$operation,$asset){
            $this->requireAudienceReady();
            return match($operation){
                'media'=>$this->media($request,$id,$asset),
                'documents'=>$this->pdfDocuments($request,$id),
                'document'=>$this->pdfDocuments($request,$id,$asset),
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

    /** Only local reference IDs enter this method; no patient data is sent to central. */
    public function sharedVisibleIds(array $ids,string $language): array
    {
        if ($ids===[]) return [];
        return app(SharedCatalogConnection::class)->read(function(Connection $connection)use($ids,$language) {
            $reader=$this->forShared($connection);
            return $reader->published(null,$language)->whereIn('a.public_id',$ids)->pluck('a.public_id')->all();
        });
    }

    public function requireSharedAssignable(string $id): void
    {
        app(SharedCatalogConnection::class)->read(function(Connection $connection)use($id) {
            $reader=$this->forShared($connection);
            $article=$reader->article($id,null);
            $version=$reader->version($article);
            abort_unless(app(ArticleAudienceIndex::class)->languages($version)!==[],404);
        });
    }

    /** Called in the assignment transaction. A new patient has no saved assignments yet. */
    public function assignmentOptions(Request $request, ?int $patientId): array
    {
        $this->requireAudienceReady();
        $identity=app(ArticleSourceIdentity::class);
        if ($identity->enabled()) {
            $query=$request->query();
            $source=$query['source']??'central';
            abort_unless(in_array($source,['central','local'],true),422);
            unset($query['source']);
            $request=$request->duplicate($query);
            if ($source==='central') return app(SharedCatalogConnection::class)->read(
                fn(Connection $connection)=>$this->forShared($connection)->assignmentOptionsForSource($request,$patientId)
            );
        }
        return $this->assignmentOptionsForSource($request,$patientId);
    }

    private function assignmentOptionsForSource(Request $request, ?int $patientId): array
    {
        $parameters = $this->parameters($request, [
            'q' => 'sometimes|string|max:120|not_regex:/[\x00-\x1f\x7f]/',
            'assigned' => 'sometimes|in:1',
        ], true);
        $language = $parameters['language'] ?? 'en';
        $query = $this->published(language: $language)->orderByDesc('v.recorded_at')->orderByDesc('a.id');
        $sharedAssigned=[];
        if ($this->sharedCatalog!==null) {
            $sharedAssigned=$patientId===null?[]:DB::table('patient_shared_article_refs')->where('user_id',$patientId)->where('kind','assignment')->pluck('article_public_id')->all();
        } else {
            $query->leftJoin('patient_article_assignments as assignment', fn ($join) => $join
                ->on('assignment.article_id', '=', 'a.id')->where('assignment.patient_id', $patientId))
                ->addSelect('assignment.article_id as assigned_article_id');
        }
        if (isset($parameters['q'])) {
            $this->search($query, $parameters['q'], $this->articleSearchColumns($language, titleOnly: true));
        }
        if (isset($parameters['assigned'])) {
            if ($this->sharedCatalog!==null) $query->whereIn('a.public_id',$sharedAssigned); else $query->whereNotNull('assignment.article_id');
        }

        return $this->paginate($query, $parameters, function ($article) use ($parameters,$sharedAssigned) {
            $version = $this->version($article);
            $language = $this->language($version, $parameters['language'] ?? 'en');

            return [
                'id' => $this->publicRef($article->public_id),
                'title' => ((array) $version['translations'])[$language]['title'],
                'content_language' => $language,
                'assigned' => $this->sharedCatalog!==null ? in_array($article->public_id,$sharedAssigned,true) : $article->assigned_article_id !== null,
            ];
        });
    }

    public function assignableArticleId(string $id): int
    {
        $this->requireAudienceReady();
        $article = $this->article($id);
        $version = $this->version($article);
        if ($this->audienceEnabled()) {
            abort_unless(app(ArticleAudienceIndex::class)->languages($version) !== [], 404);
        }

        return (int) $article->id;
    }

    private function parameters(Request $request, array $extra = [], bool $paging = false): array
    {
        $rules = ['language' => 'sometimes|in:'.implode(',', $this->audienceEnabled() ? ArticleAudience::LANGUAGES : ArticleAudience::LEGACY_LANGUAGES)] + $extra + ($paging ? [
            'page' => 'sometimes|integer|min:1|max:10000', 'per_page' => 'sometimes|integer|min:1|max:24',
        ] : []);
        if ($this->audienceEnabled()) {
            $rules['label_language'] = 'sometimes|in:'.implode(',', ArticleAudience::LANGUAGES);
        }
        abort_if(array_diff(array_keys($request->query()), array_keys($rules)) !== [], 422);

        return Validator::make($request->query(), $rules)->validate();
    }

    public function requireAudienceReady(): void
    {
        if ($this->audienceEnabled()) {
            if ($this->sharedCatalog === null) app(ArticleAudienceIndex::class)->requirePublishedReady();
        }
    }

    private function audienceEnabled(): bool
    {
        return config('article_content.audience_enabled') === true;
    }

    private function scopeAudience(Builder $query, string $language): Builder
    {
        return $this->audienceEnabled() ? app(ArticleAudienceIndex::class)->scope($query, $language) : $query;
    }

    private function articleSearchColumns(string $language, bool $titleOnly = false): array
    {
        if (! $this->audienceEnabled()) {
            return $titleOnly ? ['a.slug', 'v.translations->en->title', 'v.translations->fa->title'] : self::ARTICLE_SEARCH_COLUMNS;
        }

        // Language is validated before use as a JSON selector. Other-language retained drafts are not searchable here.
        $columns = ['a.slug', 'v.translations->'.$language.'->title'];

        return $titleOnly ? $columns : [...$columns, 'v.translations->'.$language.'->summary'];
    }

    private function published(?bool $education = false, ?string $language = null): Builder
    {
        $query = $this->catalog()->table('articles as a')->join('article_versions as v', fn ($join) => $join
            ->on('v.article_id', '=', 'a.id')->on('v.version', '=', 'a.published_version'))
            ->whereNull('a.archived_at')->select('a.*');

        if ($language !== null) {
            $this->scopeAudience($query, $language);
        }

        return $education === null ? $query : SapibaEducationCatalog::scope($query, $education);
    }

    private function filterTerm(Builder $query, string $kind, string $id): void
    {
        $query->whereExists(fn (Builder $sub) => $sub->selectRaw('1')->from('article_version_terms as l')
            ->join('article_terms as t', 't.id', '=', 'l.term_id')->whereColumn('l.article_version_id', 'v.id')
            ->where('t.kind', $kind)->where('t.public_id', $id));
    }

    /** Called with an authenticated patient and the catalog locked by the recommendation service. */
    public function recommendationCatalog(string $id, string $categoryId, string $language = 'en'): bool
    {
        $codec=app(ArticleSourceIdentity::class);
        if($codec->enabled()){
            try{$article=$codec->decode($id);$category=$codec->decode($categoryId);}catch(\InvalidArgumentException){abort(404);}
            abort_unless($article['source']===$category['source'],404);
            if($article['source']==='central')return app(SharedCatalogConnection::class)->read(fn(Connection $db)=>$this->forShared($db)->recommendationCatalogNative($article['id'],$category['id'],$language));
            $id=$article['id'];$categoryId=$category['id'];
        }
        return $this->recommendationCatalogNative($id,$categoryId,$language);
    }

    private function recommendationCatalogNative(string $id,string $categoryId,string $language): bool
    {
        $this->requireAudienceReady();
        $article = $this->published(null, $language)->where('a.public_id', $id);
        $this->filterTerm($article, 'category', $categoryId);
        abort_unless($article->exists(), 404);

        return SapibaEducationCatalog::scope($article, true)->exists();
    }

    /** Published recommendation targets in the requested library. */
    public function recommendationPlacements(array $versionIds, ?string $categoryId, bool $education, string $language = 'en'): array
    {
        if ($versionIds === []) {
            return [];
        }
        $this->requireAudienceReady();
        $codec=app(ArticleSourceIdentity::class);
        if($codec->enabled()){
            $category=$categoryId===null?null:$codec->decode($categoryId);
            $groups=$this->groupReferences($versionIds);$visible=[];
            foreach($groups as $source=>$native){
                if($native===[]||($category!==null&&$category['source']!==$source))continue;
                $load=function(self $reader)use($native,$language,$education,$category,$codec,$source){
                    $query=$reader->published($education,$language)->whereIn('v.public_id',$native);
                    if($category!==null)$reader->filterTerm($query,'category',$category['id']);
                    return array_fill_keys(array_map(fn($id)=>$codec->encode($source,$id),$query->pluck('v.public_id')->all()),true);
                };
                $visible+= $source==='central'?app(SharedCatalogConnection::class)->read(fn(Connection $db)=>$load($this->forShared($db))):$load($this);
            }
            return $visible;
        }
        $query = $this->published($education, $language)->whereIn('v.id', $versionIds);
        if ($categoryId !== null) {
            $this->filterTerm($query, 'category', $categoryId);
        }

        return array_fill_keys($query->select('v.id')->pluck('v.id')->all(), true);
    }

    private function groupReferences(array $references): array
    {
        $codec=app(ArticleSourceIdentity::class);
        $groups=['local'=>[],'central'=>[]];
        foreach($references as $value){
            $ref=$codec->decode($value);
            $groups[$ref['source']][]=$ref['id'];
        }
        return $groups;
    }

    /** Store bilingual category references for all of the assessment's regular-library matches. */
    public function assessmentCategories(array $versionIds): array
    {
        if ($versionIds === []) {
            return [];
        }
        $codec=app(ArticleSourceIdentity::class);
        if($codec->enabled()){
            $categories=[];
            foreach($this->groupReferences($versionIds) as $source=>$native){
                if($native===[])continue;
                $load=fn(self $reader)=>$reader->assessmentCategoriesNative($native,true);
                $items=$source==='central'?app(SharedCatalogConnection::class)->read(fn(Connection $db)=>$load($this->forShared($db))):$load($this);
                foreach($items as $item)$categories[$item['id']]=$item+['source'=>$source];
            }
            return array_values($categories);
        }
        return $this->assessmentCategoriesNative($versionIds,false);
    }

    private function assessmentCategoriesNative(array $versionIds,bool $public):array
    {
        $rows = $this->published(false)->whereIn($public?'v.public_id':'v.id', $versionIds)
            ->join('article_version_terms as placement', 'placement.article_version_id', '=', 'v.id')
            ->join('article_terms as category', fn ($join) => $join
                ->on('category.id', '=', 'placement.term_id')->where('category.kind', 'category'))
            ->join('article_term_versions as pinned', fn ($join) => $join
                ->on('pinned.id', '=', 'placement.term_version_id')->on('pinned.term_id', '=', 'category.id'))
            ->select($public?'v.public_id as version_id':'v.id as version_id', 'category.public_id as category_id', 'pinned.labels')
            ->orderBy('category.public_id')->get();

        $placements = [];
        foreach ($rows as $row) {
            $id = $this->publicRef($this->snapshots->publicId($row->category_id));
            $placements[$row->version_id][$id] = ['id' => $id, 'labels' => $this->snapshots->termLabels($row->labels)];
        }

        $categories = [];
        foreach ($versionIds as $version) {
            $categories += $placements[$version] ?? [];
        }

        return array_values($categories);
    }

    public function savedRecommendationCategories(array $categories, string $language, ?string $labelLanguage = null): array
    {
        $codec=app(ArticleSourceIdentity::class);
        if($codec->enabled()){
            $groups=['local'=>[],'central'=>[]];
            foreach($categories as $category){
                $source=$category['source']??'local';
                $ref=isset($category['source'])?$codec->decode($category['id']):['source'=>'local','id'=>$category['id']];
                if($source!==$ref['source']||!isset($groups[$source]))continue;
                $category['id']=$ref['id'];unset($category['source']);$groups[$source][]=$category;
            }
            $result=[];
            foreach($groups as $source=>$items){
                if($items===[])continue;
                $load=fn(self $reader)=>$reader->savedRecommendationCategoriesNative($items,$language,$labelLanguage);
                $result=[...$result,...($source==='central'?app(SharedCatalogConnection::class)->read(fn(Connection $db)=>$load($this->forShared($db))):$load($this))];
            }
            return $result;
        }
        return $this->savedRecommendationCategoriesNative($categories,$language,$labelLanguage);
    }

    private function savedRecommendationCategoriesNative(array $categories,string $language,?string $labelLanguage):array
    {
        if ($this->audienceEnabled() && $categories !== []) {
            $this->requireAudienceReady();
            $visible = $this->published(false, $language)
                ->join('article_version_terms as placement', 'placement.article_version_id', '=', 'v.id')
                ->join('article_terms as category', fn ($join) => $join->on('category.id', '=', 'placement.term_id')->where('category.kind', 'category'))
                ->whereIn('category.public_id', array_column($categories, 'id'));
            $ids = (clone $visible)->select('category.public_id')->distinct()->pluck('category.public_id')->all();
            $categories = array_values(array_filter($categories, fn ($term) => in_array($term['id'], $ids, true)));
            if (app(ArticleDisplayLabels::class)->enabled()) {
                // Historical recommendation labels have no version ID. Use a still-published
                // pin only when the canonical source labels exactly match the saved labels.
                $pins = $visible->join('article_term_versions as pinned', 'pinned.id', '=', 'placement.term_version_id')
                    ->select('category.public_id as category_id', 'pinned.public_id as version_id', 'pinned.labels', 'pinned.version')
                    ->distinct()->orderByDesc('pinned.version')->get()->groupBy('category_id');
                foreach ($categories as &$category) {
                    $source = (array) $category['labels'];
                    ksort($source);
                    $pin = ($pins[$category['id']] ?? collect())->first(fn ($row) => $this->snapshots->termLabels($row->labels) === $source);
                    if ($pin !== null) {
                        $category['version_id'] = $pin->version_id;
                    }
                }
                unset($category);
            }
        }

        return array_map(fn ($term) => $this->term($term, $labelLanguage ?? $language), $categories);
    }

    /** Hydrate only the selected cards. The caller has already verified their publication pins. */
    public function recommendationCards(array $selection, string $language, bool $sourceThumbnails, bool $education, ?string $labelLanguage = null): array
    {
        if ($selection === []) {
            return [];
        }

        $codec=app(ArticleSourceIdentity::class);
        if($codec->enabled()){
            $groups=['local'=>[],'central'=>[]];$cards=[];
            foreach($selection as $article=>$version){
                $a=$codec->decode($article);$v=$codec->decode($version);
                $this->snapshots->require($a['source']===$v['source']);
                $groups[$a['source']][$a['id']]=['version'=>$v['id'],'public'=>$article];
            }
            foreach($groups as $source=>$items){
                if($items===[])continue;
                $load=function(self $reader)use($items,$language,$sourceThumbnails,$education,$labelLanguage){
                    $cards=[];
                    foreach($items as $id=>$item){
                        $article=$reader->article($id,$education,$language);
                        $version=$reader->version($article);
                        $reader->snapshots->require($version['id']===$item['version']);
                        $cards[$item['public']]=$reader->present($article,$language,sourceThumbnails:$sourceThumbnails||$education,coverSizes:$education,version:$version,labelLanguage:$labelLanguage);
                    }
                    return $cards;
                };
                $cards+=$source==='central'?app(SharedCatalogConnection::class)->read(fn(Connection $db)=>$load($this->forShared($db))):$load($this);
            }
            return $cards;
        }
        $articleIds = array_flip($selection);
        $cards = [];
        foreach ($this->catalog()->table('article_versions')->whereIn('id', array_values($selection))->cursor() as $row) {
            $id = $articleIds[$row->id];
            $cards[$id] = $this->present((object) ['public_id' => $id], $language, sourceThumbnails: $sourceThumbnails || $education,
                coverSizes: $education, version: $this->snapshots->version($row,$this->sharedCatalog), labelLanguage: $labelLanguage);
        }
        $this->snapshots->require(count($cards) === count($selection));

        return $cards;
    }

    private function search(Builder $query, string $term, array $columns, ?string $labelVersionColumn = null): void
    {
        $pattern = '%'.strtr(trim($term), ['!' => '!!', '%' => '!%', '_' => '!_']).'%';
        $query->where(function (Builder $nested) use ($pattern, $columns, $labelVersionColumn) {
            foreach ($columns as $column) {
                $nested->orWhereRaw($nested->getGrammar()->wrap($column)." LIKE ? ESCAPE '!'", [$pattern]);
            }
            if ($labelVersionColumn !== null && app(ArticleDisplayLabels::class)->enabled()) {
                $nested->orWhereExists(fn (Builder $labels) => $labels->selectRaw('1')->from('article_term_localized_labels as translated')
                    ->whereColumn('translated.term_version_id', $labelVersionColumn)->whereRaw("translated.label LIKE ? ESCAPE '!'", [$pattern]));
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
        $parameters=$this->articleParameters($request);
        $query=$this->articleQuery($parameters,$owner);
        return $this->paginate($query,$parameters,fn($article)=>$this->articleCard($article,$parameters));
    }

    private function articleParameters(Request $request):array
    {
        return $this->parameters($request,['q'=>self::SEARCH_TERM_RULE,
            'category_id'=>'sometimes|string|ulid','tag_id'=>'sometimes|string|ulid','bookmarked'=>'sometimes|in:1',
            'assigned'=>'sometimes|in:1','source_thumbnails'=>'sometimes|in:1'],true);
    }

    private function articleCard(object $article,array $parameters):array
    {
        return $this->present($article,$parameters['language']??'en',sourceThumbnails:isset($parameters['source_thumbnails']),labelLanguage:$parameters['label_language']??null);
    }

    private function articleQuery(array $parameters,User $owner):Builder
    {
        $language = $parameters['language'] ?? 'en';
        $query = $this->published(language: $language);
        if (isset($parameters['bookmarked'])) {
            abort_unless(Schema::hasTable('patient_article_bookmarks'), 503);
            if ($this->sharedCatalog!==null) {
                $query->whereIn('a.public_id',DB::table('patient_shared_article_refs')->where('user_id',$owner->id)->where('kind','bookmark')->pluck('article_public_id')->all());
            } else {
                $query->whereExists(fn (Builder $sub) => $sub->selectRaw('1')->from('patient_article_bookmarks as b')->whereColumn('b.article_id','a.id')->where('b.user_id',$owner->id));
            }
        }
        if (isset($parameters['assigned'])) {
            abort_unless($owner->roles->pluck('name')->all() === ['patient'], 403);
            abort_unless(Schema::hasTable('patient_article_assignments'), 503);
            if ($this->sharedCatalog!==null) {
                $query->whereIn('a.public_id',DB::table('patient_shared_article_refs')->where('user_id',$owner->id)->where('kind','assignment')->pluck('article_public_id')->all());
            } else {
                $query->whereExists(fn (Builder $sub) => $sub->selectRaw('1')->from('patient_article_assignments as assignment')->whereColumn('assignment.article_id','a.id')->where('assignment.patient_id',$owner->id));
            }
        }
        if (isset($parameters['q'])) {
            $this->search($query, $parameters['q'], $this->articleSearchColumns($language));
        }
        foreach (['category', 'tag'] as $kind) {
            if (isset($parameters[$kind.'_id'])) {
                $this->filterTerm($query, $kind, strtolower($parameters[$kind.'_id']));
            }
        }
        $query->orderByDesc('v.recorded_at');
        if(app(ArticleSourceIdentity::class)->enabled())$query->orderBy('a.public_id');
        else $query->orderByDesc('a.id');
        return $query;
    }

    /** Merge lightweight sorted identities before hydrating at most one page of snapshots. */
    private function combinedArticles(Request $request,User $owner):array
    {
        $parameters=$this->articleParameters($request);
        try{
            return app(SharedCatalogConnection::class)->read(function(Connection $db)use($parameters,$owner){
                $central=$this->forShared($db);
                $localQuery=$this->articleQuery($parameters,$owner);$centralQuery=$central->articleQuery($parameters,$owner);
                $total=$localQuery->count()+$centralQuery->count();
                $page=(int)($parameters['page']??1);$perPage=(int)($parameters['per_page']??12);
                $localRows=(clone $localQuery)->select('a.public_id as ref','v.recorded_at as publication')->lazy(128)->getIterator();
                $centralRows=(clone $centralQuery)->select('a.public_id as ref','v.recorded_at as publication')->lazy(128)->getIterator();
                $selection=SharedCatalogMerge::page($localRows,$centralRows,($page-1)*$perPage,$perPage);
                $items=[];
                foreach($selection as $entry){
                    $reader=$entry['source']==='central'?$central:$this;
                    $items[]=$reader->articleCard($reader->article($entry['ref'],false,$parameters['language']??'en'),$parameters);
                }
                return ['data'=>$items,'meta'=>['pagination'=>['current_page'=>$page,'last_page'=>max(1,(int)ceil($total/$perPage)),'per_page'=>$perPage,'total'=>$total],
                    'shared_catalog'=>['central_available'=>true]]];
            });
        }catch(\Illuminate\Database\QueryException|\RuntimeException){
            $local=$this->articles($request,$owner);
            $local['meta']['shared_catalog']=['central_available'=>false];
            return $local;
        }
    }

    private function combinedTaxonomies(Request $request):array
    {
        $parameters=$this->parameters($request,['kind'=>'required|in:category,tag','q'=>self::SEARCH_TERM_RULE,'options'=>'sometimes|in:1'],true);
        // Category selectors are already bounded by the published taxonomy catalog.
        try{
            return app(SharedCatalogConnection::class)->read(function(Connection $db)use($request,$parameters){
                $central=$this->forShared($db);
                if(isset($parameters['options'])){
                    $local=$this->taxonomies($request)['data'];$shared=$central->taxonomies($request)['data'];
                    return ['data'=>[...$local,...$shared],'meta'=>['shared_catalog'=>['central_available'=>true]]];
                }
                $page=(int)($parameters['page']??1);$perPage=(int)($parameters['per_page']??12);
                $query=$request->query();$query['page']=1;$query['per_page']=$perPage;
                $first=$request->duplicate($query);
                $local=$this->taxonomies($first);$remote=$central->taxonomies($first);
                $localCount=$local['meta']['pagination']['total'];$remoteCount=$remote['meta']['pagination']['total'];
                $total=$localCount+$remoteCount;$offset=($page-1)*$perPage;
                $items=[];
                // Stable source order, then native public ID. Fetch no more than one page per source.
                foreach([[$this,$localCount],[$central,$remoteCount]] as [$reader,$count]){
                    if($offset>=$count){$offset-=$count;continue;}
                    $sourcePage=(int)floor($offset/$perPage)+1;
                    $query['page']=$sourcePage;
                    $chunk=$reader->taxonomies($request->duplicate($query))['data'];
                    $items=[...$items,...array_slice($chunk,$offset%$perPage,$perPage-count($items))];
                    if(count($items)<$perPage&&$offset%$perPage!==0&&$sourcePage*$perPage<$count){
                        $query['page']=$sourcePage+1;$chunk=$reader->taxonomies($request->duplicate($query))['data'];
                        $items=[...$items,...array_slice($chunk,0,$perPage-count($items))];
                    }
                    $offset=0;if(count($items)>=$perPage)break;
                }
                return ['data'=>$items,'meta'=>['pagination'=>['current_page'=>$page,'last_page'=>max(1,(int)ceil($total/$perPage)),'per_page'=>$perPage,'total'=>$total],'shared_catalog'=>['central_available'=>true]]];
            });
        }catch(\RuntimeException){
            $local=$this->taxonomies($request);$local['meta']['shared_catalog']=['central_available'=>false];return $local;
        }
    }

    private function taxonomies(Request $request): array
    {
        $parameters = $this->parameters($request, ['kind' => 'required|in:category,tag',
            'q' => self::SEARCH_TERM_RULE, 'options' => 'sometimes|in:1'], true);
        if (isset($parameters['options'])) {
            abort_if($parameters['kind'] !== 'category' || array_intersect(['q', 'page', 'per_page'], array_keys($parameters)) !== [], 422);
        }
        $references = $this->catalog()->table('article_version_terms as l')->join('article_versions as v', 'v.id', '=', 'l.article_version_id')
            ->join('articles as a', fn ($join) => $join->on('a.id', '=', 'v.article_id')->on('a.published_version', '=', 'v.version'))
            ->join('article_term_versions as pinned', 'pinned.id', '=', 'l.term_version_id')->whereNull('a.archived_at')
            ->select('l.term_id')->selectRaw('MAX(pinned.version) as pinned_version')->groupBy('l.term_id');
        $this->scopeAudience($references, $parameters['language'] ?? 'en');
        $labelLanguage = $parameters['label_language'] ?? $parameters['language'] ?? 'en';
        SapibaEducationCatalog::scope($references, false);
        $query = $this->catalog()->query()->fromSub($references, 'refs')->join('article_terms as t', 't.id', '=', 'refs.term_id')
            ->join('article_term_versions as tv', fn ($join) => $join->on('tv.term_id', '=', 't.id')->on('tv.version', '=', 'refs.pinned_version'))
            ->where('t.kind', $parameters['kind'])->select('t.*', 'tv.id as pinned_id')->orderBy('t.public_id');
        if (isset($parameters['q'])) {
            $this->search($query, $parameters['q'], ['tv.labels->en', 'tv.labels->fa'], 'tv.id');
        }

        if (isset($parameters['options'])) {
            return ['data' => $query->select('t.public_id', 'tv.labels', 'tv.public_id as version_id')->get()->map(fn ($term) => $this->term([
                'id' => $this->snapshots->publicId($term->public_id),
                'labels' => $this->snapshots->termLabels($term->labels), 'version_id' => $term->version_id,
            ], $labelLanguage))->all()];
        }

        return $this->paginate($query, $parameters, function ($term) use ($labelLanguage) {
            $pinned = $this->catalog()->table('article_term_versions')->where('id', $term->pinned_id)->first();
            $snapshot = $this->snapshots->term($term, $pinned,$this->sharedCatalog);

            return $this->term($snapshot, $labelLanguage);
        });
    }

    private function education(Request $request, string $section): array
    {
        $parameters = $this->parameters($request, ['category_id' => 'required_with:q|string|ulid',
            'cover_sizes' => 'sometimes|in:1', 'q' => self::SEARCH_TERM_RULE], true);
        $language = $parameters['language'] ?? 'en';
        $categoryId = isset($parameters['category_id']) ? strtolower($parameters['category_id']) : null;
        $educationCatalog=app(SapibaEducationCatalog::class);
        if($this->sharedCatalog!==null) $educationCatalog=$educationCatalog->forShared($this->sharedCatalog);
        $category = $educationCatalog->categoryPage($this->published(education: true, language: $language), $section, $categoryId, $parameters['label_language'] ?? $language, strictAudience: $this->audienceEnabled());
        $articles = $category['articles']->orderByDesc('v.recorded_at')->orderByDesc('a.id');
        if (isset($parameters['q'])) {
            $this->search($articles, $parameters['q'], $this->articleSearchColumns($language));
        }

        $page = $this->paginate($articles, $parameters, fn ($article) => $this->present($article, $language,
            sourceThumbnails: true, coverSizes: isset($parameters['cover_sizes']), labelLanguage: $parameters['label_language'] ?? null));
        $encodeTerm = fn($term)=>array_replace($term,['id'=>$this->publicRef($term['id'])]);
        $page['meta']['education'] = ['trail' => array_map($encodeTerm,$category['trail']), 'children' => array_map($encodeTerm,$category['children'])];

        return $page;
    }

    private function article(string $id, ?bool $education = false, ?string $language = null): object
    {
        $article = $this->published($education, $language)->where('a.public_id', $id)->first();
        abort_unless($article !== null, 404);

        return $article;
    }

    private function version(object $article): array
    {
        $row = $this->catalog()->table('article_versions')->where('article_id', $article->id)->where('version', $article->published_version)->first();
        $this->snapshots->require($row !== null);
        $version = $this->snapshots->version($row,$this->sharedCatalog);
        $this->snapshots->require($version['publishable_languages'] !== []);

        return $version;
    }

    private function language(array $version, string $requested): string
    {
        if ($this->audienceEnabled() || $version['schema_version'] >= 4) {
            app(ArticleAudienceIndex::class)->requireLanguage($version, $requested);

            return $requested;
        }

        return in_array($requested, $version['publishable_languages'], true) ? $requested : $version['publishable_languages'][0];
    }

    private function term(array $term, string $language): array
    {
        $labels = (array) ($term['display_labels'] ?? $term['labels']);
        if (! isset($term['display_labels']) && isset($term['version_id'])) {
            $labels = app(ArticleDisplayLabels::class)->augment($labels, $term['version_id'],$this->sharedCatalog);
        }

        return ['id' => $this->publicRef($term['id']), 'label' => ($labels[$language] ?? '') ?: (($labels[$language === 'en' ? 'fa' : 'en'] ?? '') ?: (($labels['fa'] ?? '') ?: ($labels['ar'] ?? '')))];
    }

    private function image(object $article, array $version, array $reference, string $language, string $alt = ''): ?array
    {
        if (config('article_content.media_enabled') !== true) return null;
        if ($this->sharedCatalog!==null && !app(SharedCatalogMediaBridge::class)->available()) return null;
        $asset = $this->catalog()->table('article_media_assets')->where('public_id', $reference['id'])->first();
        if ($asset === null || $this->eligibility->snapshot($asset) !== $reference
            || ($this->sharedCatalog===null && $this->eligibility->blocker($asset) !== null)) {
            return null;
        }

        return $this->imageCard($article, $version, $reference, $language, $alt);
    }

    private function imageCard(object $article, array $version, array $reference, string $language, string $alt = ''): array
    {
        return ['content_path' => '/api/my/articles/'.$this->publicRef($article->public_id).'/media/'.$this->publicRef($reference['id']).'?'.http_build_query([
            'version_id' => $this->publicRef($version['id']), 'language' => $language,
        ]), 'alt' => $alt, 'width' => $reference['width'], 'height' => $reference['height']];
    }

    private function present(object $article, string $requested, bool $detail = false, bool $sourceThumbnails = false, bool $coverSizes = false, ?array $version = null, ?string $labelLanguage = null): array
    {
        $version ??= $this->version($article);
        $language = $this->language($version, $requested);
        $translation = ((array) $version['translations'])[$language];
        $thumbnail = $version['presentation']['thumbnail'] ?? null;
        $source = $detail || ($sourceThumbnails && $thumbnail === null) ? $this->sapiba->article($article->public_id) : [];
        $result = ['id' => $this->publicRef($article->public_id), 'version_id' => $this->publicRef($version['id']), 'title' => $translation['title'],
            'summary' => $translation['summary'], 'content_language' => $language, 'fallback_used' => $language !== $requested,
            'categories' => [], 'tags' => [], 'thumbnail' => $thumbnail === null ? null
                : $this->image($article, $version, $thumbnail['asset'], $language, $thumbnail['alt'][$language] ?? '')];
        if ($sourceThumbnails && $thumbnail === null) {
            $local = $this->sharedCatalog===null ? $this->sapiba->localThumbnail($article->public_id) : null;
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
                $result[$term['kind'] === 'category' ? 'categories' : 'tags'][] = $this->term($term, $labelLanguage ?? $requested);
            }
        }
        if ($detail) {
            $images = [];
            foreach ($version['presentation']['inline'] ?? [] as $reference) {
                if ($reference['language'] === $language) {
                    $images[$reference['asset']['id']] = $this->image($article, $version, $reference['asset'], $language);
                }
            }
            $author = $this->sharedCatalog!==null ? $article->author_display_name : $this->catalog()->table('users')->where('id', $article->author_user_id)->value('name');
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

    private function detail(Request $request, string $id, bool $education = false, bool $staffPreview = false): array
    {
        $parameters = $this->parameters($request, [
            'include_related' => 'required_with:category_id|in:1', 'category_id' => 'sometimes|string|ulid',
        ] + ($education ? ['cover_sizes' => 'sometimes|in:1'] : ['source_thumbnails' => 'sometimes|in:1']));
        $language = $parameters['language'] ?? 'en';
        // Staff Preview links address the published article directly, including education-tagged
        // articles. Never broaden the normal patient library, its deep links or related results.
        if ($staffPreview && !$education) {
            $education = $this->published(true, $language)->where('a.public_id', $id)->exists();
        }
        $sourceThumbnails = $education || isset($parameters['source_thumbnails']);
        $coverSizes = isset($parameters['cover_sizes']);
        $labelLanguage = $parameters['label_language'] ?? $language;
        $data = $this->present($this->article($id, $education, $language), $language, true, $sourceThumbnails, $coverSizes, labelLanguage: $labelLanguage);
        if (isset($parameters['include_related'])) {
            $categories = array_column($data['categories'], 'id');
            $requested = isset($parameters['category_id']) ? $this->publicRef(strtolower($parameters['category_id'])) : '';
            $categoryId = in_array($requested, $categories, true) ? $requested : ($categories[0] ?? null);
            $items = [];
            if ($categoryId !== null) {
                $query = $this->published($education, $language)->where('a.public_id', '!=', $id);
                $this->filterTerm($query, 'category', app(ArticleSourceIdentity::class)->decode($categoryId)['id']);
                $items = $query->orderByDesc('v.recorded_at')->orderByDesc('a.id')->limit(12)->get()
                    ->map(fn ($article) => $this->present($article, $language, sourceThumbnails: $sourceThumbnails, coverSizes: $coverSizes, labelLanguage: $labelLanguage))->all();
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

    private function pdfDocuments(Request $request, string $id, ?string $assetId = null): array
    {
        $rules = ['version_id' => 'required|string|ulid'];
        if ($assetId !== null) {
            $rules['release_id'] = 'required|string|ulid';
        }
        $parameters = $this->parameters($request, $rules);
        $article = $this->article($id, education: null, language: $parameters['language'] ?? 'en');
        $version = $this->version($article);
        abort_unless($version['id'] === strtolower($parameters['version_id']), 404);
        $language = $this->language($version, $parameters['language'] ?? 'en');
        if ($this->sharedCatalog!==null) return app(SharedCatalogMediaBridge::class)->fetch($assetId===null?'documents':'document',$id,$version['id'],$language,$assetId,$parameters['release_id']??null);
        $reader = app(ArticlePdfRead::class);
        if ($assetId === null) {
            return ['data' => $reader->list($article, $version, $language)];
        }

        return $reader->open($article, $version, $language, strtolower($parameters['release_id']), $assetId);
    }

    private function media(Request $request, string $id, string $assetId): array
    {
        $parameters = $this->parameters($request, ['version_id' => 'required|string|ulid']);
        $article = $this->article($id, education: null, language: $parameters['language'] ?? 'en');
        $version = $this->version($article);
        abort_unless($version['id'] === strtolower($parameters['version_id']), 404);
        if ($this->sharedCatalog!==null) return app(SharedCatalogMediaBridge::class)->fetch('media',$id,$version['id'],$this->language($version,$parameters['language']??'en'),$assetId);
        // Source thumbnails are also publication- and audience-bound; authorize before opening bytes.
        $language = $this->language($version, $parameters['language'] ?? 'en');
        if (! isset($version['presentation']['thumbnail'])) {
            $local = $this->sapiba->openLocalThumbnail($article->public_id, $assetId);
            if ($local !== null) {
                return $local;
            }
        }
        abort_unless(config('article_content.media_enabled') === true, 404);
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
        $asset = $this->catalog()->table('article_media_assets')->where('public_id', $assetId)->sharedLock()->first();
        abort_unless($asset !== null && $this->eligibility->snapshot($asset) === $reference && $this->eligibility->blocker($asset) === null, 404);

        return ['stream' => $this->storage->copy($asset), 'mime' => $asset->mime_type, 'bytes' => (int) $asset->size_bytes];
    }
}
