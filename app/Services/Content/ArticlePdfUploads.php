<?php

namespace App\Services\Content;

use App\Models\Article;
use App\Models\User;
use App\Services\AuditLogger;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;

/** Native editorial inputs. Private retained bytes, separate from the released PDF annex. */
final class ArticlePdfUploads
{
    public function __construct(private readonly ArticlePdfStorage $storage, private readonly AuditLogger $audit) {}

    public function available(): bool
    {
        return config('article_content.enabled') === true
            && Schema::hasTable('article_pdf_uploads') && Schema::hasTable('article_pdf_upload_links');
    }

    public function previewAvailable(Request $request): bool
    {
        $host = strtolower($request->getHost());
        return config('editorial_pdf.local_preview_enabled') === true
            && app()->environment('local', 'testing')
            && ($host === 'localhost' || $host === '127.0.0.1' || $host === '::1' || str_ends_with($host, '.localhost'))
            && $this->available() && Schema::hasTable('article_catalog_state');
    }

    /** Private, local-only inspection; no release or patient pointer is created. */
    public function preview(Request $request, string $articleId, string $uploadId): array
    {
        abort_unless($this->previewAvailable($request), 404);
        abort_if(array_diff(array_keys($request->query()), ['version_id', 'language']) !== [], 422);
        $data = validator($request->query(), ['version_id' => 'required|string|ulid',
            'language' => 'required|string|in:en,fa,ar'])->validate();
        return DB::transaction(function () use ($request, $articleId, $uploadId, $data) {
            $catalog = DB::table('article_catalog_state')->sharedLock()->get(['id']);
            abort_unless($catalog->count() === 1 && (int) $catalog->first()->id === 1, 503);
            $actor = User::query()->whereKey($request->user()?->getAuthIdentifier())->lockForUpdate()->first();
            abort_unless($actor !== null && $actor->permitsAuthentication(), 403);
            $actor->setRelation('roles', $actor->roles()->sharedLock()->get());
            abort_unless($actor->canAccessAdminPanel(), 403);
            $article = DB::table('articles')->where('public_id', strtolower($articleId))->sharedLock()->first();
            abort_unless($article !== null && $article->archived_at === null, 404);
            $version = DB::table('article_versions')->where('article_id', $article->id)
                ->where('version', $article->working_version)->where('public_id', strtolower($data['version_id']))
                ->sharedLock()->first();
            abort_unless($version !== null, 404);
            $upload = DB::table('article_pdf_upload_links as link')
                ->join('article_pdf_uploads as upload', 'upload.id', '=', 'link.upload_id')
                ->where('link.article_id', $article->id)->where('link.version', $version->version)
                ->where('upload.article_id', $article->id)->where('upload.public_id', strtolower($uploadId))
                ->where('link.language', $data['language'])->whereColumn('upload.language', 'link.language')
                ->select('upload.*')->sharedLock()->first();
            abort_unless($upload !== null, 404);
            return ['stream' => $this->storage->copyStaged($upload), 'bytes' => (int) $upload->size_bytes];
        });
    }

    public function capacity(): int
    {
        $configured = (int) config('editorial_pdf.max_bytes', 52428800);
        $php = ini_parse_quantity((string) ini_get('upload_max_filesize'));
        $post = ini_parse_quantity((string) ini_get('post_max_size'));
        return max(0, min(52428800, $configured, $php > 0 ? $php : 52428800, $post > 0 ? max(0, $post - 262144) : 52428800));
    }

    private function summary(object $row): array
    {
        return ['id' => $row->public_id, 'language' => $row->language, 'title' => $row->title,
            'size_bytes' => (int) $row->size_bytes, 'checksum_sha256' => $row->checksum_sha256];
    }

    /** Already authorized by the article draft context and scoped to its exact working version. */
    public function attachments(?object $article): array
    {
        if ($article === null || !$this->available()) return [];
        return DB::table('article_pdf_upload_links as link')
            ->join('article_pdf_uploads as upload', 'upload.id', '=', 'link.upload_id')
            ->where('link.article_id', $article->id)->where('link.version', $article->working_version)
            ->where('upload.article_id', $article->id)->whereColumn('upload.language', 'link.language')
            ->orderBy('link.language')->select('upload.*')->get()->map(fn ($row) => $this->summary($row))->all();
    }

