import { z } from "../forms";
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
    language: z.enum(["en", "fa"]),
    slug: z.string().min(1).max(160),
  })
  .strict();
const navigation = z.object({
  meta: z.object({
    education: z.object({ trail: z.array(category).max(64), children: z.array(category) }),
  }),
});

function parseSection(wire: unknown) {
  return { ...parsePatientArticlePage(wire), ...navigation.parse(wire).meta.education };
}

const educationApi = checkupinoApi.injectEndpoints({
  endpoints: (builder) => ({
    educationSection: builder.query<
      ReturnType<typeof parseSection>,
      {
        section: EducationSection;
        categoryId?: string;
        language: "en" | "fa";
        page: number;
        q?: string;
      }
    >({
      keepUnusedDataFor: 0,
      query: ({ section, categoryId, language, page, q }) => ({
        method: "GET",
        path: `/api/my/education/sections/${section}`,
        query: {
          language,
          page,
          per_page: articleGridPageSize,
          cover_sizes: "1",
          ...(categoryId ? { category_id: id.parse(categoryId) } : {}),
          ...(categoryId && q ? { q: articleSearchSchema.parse(q) } : {}),
        },
      }),
      transformResponse: parseSection,
    }),
    educationArticle: builder.query<
      ReturnType<typeof parsePatientArticle>,
      { articleId: string; language: "en" | "fa"; categoryId?: string }
    >({
      keepUnusedDataFor: 0,
      query: ({ articleId, language, categoryId }) => ({
        method: "GET",
        path: `/api/my/education/articles/${id.parse(articleId)}`,
        query: {
          language,
          cover_sizes: "1",
          include_related: "1",
          ...(categoryId ? { category_id: id.parse(categoryId) } : {}),
        },
      }),
      transformResponse: parsePatientArticle,
    }),
  }),
});

export const { useEducationSectionQuery, useEducationArticleQuery } = educationApi;
