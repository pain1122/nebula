<?php

namespace App\Services\Content;

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use UnexpectedValueException;

/** Independently released, immutable annex of the exact current published article version. */
final class ArticlePdfRead
{
    public function __construct(private readonly ArticlePdfManifest $manifest, private readonly ArticlePdfStorage $storage,
        private readonly ArticlePdfEligibility $eligibility) {}

    private function releasedSet(object $article,array $version): ?array
    {
        if (config('editorial_pdf.enabled')!==true) return null;
        foreach (['article_pdf_releases','article_pdf_release_links','article_media_assets'] as $table) {
            abort_unless(Schema::hasTable($table),503);
        }
        $release=DB::table('article_pdf_releases')->where('article_id',$article->id)
            ->where('version',$article->published_version)->orderByDesc('revision')->sharedLock()->first();
        if ($release===null || $release->revoked_at!==null) return null; // Never resurrect a previous release.
        $entries=$this->manifest->entries($release);
        if (!preg_match('/^[0-7][0-9a-hjkmnp-tv-z]{25}$/D',$release->public_id)
            || (int)$release->revision<1
            || !hash_equals($release->manifest_sha256,ArticlePdfManifest::hash($version['id'],$release->public_id,(int)$release->revision,$entries))) {
            throw new UnexpectedValueException('PDF release is unavailable.');
        }
        return ['release'=>$release,'entries'=>$entries];
    }

    public function list(object $article,array $version,string $language): array
    {
        $set=$this->releasedSet($article,$version);
        if ($set===null) return [];
        $result=[];
        $codec=app(ArticleSourceIdentity::class);
        foreach ($set['entries'] as $entry) {
            if ($entry['language']!==$language) continue;
            $result[]=['id'=>$codec->encode('local',$entry['id']),'title'=>$entry['title'],'size_bytes'=>$entry['bytes'],
                'content_path'=>'/api/my/articles/'.$codec->encode('local',$article->public_id).'/documents/'.$codec->encode('local',$entry['id']).'?'.http_build_query([
                    'version_id'=>$codec->encode('local',$version['id']),'release_id'=>$codec->encode('local',$set['release']->public_id),'language'=>$language,
                ])];
        }
        return $result;
    }

    public function open(object $article,array $version,string $language,string $releaseId,string $assetId): array
    {
        $set=$this->releasedSet($article,$version);
        abort_unless($set!==null && $set['release']->public_id===$releaseId,404);
        $entry=collect($set['entries'])->first(fn($e)=>$e['id']===$assetId && $e['language']===$language);
        abort_unless($entry!==null,404);
        $asset=DB::table('article_media_assets')->where('public_id',$assetId)->sharedLock()->first();
        abort_unless($asset!==null && $this->eligibility->released($asset)
            && hash_equals($entry['sha256'],$asset->checksum_sha256),404);
        return ['stream'=>$this->storage->copy($asset),'mime'=>'application/pdf','bytes'=>(int)$asset->size_bytes];
    }
}