<?php

namespace App\Http\Controllers\Api;

use App\Services\Content\ArticleSourceIdentity;
use App\Services\Content\PatientArticleRead;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;

final class SharedCatalogMediaController
{
    public function __invoke(Request $request,string $article,string $operation,PatientArticleRead $reader)
    {
        abort_unless(config('article_content.shared_media_owner_enabled')===true&&config('settings.hospital_site')!==true,404);
        $owner=$request->header('X-Checkupino-Content-Owner');$token=$request->bearerToken();
        abort_unless(is_string($owner)&&preg_match('/\A'.ArticleSourceIdentity::ULID.'\z/',$owner)
            &&is_string($token)&&preg_match('/\A[a-f0-9]{64}\z/',$token)&&Schema::hasTable('shared_catalog_media_grants'),404);
        $grant=DB::table('shared_catalog_media_grants')->where('tenant_id',$owner)->whereNull('revoked_at')->first();
        abort_unless($grant!==null&&hash_equals($grant->token_sha256,hash('sha256',$token)),404);
        $tenant=DB::table('tenant_instances')->where('public_id',$owner)->first();
        abort_unless($tenant!==null&&($tenant->state==='active'||(app()->environment('local','testing')&&$tenant->state==='disabled')),404);
        try{
            $result=$reader->ownerMedia($request,$article,$operation);
            if($operation==='documents') return response()->json($result['data']);
            $stream=$result['stream'];$hash=hash_init('sha256');
            hash_update_stream($hash,$stream);rewind($stream);$digest=hash_final($hash);
            return response()->stream(function()use($stream){try{fpassthru($stream);}finally{fclose($stream);}},200,[
                'Content-Type'=>$result['mime'],'Content-Length'=>(string)$result['bytes'],'X-Checkupino-Sha256'=>$digest,
                'Cache-Control'=>'private, no-store','X-Content-Type-Options'=>'nosniff','Content-Security-Policy'=>"default-src 'none'; sandbox",
            ]);
        }catch(HttpExceptionInterface $e){abort($e->getStatusCode());}
        catch(\Throwable){abort(503);}
    }
}