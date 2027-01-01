<?php

namespace App\Services\Content;

use App\Models\Article;
use App\Services\AuditLogger;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

final class ArticlePdfReleaseWriter
{
    public function __construct(private readonly ArticlePdfAuthority $authority,private readonly ArticlePdfEligibility $eligibility,
        private readonly ArticlePdfStorage $storage,private readonly ArticleSnapshots $snapshots,private readonly AuditLogger $audit) {}

    private function catalog(): object
    {
        $row=DB::table('article_catalog_state')->where('id',1)->lockForUpdate()->first();
        abort_unless($row!==null && DB::table('article_catalog_state')->count()===1,503);
        return $row;
    }

    /** Explicit source identity prevents title-based links and stale-version imports. */
    public function publishImported(Request $request,string $articleId,string $versionId,string $sourceInstance,int $sourceArticleId,
        int $expectedRevision,array $documents): string
    {
        abort_unless(preg_match('/^[0-7][0-9a-hjkmnp-tv-z]{25}$/D',$articleId)
            && preg_match('/^[0-7][0-9a-hjkmnp-tv-z]{25}$/D',$versionId)
            && in_array($sourceInstance,['sapiba-edu-wordpress','sapiba-profile-wordpress','razavi-amoozeshsalamati-wordpress'],true)
            && $sourceArticleId>0 && $expectedRevision>=0 && array_is_list($documents)
            && count($documents)>0 && count($documents)<=ArticlePdfManifest::MAX_DOCUMENTS,422);
        return DB::transaction(function()use($request,$articleId,$versionId,$sourceInstance,$sourceArticleId,$expectedRevision,$documents){
            $state=$this->catalog();
            $actor=$this->authority->locked($request);
            $article=DB::table('articles')->where('public_id',$articleId)->lockForUpdate()->first();
            abort_unless($article!==null && $article->archived_at===null && $article->published_version!==null,404);
            $version=DB::table('article_versions')->where('article_id',$article->id)->where('version',$article->published_version)->first();
            abort_unless($version!==null && $this->snapshots->version($version)['id']===$versionId,409);
            $binding=DB::table('article_import_bindings')->where('source_instance',$sourceInstance)->where('kind','post')
                ->where('source_id',$sourceArticleId)->sharedLock()->first();
            abort_unless($binding!==null && (int)$binding->article_id===(int)$article->id,409);
            $latest=DB::table('article_pdf_releases')->where('article_id',$article->id)->where('version',$article->published_version)
                ->orderByDesc('revision')->lockForUpdate()->first();
            abort_unless(($latest===null?0:(int)$latest->revision)===$expectedRevision,409);
            $translations=json_decode($version->translations,true,64,JSON_THROW_ON_ERROR);
            $links=[];$manifest=[];$seen=[];
            foreach($documents as $i=>$doc){
                abort_unless(is_array($doc)&&count($doc)===4&&!array_diff(array_keys($doc),['asset_id','language','title','source_url'])
                    && is_string($doc['asset_id'])&&preg_match('/^[0-7][0-9a-hjkmnp-tv-z]{25}$/D',$doc['asset_id'])
                    && in_array($doc['language'],['en','fa'],true)&&isset($translations[$doc['language']])
                    && is_string($doc['title'])&&trim($doc['title'])!==''&&mb_check_encoding($doc['title'],'UTF-8')
                    && mb_strlen($doc['title'])<=200&&!preg_match('/[\x00-\x1f\x7f]/',$doc['title']),422);
                $identity=$doc['asset_id'].':'.$doc['language'];abort_if(isset($seen[$identity]),422);$seen[$identity]=true;
                $asset=DB::table('article_media_assets')->where('public_id',$doc['asset_id'])->lockForUpdate()->first();
                abort_unless($asset!==null && $this->eligibility->freshForRelease($asset),422);
                abort_unless(is_string($doc['source_url']),422);
                $proof=json_decode($asset->validation_evidence,true,12,JSON_THROW_ON_ERROR);
                abort_unless(($proof['source_instance']??null)===$sourceInstance
                    && ($proof['source_key']??null)===ArticlePdfProvenance::key($sourceInstance,$doc['source_url']),422);
                $copy=$this->storage->copy($asset);fclose($copy);
                $links[]=['asset_id'=>$asset->id,'checksum_sha256'=>$asset->checksum_sha256,'position'=>$i+1,'language'=>$doc['language'],'title'=>trim($doc['title'])];
                $manifest[]=['id'=>$asset->public_id,'position'=>$i+1,'language'=>$doc['language'],'title'=>trim($doc['title']),
                    'sha256'=>$asset->checksum_sha256,'bytes'=>(int)$asset->size_bytes];
            }
            $id=strtolower((string)Str::ulid());$revision=$expectedRevision+1;
            $hash=ArticlePdfManifest::hash($versionId,$id,$revision,$manifest);
            $now=now('UTC');
            $releaseId=DB::table('article_pdf_releases')->insertGetId(['public_id'=>$id,'article_id'=>$article->id,
                'version'=>$article->published_version,'revision'=>$revision,'manifest_sha256'=>$hash,'actor_user_id'=>$actor->id,'released_at'=>$now]);
            foreach($links as $link)DB::table('article_pdf_release_links')->insert(['release_id'=>$releaseId]+$link);
            DB::table('article_catalog_state')->where('id',1)->update(['revision'=>(int)$state->revision+1,'updated_at'=>$now]);
            $subject=new Article;$subject->setRawAttributes((array)$article,true);$subject->exists=true;
            $this->audit->log($request,$actor,'admin.article_pdf.release_published',$subject,'high',null,
                ['id'=>$id,'version_id'=>$versionId,'revision'=>$revision,'manifest_sha256'=>$hash,'document_count'=>count($links)],
                reason:'Source-bound PDF annex release.');
            return $id;
        });
    }

    public function revoke(Request $request,string $articleId,string $releaseId): void
    {
        DB::transaction(function()use($request,$articleId,$releaseId){
            $state=$this->catalog();$actor=$this->authority->locked($request);
            $article=DB::table('articles')->where('public_id',$articleId)->lockForUpdate()->first();
            abort_unless($article!==null,404);
            $release=DB::table('article_pdf_releases')->where('article_id',$article->id)->where('version',$article->published_version)
                ->orderByDesc('revision')->lockForUpdate()->first();
            abort_unless($release!==null && $release->public_id===$releaseId && $release->revoked_at===null,409);
            $now=now('UTC');
            DB::table('article_pdf_releases')->where('id',$release->id)->update(['revoked_at'=>$now]);
            DB::table('article_catalog_state')->where('id',1)->update(['revision'=>(int)$state->revision+1,'updated_at'=>$now]);
            $subject=new Article;$subject->setRawAttributes((array)$article,true);$subject->exists=true;
            $this->audit->log($request,$actor,'admin.article_pdf.release_revoked',$subject,'high',null,
                ['id'=>$releaseId,'revision'=>(int)$release->revision,'manifest_sha256'=>$release->manifest_sha256],
                reason:'Revoked current PDF annex without restoring an older release.');
        });
    }
}