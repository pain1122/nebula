<?php

namespace App\Services\Content;

use App\Models\User;
use App\Support\EditorialPdfCapacity;
use Illuminate\Http\Request;

final class ArticlePdfAuthority
{
    /** Must run inside the publication/admission transaction. */
    public function locked(Request $request): User
    {
        abort_unless(config('article_content.enabled')===true,503);
        EditorialPdfCapacity::configured();
        $identity=$request->user()?->getAuthIdentifier();
        abort_unless($identity!==null,401);
        $actor=User::query()->whereKey($identity)->lockForUpdate()->first();
        abort_unless($actor!==null && $actor->permitsAuthentication(),403);
        $actor->setRelation('roles',$actor->roles()->sharedLock()->get());
        abort_unless($actor->canAccessAdminPanel(),403);
        $confirmed=$request->hasSession()?(int)$request->session()->get('auth.password_confirmed_at',0):0;
        abort_unless($confirmed>0 && $confirmed<=time() && $confirmed+(int)config('auth.high_authority_password_timeout')>=time(),423);
        return $actor;
    }
}