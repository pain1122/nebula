import { z } from "../forms";
import type { IntakeDefinition } from "../questionnaire/intake";
import type { QuestionnaireDefinition } from "../questionnaire/definition";

export type QuestionnairePreviewPayload =
  | { readonly type: "scored"; readonly definition: QuestionnaireDefinition }
  | { readonly type: "intake"; readonly title: string; readonly definition: IntakeDefinition };

// Unlike publication validation, drafts may contain incomplete titles, labels and conditions.
const label = z.object({ en: z.string().max(1200), fa: z.string().max(1200) });
const key = z.string().regex(/^[a-z][a-z0-9_]{0,47}$/);
const condition = z.object({ question: key, choices: z.array(key).max(250) });
const question = z.object({
  key,
  label,
  type: z.enum(["single", "multiple", "text", "date", "number"]),
  required: z.boolean(),
  when: condition.optional(),
  choices: z
    .array(z.object({ key, label, exclusive: z.boolean().optional() }))
    .max(250)
    .optional(),
});
const integer = z.number().int();
const previewPayload = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("scored"),
    definition: z.object({
      id: integer.nonnegative(),
      version: integer.positive(),
      slug: z.string().max(255),
      title: z.string().max(255),
      content_html: z.string().max(100_000).nullable(),
      questions: z
        .array(
          z.object({
            id: integer.positive(),
            text: z.string().max(2000),
            sort_order: integer,
            choices: z
              .array(
                z.object({
                  id: integer.positive(),
                  text: z.string().max(2000),
                  sort_order: integer,
                }),
              )
              .max(50),
          }),
        )
        .max(100),
    }),
  }),
  z.object({
    type: z.literal("intake"),
    title: z.string().max(255),
    definition: z.object({
      version: z.literal(1),
      sections: z
        .array(
          z.object({
            key,
            label,
            when: condition.optional(),
            questions: z.array(question).max(250),
          }),
        )
        .max(250),
    }),
  }),
]);

export const isQuestionnairePreviewPayload = (
  value: unknown,
): value is QuestionnairePreviewPayload => previewPayload.safeParse(value).success;
