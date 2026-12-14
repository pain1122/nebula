<?php

use App\Http\Controllers\Api\Admin\QuestionnaireController;
use App\Http\Requests\Admin\UpsertQuestionnaireRequest;
use App\Models\Questionnaire;
use App\Models\User;
use App\Services\AuditLogger;
use App\Services\Intake\IntakeDefinition;
use App\Services\Intake\IntakeSubmissions;
use App\Services\Recommendations\RecommendationAdministration;
use App\Services\Recommendations\RecommendationAuthority;
use App\Services\Recommendations\RecommendationContent;
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Routing\Route;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;

require_once __DIR__.'/apply-sapiba-recommendations.php';

function sapibaActiveAssessmentPlan(Questionnaire $form): array
{
    $mapping = json_decode(file_get_contents(resource_path('intake/sapiba-recommendation-scores.json')), true, flags: JSON_THROW_ON_ERROR);
    $legacy = [
        'sapiba-blood-pressure' => ['conditions', 'contains', 'condition.hypertension'],
        'sapiba-diabetes' => ['conditions', 'contains', 'condition.diabetes'],
        'sapiba-blood-fat' => ['conditions', 'contains', 'condition.hyperlipidemia'],
        'sapiba-addiction' => ['smoking', 'eq', 'yes'],
        'sapiba-physical-activity' => ['low_activity', 'eq', 'yes'],
        'sapiba-stress' => ['stress', 'eq', 'yes'],
        'sapiba-sex-men' => ['gender', 'eq', 'male'],
        'sapiba-sex-women' => ['gender', 'eq', 'female'],
        'sapiba-pregnancy' => ['pregnancy', 'eq', 'yes'],
    ];
    $content = app(RecommendationContent::class);
    $rules = DB::table('recommendation_rules')->whereIn('slug', array_keys($legacy))->get()->keyBy('slug');
    $definition = $form->intake_definition;
    $template = IntakeDefinition::erfanTemplate()['intake_definition'];
    if ($rules->count() !== 9 || array_diff_key($definition, ['recommendation_scoring' => true]) != $template) {
        throw new DomainException('The published assessment or nine source rules differ from the expected setup.');
    }

    $updates = [];
    $original = [];
    $targets = 0;
    foreach ($legacy as $slug => [$field, $operator, $value]) {
        $rule = $rules[$slug];
        $snapshot = $content->snapshot($rule);
        $condition = ['field' => $field, 'operator' => $operator, 'value' => $value, 'max_age_days' => null];
        if ($field !== 'gender') {
            $condition['confirm_answers'] = true;
        }
        $scored = ['field' => 'assessment_score', 'operator' => 'gte', 'value' => $mapping['minimums'][$slug],
            'max_age_days' => null, 'fallback' => $condition];
        if ($field === 'pregnancy') {
            $scored = ['all' => [$scored, ['field' => 'gender', 'operator' => 'eq', 'value' => 'female', 'max_age_days' => null]]];
        }
        $current = $snapshot['definition']['include'];
        if (! $rule->enabled || $snapshot['definition']['exclude'] !== null || ($current != $condition && $current != $scored)) {
            throw new DomainException('Unexpected rule conditions or state for '.$slug.'.');
        }
        $targets += count($snapshot['targets']);
        $original[$slug] = ['id' => $rule->public_id, 'revision' => (int) $rule->revision, 'enabled' => (bool) $rule->enabled, 'content' => $snapshot];
        if ($current != $scored) {
            $snapshot['definition']['include'] = $scored;
            $snapshot['targets'] = array_column($snapshot['targets'], 'id');
            $updates[$slug] = $snapshot;
        }
    }
    $pins = array_column($original, 'content');
    $published = $content->publishedTargets($pins);
    if ($targets !== 11 || ! collect($pins)->every(fn ($snapshot) => $content->targetPinsCurrent($snapshot, $published))) {
        throw new DomainException('The eleven published article links must be current.');
    }

    $scoring = [];
    foreach ($mapping['questions'] as $key => $binding) {
        $scoring[$key] = ['rule_id' => $rules[$binding['rule']]->public_id, 'scores' => $binding['scores']];
        if (isset($binding['answer_rules'])) {
            $scoring[$key]['answer_rules'] = array_map(fn ($slug) => $rules[$slug]->public_id, $binding['answer_rules']);
        }
    }
    if (isset($definition['recommendation_scoring']) && $definition['recommendation_scoring'] != $scoring) {
        throw new DomainException('The assessment already has different score settings.');
    }
    $definition['recommendation_scoring'] = $scoring;
    IntakeDefinition::validate($definition);

    return ['definition' => $definition, 'original' => $original, 'updates' => $updates];
}

