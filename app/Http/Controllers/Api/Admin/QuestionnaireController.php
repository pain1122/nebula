<?php

namespace App\Http\Controllers\Api\Admin;

use App\Http\Controllers\Api\ApiController;
use App\Http\Requests\Admin\UpsertQuestionnaireRequest;
use App\Http\Resources\AdminQuestionnaireResource;
use App\Models\Questionnaire;
use App\Services\AuditLogger;
use App\Services\Intake\IntakeDefinition;
use App\Services\QuestionnaireRichTextSanitizer;
use App\Support\AdminPanelFilters;
use App\Support\QuerySorting;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Schema;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

class QuestionnaireController extends ApiController
{
    public function __construct(private readonly QuestionnaireRichTextSanitizer $richTextSanitizer) {}

    public function intakeTemplate(Request $request)
    {
        Gate::forUser($request->user())->authorize('create', Questionnaire::class);

        return $this->successResponse(data: IntakeDefinition::erfanTemplate());
    }

    public function index(Request $request)
    {
        Gate::forUser($request->user())->authorize('viewAny', Questionnaire::class);
        $filters = AdminPanelFilters::validate($request, [
            'status' => ['nullable', Rule::in(['draft', 'published'])],
            'version' => ['nullable', 'integer', 'min:1'],
            'author_id' => ['nullable', 'integer', 'min:1'],
        ]);
        $query = Questionnaire::query()
            ->withCount('questions');

        if ($request->filled('q')) {
            $term = trim((string) $request->query('q'));
            $query->where(function ($q) use ($term): void {
                $q->where('title', 'like', "%{$term}%")
                    ->orWhere('slug', 'like', "%{$term}%");
            });
        }

        if ($request->filled('status')) {
            $query->where('status', $request->query('status'));
        }

        foreach (['version' => 'version', 'author_id' => 'author_user_id'] as $filter => $column) {
            if (! empty($filters[$filter])) {
                $query->where($column, $filters[$filter]);
            }
        }
        AdminPanelFilters::dates($query, $filters);
        QuerySorting::apply($query, $request, [
            'id' => 'questionnaires.id',
            'title' => 'questionnaires.title',
            'slug' => 'questionnaires.slug',
            'status' => 'questionnaires.status',
            'created_at' => 'questionnaires.created_at',
            'updated_at' => 'questionnaires.updated_at',
            'questions_count' => 'questions_count',
        ], 'id', 'desc');

        $questionnaires = $query->orderByDesc('id')->paginate(min($filters['per_page'] ?? 20, 100));

        return $this->successResponse(
            data: AdminQuestionnaireResource::collection($questionnaires->getCollection())->resolve($request),
            message: 'Admin questionnaires.',
            meta: [
                'pagination' => [
                    'current_page' => $questionnaires->currentPage(),
                    'last_page' => $questionnaires->lastPage(),
                    'per_page' => $questionnaires->perPage(),
                    'total' => $questionnaires->total(),
                ],
            ],
        );
    }

    public function show(Request $request, Questionnaire $questionnaire)
    {
        Gate::forUser($request->user())->authorize('view', $questionnaire);
        $questionnaire->load([
            'questions.choices' => fn ($q) => $q->orderBy('sort_order'),
            'recommendations' => fn ($q) => $q->orderBy('priority')->orderBy('min_score'),
        ]);

        return $this->successResponse(
            data: (new AdminQuestionnaireResource($questionnaire))->resolve($request),
            message: 'Admin questionnaire.',
        );
    }

    public function store(UpsertQuestionnaireRequest $request, AuditLogger $auditLogger)
    {
        Gate::authorize('create', Questionnaire::class);
        $data = $request->validated();
        $this->validateScoringRules($request, $data['intake_definition']['recommendation_scoring'] ?? []);
        $reason = $data['reason'] ?? null;
        unset($data['reason']);

        $questionnaire = DB::transaction(function () use ($data, $reason, $request, $auditLogger) {
            $q = Questionnaire::create([
                'title' => $data['title'],
                'slug' => $data['slug'],
                'status' => $data['status'] ?? 'draft',
                'cover_image_url' => $data['cover_image_url'] ?? null,
                'content_html' => $this->richTextSanitizer->sanitize($data['content_html'] ?? null),
                'intake_definition' => $data['intake_definition'] ?? null,
                'author_user_id' => request()->user()?->id,
                'published_at' => ($data['status'] ?? 'draft') === 'published' ? now() : null,
            ]);

            $this->syncNested($q, $data);

            $auditLogger->log(
                request: $request,
                actor: $request->user(),
                action: 'admin.questionnaire.created',
                subject: $q,
                riskLevel: 'high',
                before: null,
                after: $this->auditSnapshot($q),
                reason: $reason,
            );

            return $q->fresh()->load(['questions.choices', 'recommendations']);
        });

        return $this->successResponse(
            data: (new AdminQuestionnaireResource($questionnaire))->resolve($request),
            message: 'Questionnaire created.',
            status: 201,
        );
    }

