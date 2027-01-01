<?php

namespace App\Services\Content;

use Illuminate\Support\Facades\DB;
use UnexpectedValueException;

final class ArticlePdfManifest
{
    public const MAX_DOCUMENTS = 30;

    public function __construct(private readonly ArticlePdfEligibility $eligibility) {}

    public function entries(object $release): array
    {
        $links=DB::table('article_pdf_release_links')->where('release_id',$release->id)
            ->orderBy('position')->limit(self::MAX_DOCUMENTS+1)->get();
        if ($links->count()<1 || $links->count()>self::MAX_DOCUMENTS) throw new UnexpectedValueException('PDF release is unavailable.');
        $entries=[];
        foreach ($links as $i=>$link) {
            $asset=DB::table('article_media_assets')->where('id',$link->asset_id)->sharedLock()->first();
            if ($asset===null || (int)$link->position!==$i+1 || !in_array($link->language,['en','fa'],true)
                || !is_string($link->title) || !mb_check_encoding($link->title,'UTF-8') || trim($link->title)==='' || mb_strlen($link->title)>200
                || preg_match('/[\x00-\x1f\x7f]/',$link->title)
                || !hash_equals($asset->checksum_sha256,$link->checksum_sha256)
                || !$this->eligibility->released($asset)) throw new UnexpectedValueException('PDF release is unavailable.');
            $entries[]=['id'=>$asset->public_id,'position'=>(int)$link->position,'language'=>$link->language,
                'title'=>$link->title,'sha256'=>$asset->checksum_sha256,'bytes'=>(int)$asset->size_bytes];
        }
        return $entries;
    }

    public static function hash(string $articleVersionId, string $releaseId, int $revision, array $entries): string
    {
        return hash('sha256',json_encode(['version_id'=>$articleVersionId,'release_id'=>$releaseId,'revision'=>$revision,
            'documents'=>$entries],JSON_UNESCAPED_SLASHES|JSON_UNESCAPED_UNICODE|JSON_THROW_ON_ERROR));
    }
}