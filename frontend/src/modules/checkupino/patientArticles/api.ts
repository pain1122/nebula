import { z } from "../forms";
import { patientArticleImageUrl } from "../api/transport";
import { checkupinoApi, type createCheckupinoApi } from "../query/api";
import { assertArticleBody, renderedArticleBodySchema } from "../content/bodyPolicy";
import { indexArticleHeadings } from "../content/articleHeadings";
import { articleLanguages, isArticleLanguage, type ArticleLanguage } from "../content/audience";
import { articleAudienceViewEnabled } from "./audienceView";

const nativeId = z.string().regex(/^[0-7][0-9a-hjkmnp-tv-z]{25}$/);
const id = z.string().regex(/^(?:h[0-7][0-9a-hjkmnp-tv-z]{25}_)?[0-7][0-9a-hjkmnp-tv-z]{25}$/);
const hasNoControlCharacters = (value: string) =>
  Array.from(value).every((char) => char.charCodeAt(0) >= 32 && char.charCodeAt(0) !== 127);
export const articleSearchSchema = z.string().max(120).refine(hasNoControlCharacters);
const term = z.object({ id, label: z.string().max(200) }).strict();
const imageSize = z
  .object({
    content_path: z.string(),
    alt: z.string().max(255),
    width: z.number().int().positive().max(8192),
    height: z.number().int().positive().max(8192),
  })
  .strict();
const image = imageSize
  .extend({ variants: z.array(imageSize).max(2).optional() })
  .refine((value) =>
    (value.variants ?? []).every(
      (size, index, variants) =>
        size.width < value.width && (index === 0 || variants[index - 1].width < size.width),
    ),
  );
const card = z
  .object({
    id,
    version_id: id,
    title: z.string().max(200),
    summary: z.string().max(1000),
    content_language: z.enum(articleLanguages),
    fallback_used: z.boolean(),
    categories: z.array(term).max(30),
    tags: z.array(term).max(30),
    thumbnail: image.nullable(),
    source_thumbnail: z
      .string()
      .max(2048)
      .regex(
        /^https:\/\/profile\.sapiba\.ir\/wp-content\/uploads\/[0-9]{4}\/[0-9]{2}\/[^/?#\\\s]+\.(?:jpe?g|png|webp)$/i,
      )
      .refine((url) => !/%(?:2f|5c)/i.test(url) && hasNoControlCharacters(url))
      .optional(),
  })
  .strict();
const detail = card.extend({
  author: z.object({ display_name: z.string().max(255) }).strict(),
  body_html: renderedArticleBodySchema,
  source_links: z
    .array(
      z
        .object({ url: z.string().url().startsWith("https://"), label: z.string().max(200) })
        .strict(),
    )
    .max(20),
  related: z
    .object({ category_id: id.nullable(), items: z.array(card).max(12) })
    .strict()
    .optional(),
});
const pagination = z.object({
  current_page: z.number().int().min(1).max(10000),
  last_page: z.number().int().min(1),
  per_page: z.number().int().min(1).max(24),
  total: z.number().int().min(0),
});
export type PatientArticle = z.infer<typeof card>;
export type PatientArticleDetail = z.infer<typeof detail>;
export type PatientArticleImage = z.infer<typeof image>;
export type ArticleSource = "central" | "local" | "combined";
export type ArticleQuery = {
  source?: ArticleSource;
  language: ArticleLanguage;
  label_language?: ArticleLanguage;
  page?: number;
  per_page?: number;
  q?: string;
  category_id?: string;
  tag_id?: string;
  bookmarked?: "1";
  assigned?: "1";
};

export type ArticleAssignmentTarget =
  | { kind: "doctor"; reservationId: string }
  | { kind: "staff"; patientId: string }
  | { kind: "draft" };

type ArticleAssignmentQuery = {
  target: ArticleAssignmentTarget;
  language: ArticleLanguage;
  q: string;
  page: number;
  assigned?: "1";
  source?: "central" | "local";
};
const assignmentOption = z
  .object({
    id,
    title: z.string().max(200),
    content_language: z.enum(articleLanguages),
    assigned: z.boolean(),
  })
  .strict();
export type ArticleAssignmentOption = z.infer<typeof assignmentOption>;
export const onboardingArticleLimit = 24;

function assignmentPath(target: ArticleAssignmentTarget) {
  switch (target.kind) {
    case "doctor":
      return `/api/doctor/reservations/${nativeId.parse(target.reservationId.toLowerCase())}/article-assignments`;
    case "staff":
      return `/api/admin/clinical-accounts/${nativeId.parse(target.patientId.toLowerCase())}/article-assignments`;
    case "draft":
      return "/api/admin/clinical-accounts/article-options";
  }
}

export const articleGridPageSize = 20;

export const libraryQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(10000).default(1),
    per_page: z.coerce.number().int().min(1).max(24).default(articleGridPageSize),
    q: articleSearchSchema.default(""),
    category_id: id.optional(),
    source: z.enum(["central", "local", "combined"]).optional(),
    tag_id: id.optional(),
    bookmarked: z.literal("1").optional(),
    assigned: z.literal("1").optional(),
    recommended: z.literal("1").optional(),
  })
  .strict()
  .refine(
    (query) =>
      !query.recommended ||
      (!query.bookmarked &&
        !query.assigned &&
        !query.q &&
        !query.category_id &&
        !query.tag_id &&
        !query.source &&
        query.page === 1),
    "Personal recommendations cannot be combined with library filters.",
  );