    public function update(UpsertQuestionnaireRequest $request, Questionnaire $questionnaire, AuditLogger $auditLogger)
    {
        Gate::authorize('update', $questionnaire);
        $data = $request->validated();
        $reason = $data['reason'] ?? null;
        unset($data['reason']);

        $questionnaire = DB::transaction(function () use ($questionnaire, $data, $reason, $request, $auditLogger) {
            $lockedQuestionnaire = Questionnaire::query()->lockForUpdate()->findOrFail($questionnaire->getKey());
            if (isset($data['expected_version'])) {
                abort_unless($lockedQuestionnaire->version === $data['expected_version'], 409, 'Questionnaire changed; refresh before saving.');
            }
            abort_unless(($lockedQuestionnaire->intake_definition !== null) === isset($data['intake_definition']), 422, 'Questionnaire type cannot change.');
            $this->validateScoringRules(
                $request, $data['intake_definition']['recommendation_scoring'] ?? [],
                $lockedQuestionnaire->intake_definition['recommendation_scoring'] ?? [],
            );
            $before = $this->auditSnapshot($lockedQuestionnaire);
            $lockedQuestionnaire->update([
                'title' => $data['title'],
                'slug' => $data['slug'],
                'status' => $data['status'] ?? $lockedQuestionnaire->status,
                'cover_image_url' => $data['cover_image_url'] ?? null,
                'content_html' => $this->richTextSanitizer->sanitize($data['content_html'] ?? null),
                'intake_definition' => $data['intake_definition'] ?? null,
                'version' => $lockedQuestionnaire->version + 1,
                'published_at' => ($data['status'] ?? $lockedQuestionnaire->status->value) === 'published'
                    ? ($lockedQuestionnaire->published_at ?? now())
                    : null,
            ]);

            $this->syncNested($lockedQuestionnaire, $data);

            $auditLogger->log(
                request: $request,
                actor: $request->user(),
                action: 'admin.questionnaire.updated',
                subject: $lockedQuestionnaire,
                riskLevel: 'high',
                before: $before,
                after: $this->auditSnapshot($lockedQuestionnaire),
                reason: $reason,
            );

            return $lockedQuestionnaire->fresh()->load(['questions.choices', 'recommendations']);
        });

        return $this->successResponse(
            data: (new AdminQuestionnaireResource($questionnaire))->resolve($request),
            message: 'Questionnaire updated.',
        );
    }

    public function destroy(Request $request, Questionnaire $questionnaire, AuditLogger $auditLogger)
    {
        Gate::authorize('delete', $questionnaire);
        $data = $request->validate(['reason' => ['required', 'string', 'max:1000'], 'expected_version' => ['sometimes', 'integer', 'min:1']]);

        DB::transaction(function () use ($request, $questionnaire, $auditLogger, $data): void {
            $lockedQuestionnaire = Questionnaire::query()->lockForUpdate()->findOrFail($questionnaire->getKey());
            if (isset($data['expected_version'])) {
                abort_unless($lockedQuestionnaire->version === $data['expected_version'], 409, 'Questionnaire changed; refresh before archiving.');
            }
            $before = $this->auditSnapshot($lockedQuestionnaire);
            $lockedQuestionnaire->delete();
            $auditLogger->log(
                request: $request,
                actor: $request->user(),
                action: 'admin.questionnaire.archived',
                subject: $lockedQuestionnaire,
                riskLevel: 'critical',
                before: $before,
                after: $this->auditSnapshot($lockedQuestionnaire),
                reason: trim($data['reason']),
            );
        });

        return response()->noContent();
    }

    /** @return array<string, mixed> */
    private function auditSnapshot(Questionnaire $questionnaire): array
    {
        return [
            'slug' => $questionnaire->slug,
            'status' => $questionnaire->status->value,
            'version' => $questionnaire->version,
            'published_at' => $questionnaire->published_at?->toISOString(),
            'deleted_at' => $questionnaire->deleted_at?->toISOString(),
        ];
    }

    private function validateScoringRules(Request $request, array $scoring, array $previous = []): void
    {
        if ($scoring == $previous) {
            return;
        }
        abort_unless($request->user()->isRootAdmin(), 403);
        $overrides = array_map('array_values', array_column($scoring, 'answer_rules'));
        $ids = array_unique(array_merge(array_column($scoring, 'rule_id'), ...$overrides));
        if ($ids !== [] && (! Schema::hasTable('recommendation_rules')
            || DB::table('recommendation_rules')->whereIn('public_id', $ids)->count() !== count($ids))) {
            throw ValidationException::withMessages([
                'intake_definition.recommendation_scoring' => 'Choose an existing recommendation rule.',
            ]);
        }
    }

    private function syncNested(Questionnaire $q, array $data): void
    {
        if ($q->intake_definition !== null) {
            return;
        }

        // پاک‌سازی کامل و درج مجدد (MVP ساده و بدون دردسر)
        // بعداً اگر لازم شد می‌کنیم diff-based برای حفظ ID ها.
        $q->questions()->delete();
        $q->recommendations()->delete();

        foreach ($data['questions'] as $qi => $question) {
            $createdQ = $q->questions()->create([
                'text' => $question['text'],
                'sort_order' => $question['sort_order'] ?? $qi,
            ]);

            foreach ($question['choices'] as $ci => $choice) {
                $createdQ->choices()->create([
                    'text' => $choice['text'],
                    'score' => $choice['score'],
                    'sort_order' => $choice['sort_order'] ?? $ci,
                ]);
            }
        }

        if (! empty($data['recommendations'])) {
            foreach ($data['recommendations'] as $ri => $rec) {
                $q->recommendations()->create([
                    'min_score' => $rec['min_score'],
                    'max_score' => $rec['max_score'],
                    'title' => $rec['title'],
                    'body_html' => $this->richTextSanitizer->sanitize($rec['body_html'] ?? null),
                    'priority' => $rec['priority'] ?? $ri,
                    'conditions' => $rec['conditions'] ?? null,
                ]);
            }
        }
    }
}
