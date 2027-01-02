<?php

namespace App\Services\Content;

use App\Support\MedicalContentPolicy;
use App\Support\MedicalContentProtocol;
use App\Support\MedicalScannerPolicy;

final class ArticlePdfEligibility
{
    // The scan must have been fresh at the recorded validation/release time.
    // Published immutable bytes retain that receipt; explicit retirement revokes access.
    public function released(object $asset): bool
    {
        try {
            if ($asset->purpose!=='article_pdf' || $asset->disk!=='article-pdfs'
                || $asset->mime_type!=='application/pdf' || $asset->status!=='released'
                || $asset->archived_at!==null || $asset->released_at===null
                || $asset->width!==null || $asset->height!==null
                || !preg_match('/^[0-7][0-9a-hjkmnp-tv-z]{25}$/D',$asset->public_id)
                || !preg_match('/^[a-f0-9]{64}$/D',$asset->checksum_sha256)
                || (int)$asset->size_bytes<1 || (int)$asset->size_bytes>MedicalContentProtocol::EDITORIAL_PDF_MAX_BYTES) return false;
            $evidence=json_decode($asset->validation_evidence??'',true,12,JSON_THROW_ON_ERROR);
            $updated=strtotime($evidence['scanner_database_updated_at']??'');
            $validated=strtotime($asset->validated_at??'');
            $released=strtotime($asset->released_at??'');
            return ($evidence['scanner_engine']??null)==='clamav'
                && MedicalScannerPolicy::historicalEngine($evidence['scanner_version']??null)
                && preg_match('/^[0-9]+$/D',$evidence['scanner_database_version']??'')===1
                && ($evidence['scan_checksum_sha256']??null)===$asset->checksum_sha256
                && in_array($evidence['source_instance']??null,['sapiba-edu-wordpress','sapiba-profile-wordpress','razavi-amoozeshsalamati-wordpress'],true)
                && preg_match('/^[a-f0-9]{64}$/D',$evidence['source_key']??'')===1
                && preg_match('/^[a-f0-9]{64}$/D',$evidence['source_original_sha256']??'')===1
                && ($evidence['content_policy_revision']??null)===MedicalContentPolicy::current()->revisionForPurpose('editorial_pdf')
                && ($evidence['content_validator']??null)==='qpdf-12.4.2/editorial-v1'
                && $updated && $validated && $released && $updated<=$validated+300
                && $validated-$updated<=172800 && $released>=$validated-300
                && $released-$updated<=172800 && $released<=time()+300;
        } catch (\Throwable) {return false;}
    }

    public function freshForRelease(object $asset): bool
    {
        if (!$this->released($asset)) return false;
        $evidence=json_decode($asset->validation_evidence,true,12,JSON_THROW_ON_ERROR);
        $updated=strtotime($evidence['scanner_database_updated_at']);
        return MedicalScannerPolicy::currentEngine($evidence['scanner_version']??null)
            && $updated!==false && MedicalScannerPolicy::freshAge(time(),$updated);
    }
}