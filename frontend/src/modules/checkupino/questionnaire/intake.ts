import type { ArticleLanguage } from "../content/audience";
import { z } from "../forms";
import { useClinicalRead } from "../profiles/useClinicalWrite";
import { personalSuggestions } from "../recommendations/api";

const publicId = z.string().regex(/^[0-7][0-9a-hjkmnp-tv-z]{25}$/i);
const label = z.object({ en: z.string().min(1), fa: z.string().min(1) });
const key = z.string().regex(/^[a-z][a-z0-9_]{0,47}$/);
const guidanceNote = z.object({ question_key: key, choice_key: key, message: label });
const guidance = z.array(guidanceNote);
const condition = z.object({ question: key, choices: z.array(key).min(1) });
const option = z.object({ key, label, exclusive: z.boolean().optional() });
export const MAX_ASSESSMENT_CHOICE_POINTS = 1_000_000;
const question = z.object({
  key,
  label,
  type: z.enum(["single", "multiple", "text", "date", "number"]),
  required: z.boolean(),
  choices: z.array(option).optional(),
  when: condition.optional(),
});
const section = z.object({
  key,
  label,
  questions: z.array(question).min(1),
  when: condition.optional(),
});
export const intakeDefinition = z.object({
  version: z.literal(1),
  sections: z.array(section).min(1),
  recommendation_profile: z.literal("erfan-v1").optional(),
  recommendation_scoring: z
    .record(
      key,
      z.object({
        rule_id: publicId,
        answer_rules: z.record(key, publicId).optional(),
        scores: z.record(
          key,
          z.number().int().min(-MAX_ASSESSMENT_CHOICE_POINTS).max(MAX_ASSESSMENT_CHOICE_POINTS),
        ),
      }),
    )
    .optional(),
});
export const intakeTemplate = z.object({
  title: z.string(),
  slug: z.string(),
  intake_definition: intakeDefinition,
});
export const intakeList = z.object({
  items: z.array(z.object({ public_id: publicId, title: z.string() })).max(100),
});
const intakePanelAccess = z.discriminatedUnion("state", [
  z.object({ state: z.literal("complete") }),
  z.object({ state: z.literal("not_configured") }),
  z.object({ state: z.literal("required"), intake_id: publicId }),
  z.object({ state: z.literal("unavailable") }),
]);
export function useIntakePanelAccess(enabled = true) {
  return useClinicalRead("/api/my/health-intakes/panel-access", intakePanelAccess, enabled);
}
export const intakeReceipt = z.object({
  public_id: publicId,
  version: z.number().int().positive(),
  submitted_at: z.iso.datetime({ offset: true }),
});
export const intakeFormTemplate = z.object({
  public_id: publicId,
  title: z.string(),
  version: z.number().int().positive(),
  definition: intakeDefinition,
});
export const onboardingIntake = z.object({ assessment: intakeFormTemplate.nullable() });
export const intakeForm = intakeFormTemplate.extend({
  prefill: z.record(z.string(), z.string()),
  latest: intakeReceipt.nullable(),
});
const healthPromotion = z.object({
  source: z.enum(["patient", "onboarding_operator"]).nullable(),
  readiness: label.nullable(),
  age_years: z.number().int().nonnegative().nullable(),
  height_cm: z.number().positive().nullable(),
  weight_kg: z.number().positive().nullable(),
  bmi: z.number().nonnegative().nullable(),
  reported_factors: z.array(z.object({ key, question: label, answers: z.array(label).min(1) })),
  education_response: label.nullable(),
  guidance: guidance.default([]),
});
export const intakeResult = z.object({
  needs: z.array(label),
  health_promotion: healthPromotion.nullish(),
  suggestions: personalSuggestions,
});
const latestAssessmentAdvice = z.object({
  assessment: z.object({ guidance, suggestions: personalSuggestions.optional() }).nullable(),
});

export function useLatestAssessmentAdvice(enabled: boolean, articleLanguage?: ArticleLanguage, labelLanguage?: ArticleLanguage) {
  const query = articleLanguage
    ? `?include_articles=1&include_categories=1&language=${articleLanguage}&source_thumbnails=1` + (labelLanguage ? "&label_language=" + labelLanguage : "")
    : "";
  return useClinicalRead(
    "/api/my/health-intakes/latest/advice" + query,
    latestAssessmentAdvice,
    enabled,
  );
}

export type HealthAdviceNote = z.infer<typeof guidanceNote>;
export type IntakeHealthPromotion = z.infer<typeof healthPromotion>;
export type IntakeDefinition = z.infer<typeof intakeDefinition>;
export type IntakeQuestion = z.infer<typeof question>;
export type IntakeSection = z.infer<typeof section>;
export type IntakeCondition = z.infer<typeof condition>;
export type IntakeAnswer = string | string[];
export type IntakeAnswers = Record<string, IntakeAnswer>;

export function missingIntakeAnswer(question: IntakeQuestion, answer: IntakeAnswer | undefined) {
  return question.required && (!answer?.length || (typeof answer === "string" && !answer.trim()));
}

export function visibleIntake(definition: IntakeDefinition, draft: IntakeAnswers) {
  const answers: IntakeAnswers = {};
  const sections: IntakeSection[] = [];
  const visible = (when?: IntakeCondition) => {
    if (!when) return true;
    const answer = answers[when.question];
    return when.choices.some((value) =>
      Array.isArray(answer) ? answer.includes(value) : answer === value,
    );
  };
  for (const section of definition.sections) {
    if (!visible(section.when)) continue;
    const questions = [];
    for (const question of section.questions) {
      if (!visible(question.when)) continue;
      questions.push(question);
      const answer = draft[question.key];
      if (answer !== undefined && answer.length > 0) answers[question.key] = answer;
    }
    if (questions.length) sections.push({ ...section, questions });
  }
  return { sections, answers };
}

export function toggleIntakeChoice(
  question: IntakeQuestion,
  selected: string[],
  option: string,
  checked: boolean,
) {
  if (!checked) return selected.filter((item) => item !== option);
  if (question.choices?.find((item) => item.key === option)?.exclusive) return [option];
  return [
    ...selected.filter(
      (item) => !question.choices?.find((choice) => choice.key === item)?.exclusive,
    ),
    option,
  ];
}
