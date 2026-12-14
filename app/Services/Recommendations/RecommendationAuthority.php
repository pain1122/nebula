<?php

namespace App\Services\Recommendations;

use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

final class RecommendationAuthority
{
    public function patientMatchingEnabled(): bool
    {
        return config('recommendations.enabled') === true && config('recommendations.authoring_enabled') === true
            && config('patient_health.enabled') === true && config('article_content.enabled') === true;
    }

    public function enabled(): void
    {
        abort_unless(config('recommendations.authoring_enabled') === true && config('article_content.enabled') === true
            && Schema::hasColumns('recommendation_rules', ['content', 'enabled', 'revision']), 503);
    }

    /** Match the lock order of the article and patient readers. */
    public function lockArticles(): void
    {
        abort_unless(DB::table('article_catalog_state')->where('id', 1)->sharedLock()->first() !== null, 503);
    }

    public function actor(Request $request, bool $exclusive = false): User
    {
        $id = $request->user()?->getAuthIdentifier();
        abort_unless($id !== null, 401);
        $query = User::query()->whereKey($id);
        $actor = ($exclusive ? $query->lockForUpdate() : $query->sharedLock())->first();
        abort_unless($actor !== null && $actor->permitsAuthentication(), 403);
        $actor->setRelation('roles', $actor->roles()->sharedLock()->get());

        return $actor;
    }

    public function root(Request $request, bool $exclusive = false): User
    {
        $actor = $this->actor($request, $exclusive);
        abort_unless($actor->hasRole('root-admin'), 403);

        return $actor;
    }
}
