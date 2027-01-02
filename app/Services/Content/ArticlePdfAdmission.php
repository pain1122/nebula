<?php

namespace App\Services\Content;

use App\Enums\ReservationFileScanStatus;
use App\Models\ArticleMediaAsset;
use App\Services\AuditLogger;
use App\Services\EditorialPdfContentValidator;
use App\Services\EditorialPdfScanner;
use App\Support\EditorialPdfCapacity;
use App\Support\MedicalContentPolicy;
use App\Support\MedicalScannerPolicy;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use RuntimeException;

/** Server-only admission of approved import bytes. No caller-supplied scan verdict. */
final class ArticlePdfAdmission
{
    public function __construct(private readonly ArticlePdfAuthority $authority,private readonly ArticlePdfStorage $storage,
        private readonly ArticlePdfEligibility $eligibility,private readonly EditorialPdfScanner $scanner,
        private readonly EditorialPdfContentValidator $validator,private readonly AuditLogger $audit) {}

    public function admit(Request $request,mixed $source,string $expectedSha256,string $originalSha256,string $title,string $sourceInstance,string $sourceUrl): string
    {
        abort_unless(is_resource($source) && preg_match('/^[a-f0-9]{64}$/D',$expectedSha256)
            && preg_match('/^[a-f0-9]{64}$/D',$originalSha256) && mb_check_encoding($title,'UTF-8')
            && trim($title)!=='' && mb_strlen($title)<=200 && !preg_match('/[\x00-\x1f\x7f]/',$title),422);
        $sourceKey=ArticlePdfProvenance::key($sourceInstance,$sourceUrl);
        $actorId=DB::transaction(fn()=>$this->authority->locked($request)->id);
        $capacity=EditorialPdfCapacity::configured();
        $policyRevision=MedicalContentPolicy::current()->revisionForPurpose('editorial_pdf');
        $snapshot=tmpfile();
        abort_unless(is_resource($snapshot),503);
        try{
            $bytes=stream_copy_to_stream($source,$snapshot,$capacity+1);
            abort_unless(is_int($bytes)&&$bytes>0&&$bytes<=$capacity&&fread($source,1)===''&&feof($source),422);
            rewind($snapshot);$hash=hash_init('sha256');hash_update_stream($hash,$snapshot);
            abort_unless(hash_equals($expectedSha256,hash_final($hash)),422);
            rewind($snapshot);
            abort_unless((new \finfo(FILEINFO_MIME_TYPE))->buffer(fread($snapshot,65536))==='application/pdf',422);
            rewind($snapshot);
            $verdict=$this->scanner->scan($snapshot);
            abort_unless($verdict->status===ReservationFileScanStatus::Clean&&MedicalScannerPolicy::currentEngine($verdict->engineVersion)
                &&hash_equals($expectedSha256,$verdict->checksumSha256),422);
            rewind($snapshot);
            $evidence=$verdict->auditFacts()+$this->validator->validate($snapshot,'application/pdf')
                +['source_original_sha256'=>$originalSha256,'source_instance'=>$sourceInstance,'source_key'=>$sourceKey];
            $uid=strtolower((string)Str::ulid());
            $key=$this->storage->key($uid,$expectedSha256);
            rewind($snapshot);
            abort_unless($this->storage->disk()->put($key,$snapshot,['visibility'=>'private','ContentType'=>'application/pdf']),503);
            // A failed/uncertain DB commit may leave a private orphan, never a published pointer or overwritten file.
            return DB::transaction(function()use($request,$actorId,$capacity,$policyRevision,$uid,$key,$title,$bytes,$expectedSha256,$evidence,$sourceInstance,$sourceKey){
                $actor=$this->authority->locked($request);
                abort_unless($actor->id===$actorId && EditorialPdfCapacity::configured()===$capacity
                    && MedicalContentPolicy::current()->revisionForPurpose('editorial_pdf')===$policyRevision,409);
                $now=now('UTC');
                $values=['public_id'=>$uid,'purpose'=>'article_pdf','actor_user_id'=>$actor->id,'disk'=>'article-pdfs',
                    'object_key'=>$key,'display_name'=>trim($title),'mime_type'=>'application/pdf','size_bytes'=>$bytes,
                    'checksum_sha256'=>$expectedSha256,'width'=>null,'height'=>null,'status'=>'released','revision'=>1,
                    'upload_policy_revision'=>hash('sha256','editorial_pdf:v1|'.$capacity.'|'.$policyRevision),
                    'validation_evidence'=>json_encode($evidence,JSON_THROW_ON_ERROR),'validated_at'=>$now,'released_at'=>$now,
                    'archived_at'=>null,'created_at'=>$now,'updated_at'=>$now];
                $assetId=DB::table('article_media_assets')->insertGetId($values);
                $row=DB::table('article_media_assets')->find($assetId);
                abort_unless($this->eligibility->freshForRelease($row),503);
                $verified=$this->storage->copy($row);fclose($verified);
                $subject=new ArticleMediaAsset;$subject->setRawAttributes((array)$row,true);$subject->exists=true;
                $this->audit->log($request,$actor,'admin.article_pdf.asset_admitted',$subject,'high',null,
                    ['id'=>$uid,'checksum_sha256'=>$expectedSha256,'size_bytes'=>$bytes,'status'=>'released',
                        'source_instance'=>$sourceInstance,'source_key'=>$sourceKey],
                    reason:'Dedicated editorial PDF scan and parser admission.');
                return $uid;
            });
        }finally{fclose($snapshot);}
    }
}