<?php

namespace App\Services\Content;

use DomainException;

/** Hash source-instance and exact upload origin/path; no title or numeric-ID guess. */
final class ArticlePdfProvenance
{
    public static function key(string $sourceInstance,string $url): string
    {
        $host=match($sourceInstance){
            'sapiba-edu-wordpress'=>'edu.sapiba.ir',
            'sapiba-profile-wordpress'=>'profile.sapiba.ir',
            'razavi-amoozeshsalamati-wordpress'=>'razavi.amoozeshsalamati.ir',
            default=>throw new DomainException('Unapproved PDF source.'),
        };
        $parts=parse_url($url);
        if (!is_array($parts) || !in_array($parts['scheme']??null,['http','https'],true)
            || ($parts['host']??null)!==$host
            || isset($parts['port']) || isset($parts['user']) || isset($parts['pass'])
            || isset($parts['query']) || isset($parts['fragment'])
            || !str_starts_with($parts['path']??'','/wp-content/uploads/')) {
            throw new DomainException('Unapproved PDF source.');
        }
        $path=substr($parts['path'],strlen('/wp-content/uploads/'));
        $segments=[];
        foreach(explode('/',$path) as $segment){
            $decoded=rawurldecode($segment);
            if($decoded===''||$decoded==='.'||$decoded==='..'||!mb_check_encoding($decoded,'UTF-8')||
                preg_match('~[\\\\/:*?"<>|\x00-\x1f\x7f]~',$decoded)) throw new DomainException('Invalid PDF source path.');
            $segments[]=rawurlencode($decoded);
        }
        if (!preg_match('/\.pdf$/i',end($segments))) throw new DomainException('Invalid PDF source type.');
        return hash('sha256',$sourceInstance.'|https://'.$host.'/wp-content/uploads/'.implode('/',$segments));
    }
}
