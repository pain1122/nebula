<?php

declare(strict_types=1);

/** Pure, portable proof of the real PHP owner contracts; no Laravel boot, storage, sockets, or DB. */
$root = dirname(__DIR__, 2);
function config(string $key): mixed
{
    if ($key !== 'medical_content') {
        throw new LogicException('Unexpected config lookup in standalone proof.');
    }

    return require dirname(__DIR__, 2).'/config/medical_content.php';
}
foreach ([
    'app/Support/MedicalScannerPolicy.php',
    'app/Support/MedicalContentPolicy.php',
    'app/Support/MedicalContentProtocol.php',
    'app/Support/EditorialPdfStructurePolicy.php',
    'app/Services/Content/ArticlePdfEligibility.php',
    'app/Services/Content/ArticleMediaEligibility.php',
] as $file) {
    require_once $root.'/'.$file;
}

use App\Services\Content\ArticleMediaEligibility;
use App\Services\Content\ArticlePdfEligibility;
use App\Support\MedicalContentPolicy;
use App\Support\MedicalScannerPolicy;

$checks = 0;
function expect(bool $value, string $label): void
{
    global $checks;
    if (! $value) {
        throw new RuntimeException('Failed: '.$label);
    }
    $checks++;
}

$now = time();
$version = fn (int $age, string $engine = '1.5.5', string $daily = '28229') => 'ClamAV '.$engine.'/'.$daily.'/'.gmdate('D M j H:i:s Y', $now-$age);
expect(MedicalScannerPolicy::currentObservation($version(0), $now) === ['1.5.5', '28229', gmdate(DATE_ATOM, $now)], 'actual format and exact metadata');
expect(MedicalScannerPolicy::currentObservation($version(172800), $now) !== null, '48-hour inclusive boundary');
expect(MedicalScannerPolicy::currentObservation($version(172801), $now) === null, '48-hour stale refusal');
expect(MedicalScannerPolicy::currentObservation($version(-300), $now) !== null, 'existing clock skew');
expect(MedicalScannerPolicy::currentObservation($version(-301), $now) === null, 'future refusal');
expect(MedicalScannerPolicy::currentObservation($version(0, '1.5.4'), $now) === null, 'old engine cannot scan');
expect(MedicalScannerPolicy::currentObservation($version(0, '1.5.6'), $now) === null, 'unknown engine cannot scan');
expect(MedicalScannerPolicy::currentObservation($version(0, '1.5.5', '0'), $now) === null, 'zero daily refused');
expect(MedicalScannerPolicy::currentObservation('ClamAV 1.5.5/28229/now', $now) === null, 'relative timestamp refused');
expect(MedicalScannerPolicy::currentObservation('ClamAV 1.5.5/28229/Sat Feb 31 00:00:00 2027', $now) === null, 'impossible date refused');
$fixed = strtotime('2027-01-02T12:00:00Z');
expect(MedicalScannerPolicy::currentObservation('ClamAV 1.5.5/28229/Sat Jan  2 12:00:00 2027', $fixed) !== null, 'real single-digit native spacing');
expect(MedicalScannerPolicy::currentObservation('ClamAV 1.5.5/28229/Fri Jan  2 12:00:00 2027', $fixed) === null, 'wrong weekday refused');

$pdf = new ArticlePdfEligibility;
$media = new ArticleMediaEligibility;
$sha = str_repeat('a', 64);
$revision = MedicalContentPolicy::current();
function evidence(string $engine, int $updated, string $sha, string $policy, string $validator): string
{
    return json_encode([
        'scanner_engine'=>'clamav', 'scanner_version'=>$engine,
        'scanner_database_version'=>'28229', 'scanner_database_updated_at'=>gmdate(DATE_ATOM,$updated),
        'scan_checksum_sha256'=>$sha, 'content_policy_revision'=>$policy, 'content_validator'=>$validator,
        'source_instance'=>'razavi-amoozeshsalamati-wordpress','source_key'=>str_repeat('b',64),
        'source_original_sha256'=>str_repeat('c',64),
    ], JSON_THROW_ON_ERROR);
}

