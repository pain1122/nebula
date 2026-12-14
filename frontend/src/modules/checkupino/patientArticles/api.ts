import { z } from "../forms";
import { patientArticleImageUrl } from "../api/transport";
import { checkupinoApi, type createCheckupinoApi } from "../query/api";
import { assertArticleBody, renderedArticleBodySchema } from "../content/bodyPolicy";
import { indexArticleHeadings } from "../content/articleHeadings";

const id = z.string().regex(/^[0-7][0-9a-hjkmnp-tv-z]{25}$/);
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
    content_language: z.enum(["en", "fa"]),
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
export type ArticleQuery = {
  language: "en" | "fa";
  page?: number;
  per_page?: number;
  q?: string;
  category_id?: string;
  tag_id?: string;
  bookmarked?: "1";
  assigned?: "1";
};

type DoctorAssignmentQuery = {
  reservationId: string;
  language: "en" | "fa";
  q: string;
  page: number;
  assigned?: "1";
};
const assignmentOption = z
  .object({
    id,
    title: z.string().max(200),
    content_language: z.enum(["en", "fa"]),
    assigned: z.boolean(),
  })
  .strict();
const assignmentPath = (reservationId: string) =>
  "/api/doctor/reservations/" + id.parse(reservationId.toLowerCase()) + "/article-assignments";

export const articleGridPageSize = 20;

export const libraryQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(10000).default(1),
    per_page: z.coerce.number().int().min(1).max(24).default(articleGridPageSize),
    q: articleSearchSchema.default(""),
    category_id: id.optional(),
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
        query.page === 1),
    "Personal recommendations cannot be combined with library filters.",
  );

// Stable local taxonomy identities are the UI boundary; import adapters map WordPress terms here.
export function patientArticleArchive(
  filters: Pick<ArticleQuery, "category_id" | "tag_id" | "bookmarked" | "assigned"> & {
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
    /^\/api\/my\/articles\/([0-7][0-9a-hjkmnp-tv-z]{25})\/media\/([0-7][0-9a-hjkmnp-tv-z]{25})\?/.exec(
      path,
    );
  const url = new URL(path, "https://patient.invalid");
  if (
    !match ||
    match[1] !== articleId ||
    url.searchParams.get("version_id") !== versionId ||
    url.searchParams.get("language") !== language ||
    [...url.searchParams.keys()].length !== 2 ||
    !["en", "fa"].includes(language)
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

export const parsePatientArticlePage = (wire: unknown) => {
  const parsed = z
    .object({
      success: z.literal(true),
      data: z.array(card).max(24),
      meta: z.object({ pagination }),
    })
    .parse(wire);
  return { items: parsed.data.map(checkedCard), pagination: parsed.meta.pagination };
};
export const parsePatientArticle = (wire: unknown) => {
  const article = checkedCard(
    z.object({ success: z.literal(true), data: detail }).parse(wire).data,
  );
  article.related?.items.forEach(checkedCard);
  return article;
};
export const parsePatientArticleCard = (wire: unknown) => checkedCard(card.parse(wire));
const categoryOptions = z.object({ success: z.literal(true), data: z.array(term) });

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
          transformResponse: parsePatientArticlePage,
        }),
        patientArticle: builder.query<
          PatientArticleDetail,
          { id: string; language: "en" | "fa"; categoryId?: string }
        >({
          keepUnusedDataFor: 0,
          query: ({ id: articleId, language, categoryId }) => ({
            method: "GET",
            path: `/api/my/articles/${id.parse(articleId)}`,
            query: {
              language,
              source_thumbnails: "1",
              include_related: "1",
              ...(categoryId ? { category_id: id.parse(categoryId) } : {}),
            },
          }),
          transformResponse: parsePatientArticle,
        }),
        patientArticleCategories: builder.query<z.infer<typeof term>[], "en" | "fa">({
          providesTags: ["PatientArticleLibrary"],
          query: (language) => ({
            method: "GET",
            path: "/api/my/article-taxonomies",
            query: { kind: "category", options: "1", language },
          }),
          transformResponse: (wire: unknown) => categoryOptions.parse(wire).data,
        }),
        articleBookmarks: builder.query<
          { owner_id: number; article_ids: string[]; limit: number },
          void
        >({
          keepUnusedDataFor: 0,
          providesTags: ["PatientArticleBookmarks"],
          query: () => ({ method: "GET", path: "/api/my/article-bookmarks" }),
          transformResponse: (wire: unknown) =>
            z
              .object({
                success: z.literal(true),
                data: z
                  .object({
                    owner_id: z.number().int().positive(),
                    article_ids: z.array(id).max(1000),
                    limit: z.literal(1000),
                  })
                  .strict(),
              })
              .parse(wire).data,
        }),
        saveArticleBookmark: builder.mutation<
          { article_id: string; saved: boolean },
          { articleId: string; saved: boolean }
        >({
          query: ({ articleId, saved }) => ({
            method: "PUT",
            path: `/api/my/article-bookmarks/${id.parse(articleId)}`,
            body: { saved },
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
        doctorArticleAssignments: builder.query<
          { items: z.infer<typeof assignmentOption>[]; pagination: z.infer<typeof pagination> },
          DoctorAssignmentQuery
        >({
          keepUnusedDataFor: 0,
          query: ({ reservationId, q, ...query }) => ({
            method: "GET",
            path: assignmentPath(reservationId),
            query: { ...query, ...(q ? { q } : {}) },
          }),
          transformResponse: (wire: unknown) => {
            const result = z
              .object({
                success: z.literal(true),
                data: z.array(assignmentOption).max(24),
                meta: z.object({ pagination }),
              })
              .parse(wire);
            return { items: result.data, pagination: result.meta.pagination };
          },
        }),
        setDoctorArticleAssignment: builder.mutation<
          { article_id: string; assigned: boolean },
          { reservationId: string; articleId: string; assigned: boolean }
        >({
          query: ({ reservationId, articleId, assigned }) => ({
            method: "PUT",
            path: assignmentPath(reservationId) + "/" + id.parse(articleId),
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
  useArticleBookmarksQuery,
  useSaveArticleBookmarkMutation,
  useDoctorArticleAssignmentsQuery,
  useSetDoctorArticleAssignmentMutation,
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
