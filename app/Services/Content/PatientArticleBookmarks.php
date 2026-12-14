<?php

namespace App\Services\Content;

use App\Models\Article;
use App\Models\User;
use App\Services\AuditLogger;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

final class PatientArticleBookmarks
{
    private const LIMIT = 1000;

    public function __construct(private readonly PatientArticleRead $reader, private readonly AuditLogger $audit) {}

    public function handle(Request $request, ?string $articleId = null): array
    {
        abort_unless(config('article_content.enabled') === true && Schema::hasTable('patient_article_bookmarks'), 503);
        abort_if($request->query() !== [], 422);
        if ($articleId !== null) {
            abort_unless(array_keys($request->all()) === ['saved'] && is_bool($request->input('saved')), 422);
        }

        return DB::transaction(function () use ($request, $articleId) {
            abort_unless(DB::table('article_catalog_state')->where('id', 1)->sharedLock()->first() !== null, 503);
            $actor = User::query()->whereKey($request->user()->getAuthIdentifier())->lockForUpdate()->first();
            abort_unless($actor !== null && $actor->permitsAuthentication(), 403);
            $roles = $actor->roles()->sharedLock()->pluck('name')->all();
            abort_unless($roles === ['patient'], 403);
            $bookmarks = DB::table('patient_article_bookmarks')->where('user_id', $actor->id);
            if ($articleId === null) {
                $ids = $bookmarks->join('articles as a', 'a.id', '=', 'article_id')
                    ->orderBy('patient_article_bookmarks.id')->limit(self::LIMIT + 1)->pluck('a.public_id')->all();
                abort_if(count($ids) > self::LIMIT, 503);

                return ['owner_id' => $actor->id, 'article_ids' => $ids, 'limit' => self::LIMIT];
            }

            $saved = $request->boolean('saved');
            $article = Article::query()->where('public_id', strtolower($articleId))->first();
            // Clearing an absent entry is idempotent and does not reveal unpublished articles.
            if (! $saved && ($article === null || ! (clone $bookmarks)->where('article_id', $article->id)->exists())) {
                return ['article_id' => strtolower($articleId), 'saved' => false];
            }
            if ($saved) {
                $this->reader->read($request, 'article', strtolower($articleId));
            }
            abort_unless($article !== null, 404);
            $entry = (clone $bookmarks)->where('article_id', $article->id);
            $before = (clone $entry)->exists();
            if ($before !== $saved) {
                if ($saved) {
                    abort_if((clone $bookmarks)->count() >= self::LIMIT, 422);
                    DB::table('patient_article_bookmarks')->insert(['user_id' => $actor->id, 'article_id' => $article->id,
                        'created_at' => now(), 'updated_at' => now()]);
                } else {
                    $entry->delete();
                }
                $this->audit->log($request, $actor, 'patient.article.bookmark.updated', $article, 'low', ['saved' => $before], ['saved' => $saved]);
            }

            return ['article_id' => $article->public_id, 'saved' => $saved];
        });
    }
}
