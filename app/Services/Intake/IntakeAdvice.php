<?php

namespace App\Services\Intake;

use App\Models\PatientIntakeSubmission;
use App\Models\User;
use App\Services\Health\HealthCatalog;
use App\Services\Health\HealthInput;
use App\Services\Health\PatientHealthService;
use DateTimeImmutable;
use SensitiveParameter;

final class IntakeAdvice
{
    public static function profile(#[SensitiveParameter] PatientIntakeSubmission $submission, User $owner): array
    {
        $payload = $submission->payload;
        $answers = $payload['answers'];
        $facts = [];
        $measurements = [];
        $recordedAt = $submission->submitted_at->toIso8601String();
        $ready = IntakeDefinition::ready($answers);
        $compatible = ($payload['definition']['recommendation_profile'] ?? null) === IntakeDefinition::RECOMMENDATION_PROFILE;

        if ($ready && $compatible) {
            $answers = array_intersect_key($answers, self::compatibleQuestions($payload['definition']));
            $facts['birth_date'] = $answers['birth_date'] ?? null;
            $assessmentDate = $submission->submitted_at->setTimezone('Asia/Tehran')->toDateString();
            foreach (['weight' => ['weight_kg', 'kg'], 'height' => ['height_cm', 'cm']] as $metric => [$key, $unit]) {
                $value = self::measurement($metric, $answers[$key] ?? null);
                if ($value !== null) {
                    $measurements[$metric] = [
                        'metric' => $metric,
                        'unit' => $unit,
                        'value' => number_format($value, 2, '.', ''),
                        'measured_on' => $assessmentDate,
                        'recorded_at' => $recordedAt,
                        'source' => 'self_report',
                    ];
                }
            }
            $conditions = [];
            foreach ([
                'q01' => 'condition.hypertension',
                'q02' => 'condition.diabetes',
                'q03' => 'condition.hyperlipidemia',
            ] as $key => $condition) {
                $positive = $key === 'q02' ? ['type_1', 'type_2', 'diabetes_unspecified'] : ['yes'];
                if (in_array($answers[$key] ?? null, $positive, true)) {
                    $conditions[] = $condition;
                }
            }
            if ($conditions !== []) {
                $facts['conditions'] = ['status' => 'yes', 'codes' => $conditions];
            }
            $facts['smoking'] = match ($answers['q07'] ?? null) {
                'daily', 'occasional' => array_intersect(['cigarette', 'hookah'], $answers['tobacco_products'] ?? []) !== [] ? 'yes' : null,
                'never', 'former' => 'no',
                default => null,
            };
            $facts['low_activity'] = match ($answers['q12'] ?? null) {
                'less', 'almost_none' => 'yes',
                'at_least' => 'no',
                default => null,
            };
            $facts['stress'] = in_array('stress', $answers['q15'] ?? [], true) ? 'yes' : null;
            $facts['gender'] = in_array($answers['sex'] ?? null, ['male', 'female'], true) ? $answers['sex'] : null;
            $facts['pregnancy'] = in_array($answers['q22'] ?? null, ['yes', 'no'], true) ? $answers['q22'] : null;
        }

        $provenance = [];
        foreach (array_filter($facts, fn (mixed $value): bool => $value !== null) as $key => $value) {
            $provenance[$key] = [
                'value' => $value,
                'source' => 'self_report',
                'asserted_at' => $recordedAt,
            ];
        }

        $age = now()->timestamp - $submission->submitted_at->timestamp;
        $recent = $age >= 0 && $age < PatientHealthService::ANSWER_CONFIRMATION_SECONDS;
        $scores = self::scores($payload, $recent && (! $compatible || $ready));

        return [
            'owner_id' => $owner->public_id,
            'schema_version' => 1,
            'catalog' => ['version' => HealthCatalog::VERSION],
            'provenance' => $provenance,
            'measurements' => $measurements,
            'recommendation_answers_confirmed' => $recent && ($compatible ? $ready : $scores !== []),
            'assessment_scores' => $scores,
            'recommendation_categories' => $recent ? ($payload['recommendation_categories'] ?? []) : [],
        ];
    }

    private static function scores(#[SensitiveParameter] array $payload, bool $active): array
    {
        $totals = [];
        foreach ($payload['definition']['recommendation_scoring'] ?? [] as $key => $binding) {
            $selected = $active ? (array) ($payload['answers'][$key] ?? []) : [];
            foreach ($binding['scores'] as $choice => $points) {
                $rule = $binding['answer_rules'][$choice] ?? $binding['rule_id'];
                if (! array_key_exists($rule, $totals)) {
                    $totals[$rule] = null;
                }
                if (in_array($choice, $selected, true)) {
                    $totals[$rule] = ($totals[$rule] ?? 0) + $points;
                }
            }
        }

        return $totals;
    }

    public static function needs(#[SensitiveParameter] PatientIntakeSubmission $submission): array
    {
        $payload = $submission->payload;
        $question = self::questionsByKey($payload['definition'])['q21'] ?? null;
        if (($question['type'] ?? null) !== 'multiple') {
            return [];
        }

        return array_column(array_filter(self::selectedChoices($question, $payload['answers']),
            fn (array $choice): bool => ! ($choice['exclusive'] ?? false)), 'label');
    }

    public static function healthPromotion(#[SensitiveParameter] PatientIntakeSubmission $submission): ?array
    {
        $payload = $submission->payload;
        if (($payload['definition']['recommendation_profile'] ?? null) !== IntakeDefinition::RECOMMENDATION_PROFILE) {
            return null;
        }

        $questions = self::compatibleQuestions($payload['definition']);
        $answers = array_intersect_key($payload['answers'], $questions);
        $assessedOn = $submission->submitted_at->setTimezone('Asia/Tehran')->startOfDay();
        $birth = isset($answers['birth_date'])
            ? DateTimeImmutable::createFromFormat('!Y-m-d', $answers['birth_date'], $assessedOn->getTimezone())
            : false;
        $heightCm = self::measurement('height', $answers['height_cm'] ?? null);
        $weightKg = self::measurement('weight', $answers['weight_kg'] ?? null);

        $factors = [];
        foreach (['q01', 'q02', 'q03', 'q05', 'q06', 'q07', 'q08', 'q09', 'q12', 'q15', 'q22'] as $key) {
            $selected = self::selectedChoices($questions[$key] ?? null, $answers);
            if ($selected !== []) {
                $factors[] = ['key' => $key, 'question' => $questions[$key]['label'], 'answers' => array_column($selected, 'label')];
            }
        }

        $exclusive = array_filter(self::selectedChoices($questions['q21'] ?? null, $answers),
            fn (array $choice): bool => $choice['exclusive'] ?? false);

        return [
            'source' => match ($payload['source'] ?? null) {
                'patient', 'onboarding_operator' => $payload['source'],
                default => null,
            },
            'readiness' => array_column(self::selectedChoices($questions['readiness'] ?? null, $answers), 'label')[0] ?? null,
            'age_years' => $birth && $birth <= $assessedOn ? $birth->diff($assessedOn)->y : null,
            'height_cm' => $heightCm,
            'weight_kg' => $weightKg,
            'bmi' => $heightCm !== null && $weightKg !== null ? PatientHealthService::bmi($heightCm, $weightKg) : null,
            'reported_factors' => $factors,
            'education_response' => array_column($exclusive, 'label')[0] ?? null,
            'guidance' => self::guidance($questions, $answers),
        ];
    }

    private static function guidance(array $questions, #[SensitiveParameter] array $answers): array
    {
        $copy = json_decode(file_get_contents(resource_path('intake/erfan-v1-guidance.json')), true, flags: JSON_THROW_ON_ERROR);
        $notes = [];

        foreach ($copy as $key => $messages) {
            $selected = array_column(self::selectedChoices($questions[$key] ?? null, $answers), null, 'key');
            foreach (array_intersect_key($messages, $selected) as $choice => $message) {
                if (! ($selected[$choice]['exclusive'] ?? false)) {
                    $notes[] = ['question_key' => $key, 'choice_key' => $choice, 'message' => $message];
                }
            }
        }

        return $notes;
    }

    private static function measurement(string $metric, #[SensitiveParameter] ?string $answer): ?float
    {
        if ($answer === null || ! is_numeric($answer)) {
            return null;
        }

        $hundredths = HealthInput::measurementHundredths($metric, (string) (float) $answer);

        return $hundredths === null ? null : $hundredths / 100;
    }

    private static function selectedChoices(?array $question, #[SensitiveParameter] array $answers): array
    {
        $selected = (array) ($answers[$question['key'] ?? ''] ?? []);

        return array_filter($question['choices'] ?? [], fn (array $choice): bool => in_array($choice['key'], $selected, true));
    }

    private static function compatibleQuestions(array $definition): array
    {
        $original = self::questionsByKey(IntakeDefinition::erfanTemplate()['intake_definition']);

        return array_filter(
            self::questionsByKey($definition),
            fn (array $question, string $key): bool => isset($original[$key]) && $original[$key] == $question,
            ARRAY_FILTER_USE_BOTH,
        );
    }

    private static function questionsByKey(array $definition): array
    {
        return array_column(array_merge(...array_column($definition['sections'], 'questions')), null, 'key');
    }
}
