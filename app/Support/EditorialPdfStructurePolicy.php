<?php

namespace App\Support;

/** Only a real tagged structure element's /A attribute may use this exception.
 * The recursive forbidden-name walk still inspects every attribute descendant.
 */
final class EditorialPdfStructurePolicy
{
    public const REVISION = 'tagged-struct-attributes-v1';

    private static function reference(mixed $value): bool
    {
        return is_string($value) && preg_match('/^[1-9][0-9]* [0-9]+ R$/D',$value)===1;
    }

    private static function value(array $objects,mixed $reference): mixed
    {
        return self::reference($reference) ? ($objects['obj:'.$reference]['value']??null) : null;
    }

    private static function child(mixed $kids,string $reference): bool
    {
        if ($kids===$reference) return true;
        if (!is_array($kids)||!array_is_list($kids)) return false;
        foreach($kids as $kid) if(self::child($kid,$reference)) return true;
        return false;
    }

    private static function attribute(mixed $value,array $objects,int $depth=0): bool
    {
        if($depth>8) return false;
        if(is_int($value)) return $value>=0; // Attribute revision entry in an array.
        if(self::reference($value)) return self::attribute(self::value($objects,$value),$objects,$depth+1);
        if(!is_array($value)||$value===[]||count($value)>256) return false;
        if(array_is_list($value)){
            $hasAttributes=false;
            foreach($value as $item){
                if(!self::attribute($item,$objects,$depth+1))return false;
                if(!is_int($item))$hasAttributes=true;
            }
            return $hasAttributes;
        }
        // These are the exact standard attribute owners observed in this corpus.
        // Action dictionaries and arbitrary custom owners are still rejected.
        return in_array($value['/O']??null,['/Layout','/List','/Table'],true)
            && !array_key_exists('/S',$value) && !array_key_exists('/Type',$value)
            && !array_key_exists('/Next',$value) && !array_key_exists('/A',$value);
    }

    public static function allows(array $objects,string $objectKey,array $dictionary): bool
    {
        if(!str_starts_with($objectKey,'obj:')||!array_key_exists('/A',$dictionary)
            || ($dictionary['/Type']??'/StructElem')!=='/StructElem'
            || !is_string($dictionary['/S']??null) || !self::reference($dictionary['/P']??null)
            || !self::attribute($dictionary['/A'],$objects)) return false;
        $reference=substr($objectKey,4);
        $catalog=self::value($objects,$objects['trailer']['value']['/Root']??null);
        $root=is_array($catalog)?($catalog['/StructTreeRoot']??null):null;
        if(!self::reference($reference)||!self::reference($root))return false;
        $seen=[];
        for($i=0;$i<200;$i++){
            if(isset($seen[$reference]))return false;
            $seen[$reference]=true;
            $current=self::value($objects,$reference);
            if(!is_array($current)||array_is_list($current))return false;
            if($reference===$root)return ($current['/Type']??null)==='/StructTreeRoot';
            if(($current['/Type']??'/StructElem')!=='/StructElem' || !is_string($current['/S']??null))return false;
            $parent=$current['/P']??null;
            $parentObject=self::value($objects,$parent);
            if(!self::reference($parent)||!is_array($parentObject)||!self::child($parentObject['/K']??null,$reference))return false;
            $reference=$parent;
        }
        return false;
    }
}
