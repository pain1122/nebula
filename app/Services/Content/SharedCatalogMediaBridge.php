<?php

namespace App\Services\Content;

use Illuminate\Support\Facades\Http;
use RuntimeException;

/** Server-to-server, central owner verified media. No hospital can read central storage directly. */
final class SharedCatalogMediaBridge
{
    public function available(): bool
    {
        return app(ArticleSourceIdentity::class)->enabled()
            && is_string(config('article_content.shared_media_owner_url')) && is_string(config('article_content.shared_media_token'));
    }

    public function fetch(string $operation,string $article,string $version,string $language,?string $asset=null,?string $release=null): array
    {
        if (!$this->available()) abort(503,'Shared media owner unavailable.');
        $owner=config('article_content.content_owner');
        $token=config('article_content.shared_media_token');
        $url=parse_url(config('article_content.shared_media_owner_url'));
        if (!is_array($url)||!isset($url['host'],$url['scheme'])||isset($url['user'])||isset($url['pass'])||isset($url['query'])||isset($url['fragment'])
            ||!in_array($url['path']??'',['','/'],true)||!preg_match('/\A[a-f0-9]{64}\z/',$token)
            ||($url['scheme']!=='https'&&(!app()->environment('local','testing')||$url['scheme']!=='http'||$url['host']!=='central-media'||!in_array($url['port']??80,[80,8000],true)))) {
            throw new RuntimeException('Invalid shared media configuration.');
        }
        foreach(array_filter([$owner,$article,$version,$asset,$release],fn($id)=>$id!==null) as $id) {
            abort_unless(is_string($id)&&preg_match('/\A'.ArticleSourceIdentity::ULID.'\z/',$id),404);
        }
        abort_unless(in_array($operation,['media','documents','document'],true)&&in_array($language,ArticleAudience::LANGUAGES,true),404);
        $base=rtrim(config('article_content.shared_media_owner_url'),'/');
        $query=['version_id'=>$version,'language'=>$language]+($asset===null?[]:['asset_id'=>$asset])+($release===null?[]:['release_id'=>$release]);
        $response=Http::withToken($token)->withHeaders(['X-Checkupino-Content-Owner'=>$owner])
            ->connectTimeout(3)->timeout(60)->withOptions(['allow_redirects'=>false,'stream'=>true])
            ->get($base.'/api/internal/shared-content/'.$article.'/'.$operation,$query);
        if($response->status()===404) abort(404);
        abort_unless($response->successful(),503,'Shared media owner unavailable.');
        $size=(int)$response->header('Content-Length');
        $mime=$response->header('Content-Type');
        $body=$response->toPsrResponse()->getBody();
        if($operation==='documents') {
            $raw='';
            while(!$body->eof()) {
                $raw.=$body->read(8192);
                if(strlen($raw)>262144) throw new RuntimeException('Shared document list exceeds bound.');
            }
            $body->close();
            $data=json_decode($raw,true,16,JSON_THROW_ON_ERROR);
            abort_unless(is_array($data)&&array_is_list($data)&&count($data)<=30,503);
            return ['data'=>$data];
        }
        $validTypes=$operation==='media'?['image/png','image/jpeg','image/webp']:['application/pdf'];
        abort_unless(in_array($mime,$validTypes,true)&&$size>0&&$size<=52428800,503);
        $digest=$response->header('X-Checkupino-Sha256');
        abort_unless(is_string($digest)&&preg_match('/\A[a-f0-9]{64}\z/',$digest),503);
        $copy=tmpfile();
        $hash=hash_init('sha256');$total=0;
        try {
            while(!$body->eof()){
                $chunk=$body->read(65536);$total+=strlen($chunk);
                if($total>$size||fwrite($copy,$chunk)!==strlen($chunk)) throw new RuntimeException('Shared media size mismatch.');
                hash_update($hash,$chunk);
            }
            if($total!==$size||!hash_equals($digest,hash_final($hash))) throw new RuntimeException('Shared media integrity mismatch.');
            rewind($copy);
            return ['stream'=>$copy,'mime'=>$mime,'bytes'=>$size];
        } catch(\Throwable $error) {
            if(is_resource($copy)) fclose($copy);
            throw $error;
        } finally {$body->close();}
    }
}