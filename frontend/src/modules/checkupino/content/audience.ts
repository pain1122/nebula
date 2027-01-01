/** Article audience is independent of the global panel locale. */
export const articleLanguages = ["en", "fa", "ar"] as const;
export const legacyArticleLanguages = ["en", "fa"] as const;
export type ArticleLanguage = (typeof articleLanguages)[number];
export const isArticleLanguage = (value: unknown): value is ArticleLanguage =>
  typeof value === "string" && articleLanguages.includes(value as ArticleLanguage);
export const articleDirection = (locale: ArticleLanguage) => (locale === "en" ? "ltr" : "rtl");
