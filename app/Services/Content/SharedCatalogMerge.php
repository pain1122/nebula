<?php
namespace App\Services\Content;

use Iterator;

final class SharedCatalogMerge
{
    /** Both inputs sorted by publication DESC, native public ID ASC; central wins a timestamp tie. */
    public static function page(Iterator $local,Iterator $central,int $offset,int $limit):array
    {
        $page=[];$skipped=0;
        $local->rewind();$central->rewind();
        while(($local->valid()||$central->valid())&&count($page)<$limit){
            $l=$local->valid()?$local->current():null;
            $c=$central->valid()?$central->current():null;
            $chosen=$c!==null&&($l===null||strcmp((string)$c->publication,(string)$l->publication)>=0)?'central':'local';
            $row=$chosen==='central'?$c:$l;
            if($chosen==='central')$central->next();else $local->next();
            if($skipped++<$offset)continue;
            $page[]=['source'=>$chosen,'ref'=>$row->ref];
        }
        return $page;
    }
}