    public function stage(Request $request): array
    {
        abort_unless($this->available() && $this->capacity() > 0, 503);
        abort_if($request->query() || array_diff(array_keys($request->all()), ['file', 'language']), 422);
        $data = validator($request->all(), ['file' => 'required|file', 'language' => 'required|string|in:en,fa,ar'])->validate();
        $file = $data['file'];
        $bytes = $file->getSize();
        $path = $file->getRealPath();
        abort_unless($file->isValid() && is_string($path) && is_int($bytes) && $bytes >= 5 && $bytes <= $this->capacity(), 422);
        $title = trim(basename(str_replace('\\', '/', $file->getClientOriginalName())));
        abort_unless(mb_check_encoding($title, 'UTF-8') && mb_strlen($title) <= 200 && $title !== ''
            && preg_match('/\.pdf$/iD', $title) && !preg_match('/[\x00-\x1f\x7f]/', $title), 422);
        $source = fopen($path, 'rb');
        abort_unless(is_resource($source), 422);
        try {
            abort_unless(fread($source, 5) === '%PDF-' && (new \finfo(FILEINFO_MIME_TYPE))->file($path) === 'application/pdf', 422);
            rewind($source);
            $hash = hash_init('sha256');
            abort_unless(hash_update_stream($hash, $source) === $bytes, 422);
            $checksum = hash_final($hash);
            rewind($source);
            return DB::transaction(function () use ($request, $data, $title, $bytes, $checksum, $source) {
                $actor = User::query()->whereKey($request->user()?->getAuthIdentifier())->lockForUpdate()->first();
                abort_unless($actor !== null && $actor->permitsAuthentication(), 403);
                $actor->setRelation('roles', $actor->roles()->sharedLock()->get());
                abort_unless($actor->canAccessAdminPanel(), 403);
                $staged = DB::table('article_pdf_uploads')->where('actor_user_id', $actor->id)->whereNull('article_id');
                $duplicate = (clone $staged)->where('checksum_sha256', $checksum)->where('language', $data['language'])
                    ->where('title', $title)->first();
                if ($duplicate !== null) return $this->summary($duplicate);
                abort_unless($staged->count() < 10, 409);
                $id = strtolower((string) Str::ulid());
                $key = 'quarantine/authored/'.$id.'/'.$checksum.'.pdf';
                abort_unless($this->storage->disk()->put($key, $source, ['visibility' => 'private', 'ContentType' => 'application/pdf']), 503);
                $stored = $this->storage->disk()->readStream($key);
                abort_unless(is_resource($stored), 503);
                try {
                    $storedHash = hash_init('sha256');
                    abort_unless(hash_update_stream($storedHash, $stored, $bytes + 1) === $bytes
                        && hash_equals($checksum, hash_final($storedHash)), 503);
                } finally { fclose($stored); }
                $rowId = DB::table('article_pdf_uploads')->insertGetId(['public_id' => $id, 'actor_user_id' => $actor->id,
                    'article_id' => null, 'language' => $data['language'], 'title' => $title, 'object_key' => $key,
                    'checksum_sha256' => $checksum, 'size_bytes' => $bytes, 'created_at' => now('UTC')]);
                // A failed DB commit can leave only a private orphan. No public media pointer is created.
                return $this->summary(DB::table('article_pdf_uploads')->find($rowId));
            });
        } finally { fclose($source); }
    }

    /** Called only under the ordinary catalog/actor/article draft transaction. */
    public function bind(Request $request, User $actor, int $articleId, int $version, ?int $previous,
        ?string $uploadId, array $prepared): void
    {
        if (!$this->available()) {
            abort_if($uploadId !== null, 503);
            return;
        }
        $languages = array_keys($prepared['translations']);
        if (($prepared['schema_version'] ?? 1) === 4) {
            $languages = array_intersect($languages, [$prepared['audience_language']]);
        }
        $links = [];
        if ($previous !== null) {
            foreach (DB::table('article_pdf_upload_links')->where('article_id', $articleId)->where('version', $previous)->get() as $link) {
                if (in_array($link->language, $languages, true)) $links[$link->language] = $link->upload_id;
            }
        }
        if ($uploadId !== null) {
            $upload = DB::table('article_pdf_uploads')->where('public_id', $uploadId)->lockForUpdate()->first();
            abort_unless($upload !== null && (int) $upload->actor_user_id === (int) $actor->id && $upload->article_id === null, 422);
            abort_unless(in_array($upload->language, $languages, true), 422);
            DB::table('article_pdf_uploads')->where('id', $upload->id)->update(['article_id' => $articleId]);
            $links[$upload->language] = $upload->id;
            $subject = new Article;
            $subject->setRawAttributes((array) DB::table('articles')->find($articleId), true);
            $subject->exists = true;
            $this->audit->log($request, $actor, 'admin.article_pdf.upload_attached', $subject, 'high', null,
                ['id' => $uploadId, 'version' => $version, 'language' => $upload->language, 'checksum_sha256' => $upload->checksum_sha256,
                    'size_bytes' => (int) $upload->size_bytes], reason: 'Editorial PDF file attached to exact article version.');
        }
        foreach ($links as $language => $id) {
            abort_unless(DB::table('article_pdf_uploads')->where('id', $id)->where('article_id', $articleId)->where('language', $language)->exists(), 409);
            DB::table('article_pdf_upload_links')->insert(['article_id' => $articleId, 'version' => $version, 'language' => $language, 'upload_id' => $id]);
        }
    }
}