// Stable local taxonomy identities are the UI boundary; import adapters map WordPress terms here.
export function patientArticleArchive(
  filters: Pick<ArticleQuery, "category_id" | "tag_id" | "bookmarked" | "assigned" | "source"> & {
    recommended?: "1";
  } = {},
): string {
  libraryQuerySchema.parse(filters);
  const parameters = new URLSearchParams(
    Object.entries(filters).filter((entry): entry is [string, string] => entry[1] !== undefined),
  );
  return "/my/articles" + (parameters.size ? "?" + parameters.toString() : "");
}

export function patientImageUrl(
  path: string,
  articleId: string,
  versionId: string,
  language: string,
): string {
  id.parse(articleId);
  id.parse(versionId);
  const match =
    /^\/api\/my\/articles\/((?:h[0-7][0-9a-hjkmnp-tv-z]{25}_)?[0-7][0-9a-hjkmnp-tv-z]{25})\/media\/((?:h[0-7][0-9a-hjkmnp-tv-z]{25}_)?[0-7][0-9a-hjkmnp-tv-z]{25})\?/.exec(
      path,
    );
  const url = new URL(path, "https://patient.invalid");
  const owner = (value: string) => value.split("_").length === 2 ? value.split("_")[0] : "";
  if (
    !match ||
    match[1] !== articleId ||
    owner(match[2]) !== owner(articleId) || owner(versionId) !== owner(articleId) ||
    url.searchParams.get("version_id") !== versionId ||
    url.searchParams.get("language") !== language ||
    [...url.searchParams.keys()].length !== 2 ||
    !isArticleLanguage(language)
  )
    throw new Error("Patient image binding rejected.");
  return patientArticleImageUrl(path);
}

export function patientArticleCover(article: PatientArticle) {
  if (article.thumbnail) {
    const url = (path: string) =>
      patientImageUrl(path, article.id, article.version_id, article.content_language);
    const { content_path, alt, width, height, variants } = article.thumbnail;
    const src = url(content_path);
    return {
      src,
      alt,
      width,
      height,
      srcSet: variants?.length
        ? [
            ...variants.map((size) => url(size.content_path) + " " + size.width + "w"),
            src + " " + width + "w",
          ].join(", ")
        : undefined,
    };
  }
  return article.source_thumbnail ? { src: article.source_thumbnail, alt: "" } : null;
}

function checkedCard<T extends PatientArticle>(value: T): T {
  patientArticleCover(value);
  return value;
}

function requireAudience(article: PatientArticle, expected?: ArticleLanguage) {
  if (expected && (article.content_language !== expected || article.fallback_used))
    throw new Error("Patient article audience mismatch.");
}