$pdfAsset = static function(string $engine, int $when) use ($sha, $revision): object {
    return (object)[
        'purpose'=>'article_pdf', 'disk'=>'article-pdfs','mime_type'=>'application/pdf','status'=>'released',
        'archived_at'=>null,'released_at'=>gmdate(DATE_ATOM,$when),'validated_at'=>gmdate(DATE_ATOM,$when),
        'width'=>null,'height'=>null,'public_id'=>'01m7x3ywhvndmdehcqcwtb5202',
        'checksum_sha256'=>$sha,'size_bytes'=>123,
        'validation_evidence'=>evidence($engine,$when,$sha,$revision->revisionForPurpose('editorial_pdf'),'qpdf-12.4.2/editorial-v1'),
    ];
};
$old = $pdfAsset('1.5.4', $now-864000);
expect($pdf->released($old), 'immutable historical PDF still readable');
expect(! $pdf->freshForRelease($old), 'historical PDF cannot be newly released');
$oldFresh = $pdfAsset('1.5.4', $now-5);
expect($pdf->released($oldFresh) && ! $pdf->freshForRelease($oldFresh), 'even fresh legacy receipt cannot release anew');
$new = $pdfAsset('1.5.5', $now-5);
expect($pdf->released($new) && $pdf->freshForRelease($new), 'patched fresh PDF eligible');
expect(! $pdf->released($pdfAsset('1.5.6', $now-5)), 'unknown receipt engine refused');
$changed=clone $new;
$changed->checksum_sha256=str_repeat('d',64);
expect(! $pdf->released($changed) && ! $pdf->freshForRelease($changed), 'checksum remains bound');
$retired=clone $new;
$retired->archived_at=gmdate(DATE_ATOM,$now);
expect(! $pdf->released($retired), 'retirement still revokes access');
expect(! $pdf->freshForRelease($pdfAsset('1.5.5',$now-172801)), 'patched but stale PDF not newly releasable');

$imagePolicy=['revision'=>str_repeat('e',64),'limits'=>['image/png'=>1024]];
$imageAsset=static function(string $engine,int $when) use($sha,$revision,$imagePolicy):object {
    return (object)[
        'purpose'=>'article_editorial','disk'=>'article-media','mime_type'=>'image/png','status'=>'released',
        'archived_at'=>null,'released_at'=>gmdate(DATE_ATOM,$when),'validated_at'=>gmdate(DATE_ATOM,$when),
        'width'=>32,'height'=>32,'checksum_sha256'=>$sha,'size_bytes'=>123,'upload_policy_revision'=>$imagePolicy['revision'],
        'validation_evidence'=>evidence($engine,$when,$sha,$revision->revision,'gd-2.3.3/medical-v1'),
    ];
};
$legacyImage=$imageAsset('1.5.4',$now-5);
expect($media->blocker($legacyImage,$imagePolicy)===null,'historical image read still allowed within existing age rule');
expect($media->blocker($legacyImage,$imagePolicy,requireCurrentEngine:true)==='validation_required','legacy image rejected for new validation/link/release');
$patchedImage=$imageAsset('1.5.5',$now-5);
expect($media->blocker($patchedImage,$imagePolicy,requireCurrentEngine:true)===null,'patched current image allowed');
expect($media->blocker($imageAsset('1.5.5',$now-172801),$imagePolicy)==='validation_required','existing image 48h limit preserved');
expect($media->blocker($imageAsset('1.5.6',$now-5),$imagePolicy)==='validation_required','unknown image engine denied');
$patchedImage->upload_policy_revision='wrong';
expect($media->blocker($patchedImage,$imagePolicy,requireCurrentEngine:true)==='policy_changed','upload policy remains bound');
echo "CHECKUPINO_SCANNER_VERSION_POLICY_PASS checks=$checks\n";
