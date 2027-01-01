import { z } from "../forms";
import { articleLanguages, type ArticleLanguage } from "../content/audience";
import { articleAudienceViewEnabled } from "../patientArticles/audienceView";
import {
  articleGridPageSize,
  articleSearchSchema,
  parsePatientArticle,
  parsePatientArticlePage,
} from "../patientArticles/api";
import { checkupinoApi } from "../query/api";
import { educationPublicId, type EducationSection } from "./sections";

const id = z.string().regex(educationPublicId);
const category = z
  .object({
    id,
    label: z.string().min(1).max(200),
    language: z.enum(articleLanguages),
    slug: z.string().min(1).max(160),
  })
  .strict();
const navigation = z.object({
  meta: z.object({
    education: z.object({ trail: z.array(category).max(64), children: z.array(category) }),
  }),
});

function parseSection(wire: unknown, expected?: ArticleLanguage) {
  return { ...parsePatientArticlePage(wire, expected), ...navigation.parse(wire).meta.education };
}

const educationApi = checkupinoApi.injectEndpoints({
  endpoints: (builder) => ({
    educationSection: builder.query<
      ReturnType<typeof parseSection>,
      {
        section: EducationSection;
        categoryId?: string;
        language: ArticleLanguage;
        label_language?: ArticleLanguage;
        page: number;
        q?: string;
      }
    >({
      keepUnusedDataFor: 0,
      query: ({ section, categoryId, language, label_language, page, q }) => ({
        method: "GET",
        path: `/api/my/education/sections/${section}`,
        query: {
          language,
          ...(label_language ? { label_language } : {}),
          page,
          per_page: articleGridPageSize,
          cover_sizes: "1",
          ...(categoryId ? { category_id: id.parse(categoryId) } : {}),
          ...(categoryId && q ? { q: articleSearchSchema.parse(q) } : {}),
        },
      }),
      transformResponse: (wire, _meta, query) =>
        parseSection(wire, articleAudienceViewEnabled() ? query.language : undefined),
    }),
    educationArticle: builder.query<
      ReturnType<typeof parsePatientArticle>,
      { articleId: string; language: ArticleLanguage; label_language?: ArticleLanguage; categoryId?: string }
    >({
      keepUnusedDataFor: 0,
      query: ({ articleId, language, label_language, categoryId }) => ({
        method: "GET",
        path: `/api/my/education/articles/${id.parse(articleId)}`,
        query: {
          language,
          ...(label_language ? { label_language } : {}),
          cover_sizes: "1",
          include_related: "1",
          ...(categoryId ? { category_id: id.parse(categoryId) } : {}),
        },
      }),
      transformResponse: (wire, _meta, query) =>
        parsePatientArticle(wire, articleAudienceViewEnabled() ? query.language : undefined),
    }),
  }),
});

export const { useEducationSectionQuery, useEducationArticleQuery } = educationApi;