export const parsePatientArticlePage = (wire: unknown, expected?: ArticleLanguage) => {
  const parsed = z
    .object({
      success: z.literal(true),
      data: z.array(card).max(24),
      meta: z.object({ pagination, shared_catalog: z.object({central_available: z.boolean()}).optional() }),
    })
    .parse(wire);
  parsed.data.forEach((article) => requireAudience(article, expected));
  return { items: parsed.data.map(checkedCard), pagination: parsed.meta.pagination, ...(parsed.meta.shared_catalog ? { centralAvailable: parsed.meta.shared_catalog.central_available } : {}) };
};
export const parsePatientArticle = (wire: unknown, expected?: ArticleLanguage) => {
  const article = checkedCard(
    z.object({ success: z.literal(true), data: detail }).parse(wire).data,
  );
  requireAudience(article, expected);
  article.related?.items.forEach((related) => {
    checkedCard(related);
    requireAudience(related, expected);
  });
  return article;
};
export const parsePatientArticleCard = (wire: unknown) => checkedCard(card.parse(wire));
const categoryOptions = z.object({ success: z.literal(true), data: z.array(term) });
const patientDocument = z
  .object({
    id,
    title: z.string().min(1).max(200),
    size_bytes: z
      .number()
      .int()
      .positive()
      .max(50 * 1024 * 1024),
    content_path: z
      .string()
      .regex(
        /^\/api\/my\/articles\/(?:h[0-7][0-9a-hjkmnp-tv-z]{25}_)?[0-7][0-9a-hjkmnp-tv-z]{25}\/documents\/(?:h[0-7][0-9a-hjkmnp-tv-z]{25}_)?[0-7][0-9a-hjkmnp-tv-z]{25}\?version_id=(?:h[0-7][0-9a-hjkmnp-tv-z]{25}_)?[0-7][0-9a-hjkmnp-tv-z]{25}&release_id=(?:h[0-7][0-9a-hjkmnp-tv-z]{25}_)?[0-7][0-9a-hjkmnp-tv-z]{25}&language=(?:en|fa|ar)$/,
      ),
  })
  .strict();
export type PatientArticleDocument = z.infer<typeof patientDocument>;
export const parsePatientArticleDocuments = (wire: unknown) =>
  z.object({ success: z.literal(true), data: z.array(patientDocument).max(30) }).parse(wire).data;

