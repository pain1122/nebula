<?php

namespace App\Services\Intake;

use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\ValidationException;
use SensitiveParameter;

final class IntakeDefinition
{
    public const RECOMMENDATION_PROFILE = 'erfan-v1';

    public const DEFAULT_SLUG = 'erfan-health-intake';

    public const MAX_CHOICE_SCORE = 1000000;

    public const MAX_RULE_SCORE = 120 * 40 * self::MAX_CHOICE_SCORE;

    public static function erfanTemplate(): array
    {
        return json_decode(file_get_contents(resource_path('intake/erfan-v1.json')), true, 32, JSON_THROW_ON_ERROR);
    }

    public static function completed(#[SensitiveParameter] array $payload): bool
    {
        if (($payload['consent'] ?? null) !== true) {
            return false;
        }
        foreach ($payload['definition']['sections'] as $section) {
            if (in_array('readiness', array_column($section['questions'], 'key'), true)) {
                return self::ready($payload['answers']);
            }
        }

        return true;
    }

    public static function ready(#[SensitiveParameter] array $answers): bool
    {
        return in_array($answers['readiness'] ?? null, ['ready', 'assisted'], true);
    }

    public static function validate(array $definition): void
    {
        $key = ['required', 'string', 'regex:/\A[a-z][a-z0-9_]{0,47}\z/'];
        $labels = ['required', 'array:en,fa', 'required_array_keys:en,fa'];
        $label = ['required', 'string', 'max:1200'];
        $section = 'intake_definition.sections.*';
        $question = $section.'.questions.*';
        $rules = [
            'intake_definition' => ['required', 'array:version,sections,recommendation_profile,recommendation_scoring'],
            'intake_definition.version' => ['required', 'integer:strict', 'in:1'],
            'intake_definition.recommendation_profile' => ['sometimes', 'in:'.self::RECOMMENDATION_PROFILE],
            'intake_definition.recommendation_scoring' => ['sometimes', 'array', 'min:1', 'max:120'],
            'intake_definition.recommendation_scoring.*' => ['required', 'array:rule_id,scores,answer_rules'],
            'intake_definition.recommendation_scoring.*.rule_id' => ['required', 'string', 'ulid', 'lowercase'],
            'intake_definition.recommendation_scoring.*.scores' => ['required', 'array', 'max:40'],
            'intake_definition.recommendation_scoring.*.scores.*' => ['required', 'integer:strict', 'between:-'.self::MAX_CHOICE_SCORE.','.self::MAX_CHOICE_SCORE],
            'intake_definition.recommendation_scoring.*.answer_rules' => ['sometimes', 'array', 'min:1', 'max:40'],
            'intake_definition.recommendation_scoring.*.answer_rules.*' => ['required', 'string', 'ulid', 'lowercase'],
            'intake_definition.sections' => ['required', 'array', 'list', 'min:1', 'max:32'],
            $section => ['required', 'array:key,label,when,questions'],
            $section.'.key' => $key,
            $section.'.label' => $labels,
            $section.'.label.*' => $label,
            $section.'.questions' => ['required', 'array', 'list', 'min:1', 'max:32'],
            $question => ['required', 'array:key,label,type,required,choices,when'],
            $question.'.key' => $key,
            $question.'.label' => $labels,
            $question.'.label.*' => $label,
            $question.'.type' => ['required', 'in:single,multiple,text,date,number'],
            $question.'.required' => ['required', 'boolean:strict'],
            $question.'.choices' => ['sometimes', 'array', 'list', 'min:1', 'max:40'],
            $question.'.choices.*' => ['required', 'array:key,label,exclusive'],
            $question.'.choices.*.key' => $key,
            $question.'.choices.*.label' => $labels,
            $question.'.choices.*.label.*' => $label,
            $question.'.choices.*.exclusive' => ['sometimes', 'boolean:strict'],
        ];
        foreach ([$section, $question] as $path) {
            $rules[$path.'.when'] = ['sometimes', 'array:question,choices', 'required_array_keys:question,choices'];
            $rules[$path.'.when.question'] = ['required_with:'.$path.'.when', ...array_slice($key, 1)];
            $rules[$path.'.when.choices'] = ['required_with:'.$path.'.when', 'array', 'list', 'min:1', 'max:40'];
            $rules[$path.'.when.choices.*'] = $key;
        }
        Validator::make(['intake_definition' => $definition], $rules)->validate();

        $sections = [];
        $questions = [];
        foreach ($definition['sections'] as $group) {
            self::require(! isset($sections[$group['key']]), 'Each section needs a unique key.');
            $sections[$group['key']] = true;
            self::validateCondition($group['when'] ?? null, $questions);
            foreach ($group['questions'] as $field) {
                self::require(! isset($questions[$field['key']]), 'Each question needs a unique key.');
                self::validateCondition($field['when'] ?? null, $questions);
                $choiceKeys = array_column($field['choices'] ?? [], 'key');
                $isChoice = in_array($field['type'], ['single', 'multiple'], true);
                self::require($isChoice === ($choiceKeys !== []), 'Choice fields need options, and options belong to choice fields.');
                self::require(count(array_unique($choiceKeys)) === count($choiceKeys), 'Each option in a question needs a unique key.');
                $questions[$field['key']] = $choiceKeys;
            }
        }
        self::require(count($questions) <= 120, 'An intake can contain up to 120 questions.');
        foreach ($definition['recommendation_scoring'] ?? [] as $question => $scoring) {
            $choices = $questions[$question] ?? [];
            $scored = array_keys($scoring['scores']);
            self::require($choices !== [] && array_diff($scored, $choices) === []
                && array_diff(array_keys($scoring['answer_rules'] ?? []), $scored) === [],
                'Scoring must reference an existing choice question and its options.');
        }
    }

    public static function supportsRecommendations(#[SensitiveParameter] array $definition): bool
    {
        return ($definition['recommendation_profile'] ?? null) === self::RECOMMENDATION_PROFILE
            || ! empty($definition['recommendation_scoring']);
    }

    private static function validateCondition(?array $when, array $questions): void
    {
        if ($when !== null) {
            self::require(
                isset($questions[$when['question']]) && array_diff($when['choices'], $questions[$when['question']]) === [],
                'A condition must reference options from an earlier question.',
            );
        }
    }

    public static function normalize(array $definition, #[SensitiveParameter] array $input): array
    {
        $accepted = [];
        $errors = [];
        $visible = [];
        foreach ($definition['sections'] as $section) {
            if (! self::matches($section['when'] ?? null, $accepted)) {
                continue;
            }
            foreach ($section['questions'] as $question) {
                if (! self::matches($question['when'] ?? null, $accepted)) {
                    continue;
                }
                $key = $question['key'];
                $visible[$key] = true;
                $answer = $input[$key] ?? null;
                if ($answer === null || $answer === '' || $answer === []) {
                    if ($question['required']) {
                        $errors['answers.'.$key] = 'An answer is required.';
                    }

                    continue;
                }
                $value = self::answer($question, $answer);
                if ($value === null) {
                    $errors['answers.'.$key] = 'Select valid options or enter a valid value.';
                } else {
                    $accepted[$key] = $value;
                }
            }
        }
        if (array_diff_key($input, $visible) !== []) {
            $errors['answers'] = 'Submit answers for visible questions only.';
        }
        if ($errors !== []) {
            throw ValidationException::withMessages($errors);
        }

        return $accepted;
    }

    private static function matches(?array $when, #[SensitiveParameter] array $answers): bool
    {
        return $when === null || array_intersect($when['choices'], (array) ($answers[$when['question']] ?? [])) !== [];
    }

    private static function answer(array $question, #[SensitiveParameter] mixed $answer): string|array|null
    {
        $choices = array_column($question['choices'] ?? [], 'key');
        if ($question['type'] === 'multiple') {
            if (! is_array($answer) || ! array_is_list($answer) || count($answer) > count($choices)) {
                return null;
            }
            foreach ($answer as $value) {
                if (! is_string($value) || ! in_array($value, $choices, true)) {
                    return null;
                }
            }
            $selected = array_values(array_intersect($choices, $answer));
            if (count($selected) !== count($answer)) {
                return null;
            }
            foreach ($question['choices'] as $option) {
                if (($option['exclusive'] ?? false) && count($selected) > 1 && in_array($option['key'], $selected, true)) {
                    return null;
                }
            }

            return $selected;
        }

        if (! is_string($answer) || mb_strlen($answer) > 500) {
            return null;
        }

        return match ($question['type']) {
            'single' => in_array($answer, $choices, true) ? $answer : null,
            'number' => preg_match('/\A\d{1,5}(?:\.\d{1,2})?\z/', $answer) ? $answer : null,
            'date' => self::validDate($answer) ? $answer : null,
            'text' => trim($answer) !== '' ? trim($answer) : null,
        };
    }

    private static function validDate(string $value): bool
    {
        return preg_match('/\A(\d{4})-(\d{2})-(\d{2})\z/', $value, $parts)
            && checkdate((int) $parts[2], (int) $parts[3], (int) $parts[1]);
    }

    private static function require(bool $valid, string $message): void
    {
        if (! $valid) {
            throw ValidationException::withMessages(['intake_definition' => $message]);
        }
    }
}
