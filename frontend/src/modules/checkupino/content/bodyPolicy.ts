import { z } from "../forms";

// Paired with ArticleBodyPolicy.php. Read ceilings stay stable when write limits fall.
export const ARTICLE_BODY_LIMITS = {
  body_utf16_units: 500000,
  body_utf8_bytes: 2000000,
  json_bytes: 8388608,
} as const;
export const ARTICLE_RENDER_LIMITS = {
  ...ARTICLE_BODY_LIMITS,
  body_utf16_units: ARTICLE_BODY_LIMITS.body_utf16_units + 8192,
  body_utf8_bytes: ARTICLE_BODY_LIMITS.body_utf8_bytes + 32768,
} as const;
export const LEGACY_ARTICLE_WRITE_LIMITS = {
  body_utf16_units: 20000,
  body_utf8_bytes: 80000,
  json_bytes: 1048576,
} as const;
export type ArticleBodyLimits = {
  readonly body_utf16_units: number;
  readonly body_utf8_bytes: number;
  readonly json_bytes: number;
};

export function validArticleBody(value: string, limits: ArticleBodyLimits = ARTICLE_BODY_LIMITS) {
  if (value.length > limits.body_utf16_units) return false;
  // TextEncoder replaces lone surrogates; reject them before measuring UTF8 bytes.
  for (const character of value) {
    const code = character.codePointAt(0)!;
    if (
      (code < 32 && code !== 9 && code !== 10 && code !== 13) ||
      code === 127 ||
      (code >= 0xd800 && code <= 0xdfff)
    )
      return false;
  }
  return new TextEncoder().encode(value).length <= limits.body_utf8_bytes;
}

export function assertArticleBody(value: string, rendered = false) {
  if (!validArticleBody(value, rendered ? ARTICLE_RENDER_LIMITS : ARTICLE_BODY_LIMITS))
    throw new RangeError("Invalid article body.");
}

export const articleBodySchema = z
  .string()
  .max(ARTICLE_BODY_LIMITS.body_utf16_units)
  .refine((value) => validArticleBody(value));
export const renderedArticleBodySchema = z
  .string()
  .max(ARTICLE_RENDER_LIMITS.body_utf16_units)
  .refine((value) => validArticleBody(value, ARTICLE_RENDER_LIMITS));
export const articleWriteLimitsSchema = z.object({
  body_utf16_units: z.number().int().min(1).max(ARTICLE_BODY_LIMITS.body_utf16_units),
  body_utf8_bytes: z.number().int().min(1).max(ARTICLE_BODY_LIMITS.body_utf8_bytes),
  json_bytes: z.number().int().min(1).max(ARTICLE_BODY_LIMITS.json_bytes),
});
