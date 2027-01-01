import { z } from "../forms";
import type { ArticleLanguage } from "../content/audience";
import { articleAudienceViewEnabled } from "../patientArticles/audienceView";
import { checkupinoApi } from "../query/api";
import { clinicalRequest } from "../profiles/onboarding";
import { recommendationAnswerFields } from "../profiles/health";
import { parsePatientArticleCard } from "../patientArticles/api";

export type ConditionNode =
  | { all: ConditionNode[] }
  | { any: ConditionNode[] }
  | {
      field: string;
      operator: string;
      value?: string | number | (string | number)[];
      unit?: string;
      max_age_days: number | null;
      confirm_answers?: true;
      max_measurement_gap_days?: number;
      fallback?: ConditionNode;
    };
const hash = z.string().regex(/^[a-f0-9]{64}$/);
const id = z.string().regex(/^[0-7][0-9a-hjkmnp-tv-z]{25}$/);
const contentId = z.string().regex(/^(?:h[0-7][0-9a-hjkmnp-tv-z]{25}_)?[0-7][0-9a-hjkmnp-tv-z]{25}$/);
export const MAX_ASSESSMENT_SCORE = 120 * 40 * 1_000_000;
const localized = z.object({ en: z.string().max(2000), fa: z.string().max(2000) }).strict();
const leaf = z
  .object({
    field: z.string().max(32),
    operator: z.string().max(32),
    value: z
      .union([
        z.string().max(100),
        z.number().int(),
        z.array(z.union([z.string().max(100), z.number().int()])).length(2),
      ])
      .optional(),
    unit: z.string().max(10).optional(),
    max_age_days: z.number().int().min(0).max(3650).nullable(),
    confirm_answers: z.literal(true).optional(),
    max_measurement_gap_days: z.number().int().min(0).max(3650).optional(),
    fallback: z.unknown().optional(),
  })
  .strict();
export function parseCondition(value: unknown, depth = 1, count = { value: 0 }): ConditionNode {
  if (
    depth > 4 ||
    ++count.value > 64 ||
    typeof value !== "object" ||
    value === null ||
    Array.isArray(value)
  )
    throw new Error("Invalid condition.");
  if ("all" in value || "any" in value) {
    const all = "all" in value;
    const groupKey = all ? "all" : "any";
    const children = z
      .object({ [groupKey]: z.array(z.unknown()).min(1).max(8) })
      .strict()
      .parse(value)[groupKey];
    const nodes = children.map((child) => parseCondition(child, depth + 1, count));
    return all ? { all: nodes } : { any: nodes };
  }
  const { fallback, ...parsed } = leaf.parse(value);
  if (parsed.field === "assessment_score") {
    if (
      parsed.operator !== "gte" ||
      parsed.max_age_days !== null ||
      typeof parsed.value !== "number" ||
      Math.abs(parsed.value) > MAX_ASSESSMENT_SCORE ||
      parsed.unit !== undefined ||
      parsed.confirm_answers !== undefined ||
      parsed.max_measurement_gap_days !== undefined
    )
      throw new Error("Invalid assessment score condition.");
    return fallback === undefined
      ? parsed
      : { ...parsed, fallback: parseCondition(fallback, depth + 1, count) };
  }
  const numeric = ["age_years", "weight_kg", "height_cm", "bmi"].includes(parsed.field);
  const coded = ["conditions", "allergies"].includes(parsed.field);
  if (
    fallback !== undefined ||
    ![
      "age_years",
      "gender",
      "pregnancy",
      "weight_kg",
      "height_cm",
      "bmi",
      "conditions",
      "allergies",
      "smoking",
      "alcohol",
      "low_activity",
      "stress",
      "family_history",
    ].includes(parsed.field) ||
    !(
      numeric
        ? ["eq", "lt", "lte", "gt", "gte", "between"]
        : coded
          ? ["contains", "reported_none"]
          : ["eq"]
    ).includes(parsed.operator) ||
    (parsed.confirm_answers &&
      (parsed.max_age_days !== null ||
        !recommendationAnswerFields.some((field) => field === parsed.field))) ||
    (parsed.max_age_days === null &&
      !parsed.confirm_answers &&
      !["age_years", "gender"].includes(parsed.field))
  )
    throw new Error("Invalid condition.");
  if (numeric) {
    const values = parsed.operator === "between" ? parsed.value : [parsed.value];
    if (!Array.isArray(values) || values.length !== (parsed.operator === "between" ? 2 : 1))
      throw new Error("Invalid condition.");
    const quantities = values.map((item) => {
      if (parsed.field === "age_years") {
        if (typeof item !== "number" || !Number.isInteger(item) || item < 0 || item > 150)
          throw new Error("Invalid condition.");
        return item;
      }
      if (typeof item !== "string" || !/^\d{1,4}(?:\.\d{1,2})?$/.test(item))
        throw new Error("Invalid condition.");
      const scaled = Math.round(Number(item) * 100);
      if (scaled < 1 || scaled > (parsed.field === "height_cm" ? 30000 : 100000))
        throw new Error("Invalid condition.");
      return scaled;
    });
    if (quantities.length === 2 && quantities[0] > quantities[1])
      throw new Error("Invalid condition.");
    if (
      parsed.field !== "age_years" &&
      parsed.unit !==
        ({ weight_kg: "kg", height_cm: "cm", bmi: "kg/m2" } as Record<string, string>)[parsed.field]
    )
      throw new Error("Invalid condition.");
    if (parsed.field === "bmi" && parsed.max_measurement_gap_days === undefined)
      throw new Error("Invalid condition.");
  } else if (coded) {
    if (
      parsed.operator === "reported_none"
        ? parsed.value !== undefined
        : typeof parsed.value !== "string" ||
          !new RegExp(
            `^${parsed.field === "conditions" ? "condition" : "allergy"}\\.[a-z_]+$`,
          ).test(parsed.value)
    )
      throw new Error("Invalid condition.");
  } else if (
    typeof parsed.value !== "string" ||
    !(parsed.field === "gender" ? ["male", "female"] : ["yes", "no"]).includes(parsed.value)
  )
    throw new Error("Invalid condition.");
  return parsed;
}
const definition = z
  .object({
    schema_version: z.literal(1),
    health_catalog_version: z.literal("health-2026-10-22.1"),
    include: z.unknown(),
    exclude: z.unknown().nullable(),
  })
  .strict()
  .transform((value) => {
    const count = { value: 0 };
    return {
      ...value,
      include: parseCondition(value.include, 1, count),
      exclude: value.exclude === null ? null : parseCondition(value.exclude, 1, count),
    };
  });