function saveSapibaAssessmentQuestionnaire(Questionnaire $form, array $definition, User $actor): void
{
    auth()->setUser($actor);
    $request = UpsertQuestionnaireRequest::create('/api/admin/questionnaires/'.$form->id, 'PUT', [
        'title' => $form->title, 'slug' => $form->slug, 'status' => $form->status->value,
        'cover_image_url' => $form->cover_image_url, 'content_html' => $form->content_html,
        'intake_definition' => $definition, 'expected_version' => $form->version,
    ]);
    $route = new Route('PUT', 'api/admin/questionnaires/{questionnaire}', []);
    $route->bind($request)->setParameter('questionnaire', $form);
    $request->setRouteResolver(fn () => $route)->setUserResolver(fn () => $actor);
    $request->setContainer(app())->setRedirector(app('redirect'))->validateResolved();
    app(QuestionnaireController::class)->update($request, $form, app(AuditLogger::class));
}

if (realpath($_SERVER['SCRIPT_FILENAME'] ?? '') !== __FILE__) {
    return;
}

try {
    $mode = $argv[1] ?? '';
    if (PHP_SAPI !== 'cli' || posix_geteuid() !== 33 || getcwd() !== '/var/www' || count($argv) !== 2
        || ! in_array($mode, ['--inspect', '--apply-local'], true)) {
        throw new DomainException('Use the local app container as UID 33 with --inspect or --apply-local.');
    }
    require_once '/var/www/vendor/autoload.php';
    $app = require '/var/www/bootstrap/app.php';
    $app->make(Kernel::class)->bootstrap();
    if (! app()->environment('local') || ! app(RecommendationAuthority::class)->patientMatchingEnabled()) {
        throw new DomainException('Local recommendation matching must be enabled.');
    }
    try {
        $actor = $mode === '--apply-local' ? sapibaRecommendationOperator() : null;
    } catch (RuntimeException $error) {
        throw new DomainException('The local root-admin authentication step could not be completed.');
    }
    $result = DB::transaction(function () use ($actor) {
        $intakes = app(IntakeSubmissions::class);
        $intakes->lockRecommendationCatalog();
        $request = $actor === null ? null : sapibaRecommendationRequest($actor, 'GET');
        if ($actor !== null) {
            app(RecommendationAuthority::class)->root($request, true);
        }
        $preview = User::where('email', 'patient@checkupino.test')->lockForUpdate()->first();
        $form = $intakes->published()->where('slug', IntakeDefinition::erfanTemplate()['slug'])->lockForUpdate()->sole();
        $plan = sapibaActiveAssessmentPlan($form);
        $changes = $form->intake_definition != $plan['definition'];
        $prior = $preview !== null && $preview->hasRole('patient') ? $intakes->latestForRecommendations($preview) : null;
        $backfill = $prior !== null && (int) $prior->questionnaire_id === (int) $form->id
            && ! array_key_exists('recommendation_categories', $prior->payload);
        if ($actor === null) {
            return ['assessment_version' => $form->version, 'scored_questions' => count($plan['definition']['recommendation_scoring']),
                'rule_updates' => count($plan['updates']), 'assessment_update' => $changes, 'demo_backfill' => $backfill];
        }

        $backup = null;
        if ($changes || $plan['updates'] !== [] || $backfill) {
            $backup = '.local/assessment-scoring-before-'.gmdate('Ymd-His').'-'.Str::random(6).'.json';
            $contents = json_encode(['form_id' => $form->public_id, 'version' => $form->version, 'definition' => $form->intake_definition,
                'rules' => $plan['original'], 'demo_metadata_was_missing' => $backfill], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
            if (file_put_contents(base_path($backup), $contents, LOCK_EX) !== strlen($contents)) {
                throw new DomainException('Could not retain the pre-change configuration.');
            }
        }
        $writer = app(RecommendationAdministration::class);
        foreach ($plan['updates'] as $slug => $content) {
            $previous = $plan['original'][$slug];
            $writer->save(sapibaRecommendationRequest($actor, 'PUT', [
                'slug' => $slug, 'enabled' => $previous['enabled'], 'expected_revision' => $previous['revision'],
                'action_key' => (string) Str::uuid(), 'content' => $content,
            ]), $previous['id']);
        }
        if ($changes) {
            saveSapibaAssessmentQuestionnaire($form, $plan['definition'], $actor);
        }
        $categories = null;
        if ($backfill) {
            $metadata = $intakes->categoryMetadata($prior, $preview);
            $prior->payload = $prior->payload + ['recommendation_categories' => $metadata];
            $prior->save();
            $categories = count($metadata);
            app(AuditLogger::class)->log($request, $actor, 'patient.intake.categories_backfilled', $prior, 'high', null,
                ['category_count' => $categories]);
        }

        return ['assessment_version' => $form->fresh()->version, 'rules_updated' => count($plan['updates']),
            'scored_questions' => count($plan['definition']['recommendation_scoring']), 'demo_saved_categories' => $categories, 'backup' => $backup];
    });
    fwrite(STDOUT, json_encode($result, JSON_THROW_ON_ERROR).PHP_EOL);
} catch (DomainException $error) {
    fwrite(STDERR, $error->getMessage().PHP_EOL);
    exit(1);
} catch (Throwable $error) {
    $status = $error instanceof HttpExceptionInterface ? ' HTTP '.$error->getStatusCode() : '';
    fwrite(STDERR, 'Assessment configuration failed ('.$error::class.$status.').'.PHP_EOL);
    exit(1);
}