export const createPatientArticleApi = (api: ReturnType<typeof createCheckupinoApi>) =>
  api
    .enhanceEndpoints({ addTagTypes: ["PatientArticleBookmarks", "PatientArticleLibrary"] })
    .injectEndpoints({
      endpoints: (builder) => ({
        patientArticles: builder.query<ReturnType<typeof parsePatientArticlePage>, ArticleQuery>({
          keepUnusedDataFor: 0,
          providesTags: ["PatientArticleLibrary"],
          query: (query) => ({
            method: "GET",
            path: "/api/my/articles",
            query: {
              ...Object.fromEntries(
                Object.entries(query).filter(([, value]) => value !== undefined && value !== ""),
              ),
              source_thumbnails: "1",
            },
          }),
          transformResponse: (wire, _meta, query) =>
            parsePatientArticlePage(
              wire,
              articleAudienceViewEnabled() ? query.language : undefined,
            ),
        }),
        patientArticle: builder.query<
          PatientArticleDetail,
          { id: string; language: ArticleLanguage; label_language?: ArticleLanguage; categoryId?: string }
        >({
          keepUnusedDataFor: 0,
          query: ({ id: articleId, language, label_language, categoryId }) => ({
            method: "GET",
            path: `/api/my/articles/${id.parse(articleId)}`,
            query: {
              language,
              ...(label_language ? { label_language } : {}),
              source_thumbnails: "1",
              include_related: "1",
              ...(categoryId ? { category_id: id.parse(categoryId) } : {}),
            },
          }),
          transformResponse: (wire, _meta, query) =>
            parsePatientArticle(wire, articleAudienceViewEnabled() ? query.language : undefined),
        }),
        patientArticleDocuments: builder.query<
          PatientArticleDocument[],
          { id: string; versionId: string; language: ArticleLanguage }
        >({
          keepUnusedDataFor: 0,
          query: ({ id: articleId, versionId, language }) => ({
            method: "GET",
            path: `/api/my/articles/${id.parse(articleId)}/documents`,
            query: { version_id: id.parse(versionId), language },
          }),
          transformResponse: (wire, _meta, query) => {
            const documents = parsePatientArticleDocuments(wire);
            for (const document of documents) {
              const url = new URL(document.content_path, "https://patient.invalid");
              if (
                url.pathname !== `/api/my/articles/${query.id}/documents/${document.id}` ||
                url.searchParams.get("version_id") !== query.versionId ||
                url.searchParams.get("language") !== query.language
              )
                throw new Error("Patient document binding rejected.");
            }
            return documents;
          },
        }),
        patientArticleCategories: builder.query<z.infer<typeof term>[], ArticleLanguage | { language: ArticleLanguage; label_language?: ArticleLanguage; source?: ArticleSource }>({
          providesTags: ["PatientArticleLibrary"],
          query: (input) => ({
            method: "GET",
            path: "/api/my/article-taxonomies",
            query: { kind: "category", options: "1", ...(typeof input === "string" ? { language: input } : input) },
          }),
          transformResponse: (wire: unknown) => categoryOptions.parse(wire).data,
        }),
        articleBookmarks: builder.query<
          { owner_id: number; article_ids: string[]; limit: number; central_available?: boolean },
          ArticleLanguage | void
        >({
          keepUnusedDataFor: 0,
          providesTags: ["PatientArticleBookmarks"],
          query: (language) => ({
            method: "GET",
            path: "/api/my/article-bookmarks",
            ...(language ? { query: { language } } : {}),
          }),
          transformResponse: (wire: unknown) =>
            z
              .object({
                success: z.literal(true),
                data: z
                  .object({
                    owner_id: z.number().int().positive(),
                    article_ids: z.array(id).max(1000),
                    limit: z.literal(1000),
                    central_available: z.boolean().optional(),
                  })
                  .strict(),
              })
              .parse(wire).data,
        }),
        saveArticleBookmark: builder.mutation<
          { article_id: string; saved: boolean },
          { articleId: string; saved: boolean; language?: ArticleLanguage }
        >({
          query: ({ articleId, saved, language }) => ({
            method: "PUT",
            path: `/api/my/article-bookmarks/${id.parse(articleId)}`,
            body: { saved, ...(language ? { language } : {}) },
          }),
          invalidatesTags: ["PatientArticleBookmarks", "PatientArticleLibrary"],
          transformResponse: (wire: unknown) =>
            z
              .object({
                success: z.literal(true),
                data: z.object({ article_id: id, saved: z.boolean() }).strict(),
              })
              .parse(wire).data,
        }),
        articleAssignmentOptions: builder.query<
          { items: ArticleAssignmentOption[]; pagination: z.infer<typeof pagination> },
          ArticleAssignmentQuery
        >({
          keepUnusedDataFor: 0,
          query: ({ target, q, ...query }) => ({
            method: "GET",
            path: assignmentPath(target),
            query: { ...query, ...(q ? { q } : {}) },
          }),
          transformResponse: (wire: unknown, _meta, query) => {
            const result = z
              .object({
                success: z.literal(true),
                data: z.array(assignmentOption).max(24),
                meta: z.object({ pagination, shared_catalog: z.object({central_available: z.boolean()}).optional() }),
              })
              .parse(wire);
            if (
              articleAudienceViewEnabled() &&
              result.data.some((item) => item.content_language !== query.language)
            )
              throw new Error("Article assignment audience mismatch.");
            return { items: result.data, pagination: result.meta.pagination };
          },
        }),
        setArticleAssignment: builder.mutation<
          { article_id: string; assigned: boolean },
          {
            target: Exclude<ArticleAssignmentTarget, { kind: "draft" }>;
            articleId: string;
            assigned: boolean;
          }
        >({
          query: ({ target, articleId, assigned }) => ({
            method: "PUT",
            path: assignmentPath(target) + "/" + id.parse(articleId),
            body: { assigned },
          }),
          transformResponse: (wire: unknown, _meta, input) =>
            z
              .object({
                success: z.literal(true),
                data: z
                  .object({
                    article_id: z.literal(input.articleId),
                    assigned: z.literal(input.assigned),
                  })
                  .strict(),
              })
              .parse(wire).data,
        }),
      }),
    });