const summary = z.object({
  id,
  slug: z.string().max(160),
  enabled: z.boolean(),
  revision: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
});
export const recommendationRuleOptions = z.object({
  items: z.array(
    summary.pick({ id: true, slug: true, enabled: true }).extend({ labels: localized }),
  ),
});
export const ruleBoard = z.object({
  items: z.array(summary).max(12),
  pagination: z.object({
    current_page: z.number().int(),
    last_page: z.number().int(),
    total: z.number().int(),
  }),
  catalog: z.object({
    version: z.literal("health-2026-10-22.1"),
    terms: z
      .array(
        z.object({
          id: z.string(),
          kind: z.enum(["condition", "allergy"]),
          active: z.boolean(),
          labels: localized,
        }),
      )
      .max(100),
  }),
});
const translation = z
  .object({ title: z.string().max(200), explanation: z.string().max(1000) })
  .strict();
export const ruleDetail = summary.extend({
  content: z.object({
    definition,
    translations: z.object({ en: translation, fa: translation }),
    population: localized,
    limitations: localized,
    sources: z
      .array(z.object({ label: z.string().max(200), url: z.string().url().startsWith("https://") }))
      .max(20),
    targets: z
      .array(
        z.object({
          kind: z.literal("article"),
          id: contentId,
          version_id: contentId,
          source: z.enum(["local","central"]).optional(),
          version: z.number().int().positive(),
          content_hash: hash,
        }),
      )
      .min(1)
      .max(20),
    priority: z.number().int().min(0).max(1000),
  }),
});
export const mutationReceipt = z.object({ id, applied: z.literal(true) });
export type RuleBoard = z.infer<typeof ruleBoard>;
export type RuleDetail = z.infer<typeof ruleDetail>;
export type RuleContent = Omit<RuleDetail["content"], "targets"> & { targets: string[] };

export async function ruleRequest<T>(
  method: "GET" | "POST" | "PUT",
  path: string,
  schema: z.ZodType<T>,
  signal: AbortSignal,
  body?: unknown,
): Promise<T> {
  const target = /^\/api\/admin\/recommendation-rules(?:\/([0-7][0-9a-hjkmnp-tv-z]{25}))?$/.exec(
    path.split("?")[0],
  );
  if (!target || (method === "POST" && target[1]) || (method === "PUT" && !target[1]))
    throw new Error("Recommendation scope rejected.");
  return clinicalRequest(method, path, schema, signal, body);
}
export const personalSuggestions = z
  .object({
    state: z.enum(["unavailable", "insufficient_information", "no_matches", "matched"]),
    answer_confirmation_required: z.literal(true).optional(),
    categories: z.array(z.object({ id: contentId, label: z.string().min(1) })).optional(),
    items: z
      .array(
        z
          .object({
            article: z.unknown().transform(parsePatientArticleCard),
            explanation: z.string().max(1000),
            explanation_language: z.enum(["en", "fa"]),
            rule_id: id,
          })
          .strict(),
      )
      .max(6),
  })
  .strict();
const endpoints = checkupinoApi
  .enhanceEndpoints({ addTagTypes: ["PersonalSuggestions"] })
  .injectEndpoints({
    endpoints: (builder) => ({
      personalSuggestions: builder.query<
        z.infer<typeof personalSuggestions>,
        {
          language: ArticleLanguage;
          label_language?: ArticleLanguage;
          articleId?: string;
          categoryId?: string;
          includeCategories?: true;
        }
      >({
        keepUnusedDataFor: 0,
        providesTags: ["PersonalSuggestions"],
        query: ({ language, label_language, articleId, categoryId, includeCategories }) => ({
          method: "GET",
          path: "/api/my/recommendations",
          query: {
            language,
            ...(label_language ? { label_language } : {}),
            source_thumbnails: "1",
            ...(includeCategories ? { include_categories: "1" } : {}),
            ...(articleId ? { article_id: contentId.parse(articleId) } : {}),
            ...(categoryId ? { category_id: contentId.parse(categoryId) } : {}),
          },
        }),
        transformResponse: (wire: unknown, _meta, query) => {
          const result = personalSuggestions.parse(
            z.object({ success: z.literal(true), data: z.unknown() }).parse(wire).data,
          );
          if (
            articleAudienceViewEnabled() &&
            result.items.some(
              ({ article }) => article.content_language !== query.language || article.fallback_used,
            )
          )
            throw new Error("Recommendation audience mismatch.");
          return result;
        },
      }),
    }),
  });
export const { usePersonalSuggestionsQuery } = endpoints;
export const invalidatePersonalSuggestions = () =>
  endpoints.util.invalidateTags(["PersonalSuggestions"]);
