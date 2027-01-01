<?php

namespace App\Services\Content;

use App\Models\SettingDefinition;
use App\Models\SettingValue;
use App\Services\AuditLogger;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

final class SharedCatalogMode
{
    private const KEY='site.shared_catalog_mode';

    public function read(): string
    {
        if(!app(ArticleSourceIdentity::class)->enabled())return 'separate';
        $value=SettingValue::query()->where('setting_definition_id',SettingDefinition::query()->select('id')->where('key',self::KEY))
            ->where('scope_type','site')->where('scope_key',config('settings.scope_keys.marketplace_site'))->value('value');
        return $value==='combined'?'combined':'separate';
    }

    public function update(Request $request): string
    {
        abort_unless(app(ArticleSourceIdentity::class)->enabled()&&$request->user()?->hasRole('admin'),403);
        $input=$request->validate(['mode'=>'required|in:separate,combined']);
        abort_unless(array_keys($request->all())===['mode'],422);
        return DB::transaction(function()use($request,$input){
            $definition=SettingDefinition::firstOrCreate(['key'=>self::KEY],['group'=>'site','value_type'=>'string','default_value'=>'separate','sensitivity'=>'public','allowed_scopes'=>['site']]);
            SettingDefinition::whereKey($definition->id)->lockForUpdate()->firstOrFail();
            $row=SettingValue::where('setting_definition_id',$definition->id)->where('scope_type','site')
                ->where('scope_key',config('settings.scope_keys.marketplace_site'))->lockForUpdate()->first();
            $before=$row?->value??'separate';
            if($before!==$input['mode']){
                $row??=new SettingValue(['setting_definition_id'=>$definition->id,'scope_type'=>'site','scope_key'=>config('settings.scope_keys.marketplace_site')]);
                $row->value=$input['mode'];$row->updated_by=$request->user()->id;$row->save();
                app(AuditLogger::class)->log($request,$request->user(),'settings.shared_catalog_mode.updated',$row,'medium',['mode'=>$before],['mode'=>$input['mode']]);
            }
            return $input['mode'];
        },3);
    }
}