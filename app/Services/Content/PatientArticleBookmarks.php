<?php

namespace App\Services\Content;

use App\Models\Article;
use App\Models\User;
use App\Services\AuditLogger;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

final class PatientArticleBookmarks
{
    private const LIMIT = 1000;

    public function __construct(private readonly PatientArticleRead $reader, private readonly AuditLogger $audit) {}

    public function handle(Request $request, ?string $articleId = null): array
    {
        abort_unless(config('article_content.enabled') === true && Schema::hasTable('patient_article_bookmarks'), 503);
        $strict = config('article_content.audience_enabled') === true;
        $language = 'en';
        if ($articleId === null && $strict) {
            abort_if(array_diff(array_keys($request->query()), ['language']) !== [], 422);
            $language = $request->query('language', 'en');
        } else {
            abort_if($request->query() !== [], 422);
        }
        if ($articleId !== null) {
            $fields = $strict ? ['saved', 'language'] : ['saved'];
            abort_unless(array_diff(array_keys($request->all()), $fields) === [] && is_bool($request->input('saved')), 422);
            if ($strict) {
                $language = $request->input('language', 'en');
            }
        }
        abort_unless(in_array($language, ArticleAudience::LANGUAGES, true), 422);

        return DB::transaction(function () use ($request, $articleId, $strict, $language) {
            abort_unless(DB::table('article_catalog_state')->where('id', 1)->sharedLock()->first() !== null, 503);
            $actor = User::query()->whereKey($request->user()->getAuthIdentifier())->lockForUpdate()->first();
            abort_unless($actor !== null && $actor->permitsAuthentication(), 403);
            $roles = $actor->roles()->sharedLock()->pluck('name')->all();
            abort_unless($roles === ['patient'], 403);
            $identity=app(ArticleSourceIdentity::class);
            $shared=$identity->enabled();
            $sharedRefs=DB::table('patient_shared_article_refs')->where('user_id',$actor->id)->where('kind','bookmark');
            if (!$shared && $articleId!==null) abort_unless(preg_match('/\A'.ArticleSourceIdentity::ULID.'\z/i',$articleId),404);
            if ($shared && $articleId!==null) {
                try{$ref=$identity->decode(strtolower($articleId));}catch(\InvalidArgumentException){abort(404);}
                if($ref['source']==='central') return $this->sharedBookmark($request,$actor,$ref['id'],$language,$sharedRefs);
                $articleId=$ref['id'];
            }
            $bookmarks = DB::table('patient_article_bookmarks')->where('user_id', $actor->id);
            if ($articleId === null) {
                $query = $bookmarks->join('articles as a', 'a.id', '=', 'patient_article_bookmarks.article_id');
                if ($strict) {
                    $this->reader->requireAudienceReady();
                    $query->join('article_versions as v', fn ($join) => $join->on('v.article_id', '=', 'a.id')->on('v.version', '=', 'a.published_version'))
                        ->whereNull('a.archived_at');
                    app(ArticleAudienceIndex::class)->scope($query, $language);
                }
                $ids = $query->orderBy('patient_article_bookmarks.id')->limit(self::LIMIT + 1)->pluck('a.public_id')->all();
                $centralAvailable=true;
                if($shared){
                    $ids=array_map(fn($id)=>$identity->encode('local',$id),$ids);
                    $centralIds=$sharedRefs->orderBy('id')->limit(self::LIMIT+1)->pluck('article_public_id')->all();
                    abort_if(count($centralIds)>self::LIMIT,503);
                    if($centralIds!==[]) {
                        try {$visible=$this->reader->sharedVisibleIds($centralIds,$language);$ids=[...$ids,...$visible];}
                        catch(\RuntimeException){$centralAvailable=false;}
                    }
                }
                abort_if(count($ids) > self::LIMIT, 503);

                return ['owner_id' => $actor->id, 'article_ids' => $ids, 'limit' => self::LIMIT]+($centralAvailable?[]:['central_available'=>false]);
            }

            $saved = $request->boolean('saved');
            $article = Article::query()->where('public_id', strtolower($articleId))->first();
            // Clearing an absent entry is idempotent and does not reveal unpublished articles.
            if (! $saved && ($article === null || ! (clone $bookmarks)->where('article_id', $article->id)->exists())) {
                return ['article_id' => $identity->encode('local',strtolower($articleId)), 'saved' => false];
            }
            if ($saved) {
                $readRequest = $request;
                if ($strict) {
                    // The bookmark body is not a patient-read query; use only the validated language.
                    $readRequest = Request::create('/api/my/articles/'.strtolower($articleId), 'GET', ['language' => $language]);
                    $readRequest->setUserResolver($request->getUserResolver());
                }
                $this->reader->read($readRequest, 'article', $identity->encode('local',strtolower($articleId)));
            }
            abort_unless($article !== null, 404);
            $entry = (clone $bookmarks)->where('article_id', $article->id);
            $before = (clone $entry)->exists();
            if ($before !== $saved) {
                if ($saved) {
                    abort_if((clone $bookmarks)->count() + ($shared ? (clone $sharedRefs)->count() : 0) >= self::LIMIT, 422);
                    DB::table('patient_article_bookmarks')->insert(['user_id' => $actor->id, 'article_id' => $article->id,
                        'created_at' => now(), 'updated_at' => now()]);
                } else {
                    $entry->delete();
                }
                $this->audit->log($request, $actor, 'patient.article.bookmark.updated', $article, 'low', ['saved' => $before], ['saved' => $saved]);
            }

            return ['article_id' => $identity->encode('local',$article->public_id), 'saved' => $saved];
        });
    }

    private function sharedBookmark(Request $request,User $actor,string $id,string $language,\Illuminate\Database\Query\Builder $refs): array
    {
        $saved=$request->boolean('saved');
        $entry=(clone $refs)->where('article_public_id',$id);
        $before=(clone $entry)->exists();
        if ($saved) {
            abort_unless(in_array($id,$this->reader->sharedVisibleIds([$id],$language),true),404);
        }
        if ($before!==$saved) {
            if ($saved) {
                abort_if($refs->count()+DB::table('patient_article_bookmarks')->where('user_id',$actor->id)->count()>=self::LIMIT,422);
                DB::table('patient_shared_article_refs')->insert(['user_id'=>$actor->id,'kind'=>'bookmark','article_public_id'=>$id,'created_at'=>now(),'updated_at'=>now()]);
            } else {
                $entry->delete();
            }
            $this->audit->log($request,$actor,'patient.article.shared_bookmark.updated',$actor,'low',
                ['article_id'=>$id,'saved'=>$before],['article_id'=>$id,'saved'=>$saved]);
        }
        return ['article_id'=>$id,'saved'=>$saved];
    }
}