export const {
  usePatientArticlesQuery,
  usePatientArticleQuery,
  usePatientArticleCategoriesQuery,
  usePatientArticleDocumentsQuery,
  useArticleBookmarksQuery,
  useSaveArticleBookmarkMutation,
  useArticleAssignmentOptionsQuery,
  useSetArticleAssignmentMutation,
} = createPatientArticleApi(checkupinoApi);

// Patient-only inert rendering. Staff image URLs and arbitrary remote images never reach the DOM.
function sanitizedPatientArticle(html: string, article: PatientArticle): HTMLTemplateElement {
  assertArticleBody(html, true);
  const source = document.createElement("template"),
    output = document.createElement("template");
  source.innerHTML = html;
  const allowed = new Set([
    "p",
    "br",
    "strong",
    "em",
    "b",
    "i",
    "u",
    "ul",
    "ol",
    "li",
    "blockquote",
    "h2",
    "h3",
    "h4",
    "a",
    "figure",
    "figcaption",
    "img",
  ]);
  const blocked = new Set([
    "script",
    "style",
    "iframe",
    "object",
    "embed",
    "svg",
    "math",
    "template",
    "form",
    "input",
    "textarea",
    "select",
    "button",
    "video",
    "audio",
    "canvas",
    "link",
    "meta",
    "base",
    "noscript",
  ]);
  const copy = (node: Node, parent: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      parent.appendChild(document.createTextNode(node.textContent ?? ""));
      return;
    }
    if (!(node instanceof Element) || blocked.has(node.localName)) return;
    const tag = node.localName;
    if (!allowed.has(tag)) {
      node.childNodes.forEach((child) => copy(child, parent));
      return;
    }
    const clean = document.createElement(tag);
    if (tag === "img") {
      try {
        clean.setAttribute(
          "src",
          patientImageUrl(
            node.getAttribute("src") ?? "",
            article.id,
            article.version_id,
            article.content_language,
          ),
        );
      } catch {
        return;
      }
      clean.setAttribute(
        "alt",
        Array.from(node.getAttribute("alt") ?? "")
          .filter((char) => char.charCodeAt(0) >= 32 && char.charCodeAt(0) !== 127)
          .slice(0, 255)
          .join(""),
      );
      clean.setAttribute("class", "img-fluid");
      clean.setAttribute("loading", "lazy");
    }
    if (tag === "figure")
      clean.setAttribute(
        "class",
        node.classList.contains("image-style-side") ? "image image-style-side" : "image",
      );
    if (tag === "a") {
      try {
        const href = node.getAttribute("href") ?? "";
        if (["http:", "https:", "mailto:", "tel:"].includes(new URL(href).protocol)) {
          clean.setAttribute("href", href);
          clean.setAttribute("rel", "noopener noreferrer");
        }
      } catch {
        /* Invalid links remain text. */
      }
    }
    node.childNodes.forEach((child) => copy(child, clean));
    parent.appendChild(clean);
  };
  source.content.childNodes.forEach((node) => copy(node, output.content));
  return output;
}

export function patientArticleHtml(html: string, article: PatientArticle): string {
  const result = sanitizedPatientArticle(html, article).innerHTML;
  assertArticleBody(result, true);
  return result;
}

export function patientArticleContents(article: PatientArticleDetail) {
  const output = sanitizedPatientArticle(article.body_html, article);
  assertArticleBody(output.innerHTML, true);
  return indexArticleHeadings(output);
}
