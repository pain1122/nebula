<?php

namespace App\Services\Recommendations;

use App\Models\AuditEvent;
use App\Models\RecommendationRule;
use App\Services\AuditLogger;
use App\Services\Health\HealthCatalog;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use InvalidArgumentException;

final class RecommendationAdministration
{
    public function __construct(private readonly RecommendationAuthority $authority, private readonly RecommendationContent $content,
        private readonly AuditLogger $audit) {}

    public function read(Request $request, ?string $id = null): array
    {
        $this->authority->enabled();

        return DB::transaction(function () use ($request, $id) {
            $this->authority->root($request);
            if ($id !== null) {
                abort_if($request->query() !== [], 422);
                $rule = DB::table('recommendation_rules')->where('public_id', strtolower($id))->first();
                abort_unless($rule !== null, 404);

                return $this->summary($rule) + ['content' => $this->content->snapshot($rule)];
            }

            if ($request->query() === ['options' => '1']) {
                $rules = DB::table('recommendation_rules')->orderBy('slug')->get([
                    'public_id', 'slug', 'enabled',
                    'content->translations->en->title as title_en', 'content->translations->fa->title as title_fa',
                ]);

                return ['items' => $rules->map(fn ($rule) => [
                    'id' => $rule->public_id, 'slug' => $rule->slug, 'enabled' => (bool) $rule->enabled,
                    'labels' => ['en' => $rule->title_en ?? '', 'fa' => $rule->title_fa ?? ''],
                ])->all()];
            }

            abort_if(array_diff(array_keys($request->query()), ['q', 'state', 'page']), 422);
            $data = validator($request->query(), ['q' => 'sometimes|string|max:100|not_regex:/[\x00-\x1f\x7f]/',
                'state' => 'sometimes|in:enabled,disabled', 'page' => 'sometimes|integer|min:1|max:10000'])->validate();
            $query = DB::table('recommendation_rules');
            if (! empty($data['q'])) {
                $pattern = '%'.strtr($data['q'], ['!' => '!!', '%' => '!%', '_' => '!_']).'%';
                $query->whereRaw("slug LIKE ? ESCAPE '!'", [$pattern]);
            }
            if (isset($data['state'])) {
                $query->where('enabled', $data['state'] === 'enabled');
            }
            $page = $query->orderByDesc('id')->paginate(12, ['id', 'public_id', 'slug', 'enabled', 'revision'], 'page', (int) ($data['page'] ?? 1));

            return ['items' => $page->getCollection()->map($this->summary(...))->all(),
                'pagination' => ['current_page' => $page->currentPage(), 'last_page' => $page->lastPage(), 'total' => $page->total()],
                'catalog' => HealthCatalog::response()];
        });
    }

    public function save(Request $request, ?string $id): array
    {
        $this->authority->enabled();
        $input = $this->input($request, $id);
        $id = $id === null ? null : strtolower($id);
        $requestHash = hash_hmac('sha256', $this->content->canonical(['id' => $id, 'input' => $input]), (string) config('app.key'));
        try {
            return DB::transaction(function () use ($request, $id, $input, $requestHash) {
                $this->authority->lockArticles();
                $actor = $this->authority->root($request, true);
                $action = 'recommendation.rule_saved';
                $event = AuditEvent::query()->where('actor_user_id', $actor->id)->where('action', $action)
                    ->where('after->action_key', $input['action_key'])->lockForUpdate()->first();
                if ($event !== null) {
                    abort_unless(hash_equals($event->after['request_hash'] ?? '', $requestHash), 409);

                    return ['id' => $event->subject_public_id, 'applied' => true];
                }

                $rule = $id === null ? null : DB::table('recommendation_rules')->where('public_id', $id)->lockForUpdate()->first();
                abort_if($id !== null && $rule === null, 404);
                $previous = $rule === null ? null : $this->summary($rule);
                abort_if($rule !== null && (int) $rule->revision !== $input['expected_revision'], 409);
                $revision = ($previous['revision'] ?? 0) + 1;
                abort_if($revision > 9007199254740991, 503);
                $retained = $rule !== null && ! $input['enabled'] ? $this->content->snapshot($rule)['targets'] : [];
                $value = $this->content->input($input['content'], $retained);
                if ($input['enabled'] && $this->content->languages($value) === []) {
                    throw new InvalidArgumentException('Enabled rules need one complete language.');
                }
                $values = ['slug' => $input['slug'], 'enabled' => $input['enabled'], 'revision' => $revision,
                    'content' => $this->content->canonical($value), 'content_hash' => $this->content->hash($value), 'updated_at' => now()];
                if ($rule === null) {
                    $key = DB::table('recommendation_rules')->insertGetId($values + ['public_id' => strtolower((string) Str::ulid()),
                        'author_user_id' => $actor->id, 'created_at' => now()]);
                } else {
                    $key = $rule->id;
                    DB::table('recommendation_rules')->where('id', $key)->update($values);
                }
                $saved = RecommendationRule::query()->findOrFail($key);
                $this->audit->log($request, $actor, $action, $saved, 'high', $previous,
                    ['id' => $saved->public_id, 'slug' => $input['slug'], 'enabled' => $input['enabled'], 'revision' => $revision,
                        'content_hash' => $values['content_hash'], 'action_key' => $input['action_key'], 'request_hash' => $requestHash],
                    reason: 'Recommendation rule saved.');

                return ['id' => $saved->public_id, 'applied' => true];
            }, 3);
        } catch (UniqueConstraintViolationException) {
            abort(409);
        }
    }

    private function summary(object $row): array
    {
        return ['id' => $row->public_id, 'slug' => $row->slug, 'enabled' => (bool) $row->enabled, 'revision' => (int) $row->revision];
    }

    private function input(Request $request, ?string $id): array
    {
        abort_unless($request->isJson() && strlen($request->getContent()) <= 65536 && $request->query() === [], 422);
        $input = json_decode($request->getContent(), true, 16);
        $fields = ['slug' => 'required|string|regex:/\A[a-z0-9][a-z0-9-]{1,158}[a-z0-9]\z/', 'enabled' => 'required|boolean',
            'action_key' => 'required|string|uuid', 'content' => 'required|array'];
        if ($id !== null) {
            $fields['expected_revision'] = 'required|integer|min:1|max:9007199254740991';
        }
        abort_unless(is_array($input) && ! array_is_list($input) && ! array_diff(array_keys($input), array_keys($fields))
            && is_bool($input['enabled'] ?? null)
            && ($id === null || is_int($input['expected_revision'] ?? null)), 422);

        return validator($input, $fields)->validate();
    }
}
