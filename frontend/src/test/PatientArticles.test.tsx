import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ar from "../locales/ar.json";
import en from "../locales/en.json";
import fa from "../locales/fa.json";
import PatientArticles from "../pages/PatientArticles";
import ArticleDetail from "../pages/PatientArticles/ArticleDetail";
import {
  libraryQuerySchema,
  parsePatientArticle,
  patientArticleContents,
  patientArticleCover,
  parsePatientArticlePage,
  patientArticleHtml,
  patientImageUrl,
} from "../modules/checkupino/patientArticles/api";
import { ARTICLE_RENDER_LIMITS } from "../modules/checkupino/content/bodyPolicy";

it("accepts complete long published text through the patient parser and renderer", () => {
  const body = `<h2>Full article</h2><p>${"Educational text ".repeat(9000)}FULL-PATIENT-END</p>`;
  const parsed = parsePatientArticle({ success: true, data: { ...detail, body_html: body } });
  expect(parsed.body_html).toBe(body);
  expect(patientArticleHtml(parsed.body_html, parsed)).toContain("FULL-PATIENT-END</p>");
  expect(() =>
    parsePatientArticle({
      success: true,
      data: { ...detail, body_html: "a".repeat(ARTICLE_RENDER_LIMITS.body_utf16_units + 1) },
    }),
  ).toThrow(/too_big/);
});

const state = vi.hoisted(() => ({
  list: vi.fn<(...args: unknown[]) => unknown>(),
  detail: vi.fn<(...args: unknown[]) => unknown>(),
  documents: vi.fn<(...args: unknown[]) => unknown>(),
  suggestions: vi.fn<(...args: unknown[]) => unknown>(),
  roles: ["patient"],
}));
vi.mock("../modules/checkupino/recommendations/api", () => ({
  usePersonalSuggestionsQuery: state.suggestions,
}));
vi.mock("../Layouts/ShellAuthContext", () => ({
  useShellAuth: () => ({ userProfile: { id: 8, roles: state.roles } }),
}));
vi.mock("../modules/checkupino/patientArticles/api", async (original) => ({
  ...(await original<typeof import("../modules/checkupino/patientArticles/api")>()),
  usePatientArticlesQuery: state.list,
  usePatientArticleQuery: state.detail,
  usePatientArticleDocumentsQuery: state.documents,
  useArticleBookmarksQuery: () => ({
    currentData: { owner_id: 8, article_ids: [], limit: 1000 },
    isFetching: false,
    isError: false,
  }),
  useSaveArticleBookmarkMutation: () => [vi.fn<() => void>(), { isLoading: false }],
  usePatientArticleCategoriesQuery: () => ({
    currentData: Array.from({ length: 28 }, (_, index) => ({
      id: categoryId.slice(0, -2) + (index + 10),
      label: "Category " + (index + 1),
    })),
    isFetching: false,
  }),
}));
vi.mock("../modules/checkupino/content/PdfFlipbook", () => ({
  default: ({ source }: { source: { title: string } }) => (
    <div data-testid="article-book">{source.title}</div>
  ),
}));
const articleId = "01k7g3sjhb0000000000000001",
  versionId = "01k7g3sjhb0000000000000002",
  assetId = "01k7g3sjhb0000000000000003",
  categoryId = "01k7g3sjhb0000000000000004";
const imagePath = `/api/my/articles/${articleId}/media/${assetId}?version_id=${versionId}&language=en`;
const card = {
  id: articleId,
  version_id: versionId,
  title: "Published title",
  summary: "Published summary",
  content_language: "en" as const,
  fallback_used: false,
  categories: [],
  tags: [],
  thumbnail: null,
};
const detail = {
  ...card,
  author: { display_name: "Actual author" },
  body_html: "<p>Published body.</p>",
  source_links: [],
};
const suggested = { ...card, id: versionId, title: "Personal guide" };
const matched = {
  state: "matched",
  items: [{ article: suggested, explanation: "Rule explanation", explanation_language: "en" }],
};
const page = { current_page: 1, last_page: 1, per_page: 20, total: 1 };
async function view(path = "/my/articles", locale = "en") {
  const i18n = Object.assign(createInstance(), {
    reportNamespaces: { addUsedNamespaces: () => {}, getUsedNamespaces: () => [] },
  });
  await i18n.use(initReactI18next).init({
    lng: locale,
    fallbackLng: "en",
    resources: { en: { translation: en }, fa: { translation: fa }, ar: { translation: ar } },
    interpolation: { escapeValue: false },
  });
  const rendered = render(
    <I18nextProvider i18n={i18n}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/my/articles" element={<PatientArticles />} />
          <Route path="/my/articles/:articleId" element={<ArticleDetail />} />
        </Routes>
      </MemoryRouter>
    </I18nextProvider>,
  );
  return { ...rendered, i18n };
}
beforeEach(() => {
  state.roles = ["patient"];
  state.list.mockReset().mockReturnValue({
    currentData: { items: [card], pagination: page },
    isFetching: false,
    isError: false,
    refetch: vi.fn<() => void>(),
  });
  state.detail.mockReset().mockReturnValue({
    currentData: detail,
    isFetching: false,
    isError: false,
    refetch: vi.fn<() => void>(),
  });
  state.documents.mockReset().mockReturnValue({ currentData: [], isError: false });
  state.suggestions.mockReset().mockReturnValue({
    currentData: { state: "unavailable", items: [] },
    isFetching: false,
    isError: false,
  });
});

it("renders the automatically opened released booklet after the table of contents", async () => {
  vi.stubEnv("VITE_EDITORIAL_PDF_READER", "1");
  state.detail.mockReturnValue({
    currentData: { ...detail, body_html: "<h2>Reading section</h2><p>Published body.</p>" },
    isFetching: false,
    isError: false,
    refetch: vi.fn<() => void>(),
  });
  const pdfBytes = new TextEncoder().encode("%PDF-1.4");
  const pdfPath =
    "/api/my/articles/" +
    articleId +
    "/documents/" +
    assetId +
    "?version_id=" +
    versionId +
    "&release_id=" +
    categoryId +
    "&language=en";
  state.documents.mockReturnValue({
    currentData: [
      {
        id: assetId,
        title: "Released booklet",
        size_bytes: pdfBytes.length,
        content_path: pdfPath,
      },
    ],
    isError: false,
  });
  const fetchMock = vi.fn<typeof fetch>().mockImplementation(
    async () =>
      new Response(pdfBytes, {
        headers: { "Content-Type": "application/pdf", "Content-Length": String(pdfBytes.length) },
      }),
  );
  vi.stubGlobal("fetch", fetchMock);
  try {
    const { container } = await view("/my/articles/" + articleId);
    const heading = screen.getByRole("heading", { name: detail.title, level: 1 });
    expect(heading).toHaveClass("h4");
    const viewer = screen.getByRole("region", { name: "Educational booklets" });
    const contents = screen.getByRole("navigation", { name: "Table of contents" });
    expect(contents.nextElementSibling).toBe(viewer);
    const disclosure = contents.querySelector("details");
    expect(disclosure?.open).toBe(false);
    fireEvent.click(contents.querySelector("summary")!);
    expect(disclosure?.open).toBe(true);
    fireEvent.click(contents.querySelector("summary")!);
    expect(disclosure?.open).toBe(false);
    expect(await screen.findByTestId("article-book")).toHaveTextContent("Released booklet");
    expect(within(viewer).queryByRole("button")).toBeNull();
    expect(screen.getByText("Published summary")).toBeVisible();
    expect(screen.getByText("Published body.")).toBeVisible();
    expect(screen.queryByText("Actual author")).not.toBeInTheDocument();
    expect(
      container.querySelector("[aria-label='" + en["patientArticles.noImage"] + "']"),
    ).toBeInTheDocument();
    expect(state.documents).toHaveBeenCalledWith(
      { id: articleId, versionId, language: "en" },
      expect.objectContaining({ refetchOnMountOrArgChange: true }),
    );
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining(pdfPath),
      expect.objectContaining({ credentials: "include", cache: "no-store", redirect: "error" }),
    );
  } finally {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  }
});

it("does not request or render the booklet when the editorial reader gate is off", async () => {
  vi.stubEnv("VITE_EDITORIAL_PDF_READER", "0");
  try {
    await view("/my/articles/" + articleId);
    expect(screen.getByRole("heading", { name: detail.title, level: 1 })).toBeVisible();
    expect(screen.getByText("Published body.")).toBeVisible();
    expect(state.documents).not.toHaveBeenCalled();
    expect(screen.queryByRole("region", { name: "Educational booklets" })).toBeNull();
  } finally {
    vi.unstubAllEnvs();
  }
});

it("keeps the first audience when switching the panel before touching the reader selector", async () => {
  vi.stubEnv("VITE_ARTICLE_AUDIENCE_VIEW", "1");
  sessionStorage.removeItem("checkupino.articleAudience.v1");
  try {
    const rendered = await view();
    await act(async () => {
      await rendered.i18n.changeLanguage("ar");
    });
    expect(state.list).toHaveBeenLastCalledWith(
      expect.objectContaining({ language: "en", label_language: "ar" }),
      expect.anything(),
    );
    expect(screen.getByRole("combobox", { name: ar["patientArticles.audience"] })).toHaveValue(
      "en",
    );
  } finally {
    sessionStorage.removeItem("checkupino.articleAudience.v1");
    vi.unstubAllEnvs();
  }
});

it("uses the panel locale for article content and ignores the obsolete audience preference", async () => {
  vi.stubEnv("VITE_ARTICLE_AUDIENCE_VIEW", "1");
  vi.stubEnv("VITE_ARTICLE_LANGUAGE_PRESENCE", "1");
  sessionStorage.setItem("checkupino.articleAudience.v1", "fa");
  try {
    const rendered = await view(`/my/articles?category_id=${categoryId}&page=2`);
    expect(state.list).toHaveBeenLastCalledWith(
      expect.objectContaining({ language: "en", label_language: "en" }),
      expect.anything(),
    );
    expect(document.querySelector("[data-article-audience-view]")).toBeNull();
    await act(async () => {
      await rendered.i18n.changeLanguage("ar");
    });
    await waitFor(() =>
      expect(state.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ language: "ar", label_language: "ar" }),
        expect.anything(),
      ),
    );
    expect(state.list.mock.calls.at(-1)?.[0]).not.toHaveProperty("category_id");
    expect(document.querySelector("[data-article-audience-view]")).toBeNull();
  } finally {
    sessionStorage.removeItem("checkupino.articleAudience.v1");
    vi.unstubAllEnvs();
  }
});

it("switches only the article audience to Arabic, resets incompatible archive filters, and rejects fallback responses", async () => {
  vi.stubEnv("VITE_ARTICLE_AUDIENCE_VIEW", "1");
  sessionStorage.removeItem("checkupino.articleAudience.v1");
  const arabic = { ...card, title: "عنوان المقال", content_language: "ar" as const };
  const labels = { en: "English display label", fa: "Farsi display label", ar: "التغذية" };
  state.list.mockImplementation((query) => ({
    currentData: {
      items: [
        (query as { language: string }).language === "ar"
          ? {
              ...arabic,
              categories: [
                {
                  id: categoryId,
                  label: labels[(query as { label_language: keyof typeof labels }).label_language],
                },
              ],
            }
          : card,
      ],
      pagination: page,
    },
    isFetching: false,
    isError: false,
    refetch: vi.fn<() => void>(),
  }));
  try {
    const rendered = await view(`/my/articles?category_id=${categoryId}&page=2`);
    const selector = screen.getByRole("combobox", { name: en["patientArticles.audience"] });
    fireEvent.change(selector, { target: { value: "ar" } });
    expect(state.list).toHaveBeenLastCalledWith(
      expect.objectContaining({ language: "ar", per_page: 20 }),
      expect.anything(),
    );
    const request = state.list.mock.calls.at(-1)?.[0];
    expect(request).not.toHaveProperty("category_id");
    expect(screen.getByText("عنوان المقال").closest("article")).toHaveAttribute("dir", "rtl");
    expect(screen.queryByText("Published title")).not.toBeInTheDocument();
    expect(screen.getByText("English display label")).toBeInTheDocument();
    await act(async () => {
      await rendered.i18n.changeLanguage("fa");
    });
    expect(state.list).toHaveBeenLastCalledWith(
      expect.objectContaining({ language: "ar", label_language: "fa" }),
      expect.anything(),
    );
    expect(screen.getByText("Farsi display label")).toBeInTheDocument();
    expect(screen.queryByText("English display label")).not.toBeInTheDocument();
    await act(async () => {
      await rendered.i18n.changeLanguage("ar");
    });
    expect(screen.getByText("التغذية")).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: ar["patientArticles.audience"] })).toHaveValue(
      "ar",
    );
    expect(state.list).toHaveBeenLastCalledWith(
      expect.objectContaining({ language: "ar", label_language: "ar" }),
      expect.anything(),
    );
    const wire = { success: true, data: [arabic], meta: { pagination: page } };
    expect(parsePatientArticlePage(wire, "ar").items[0].content_language).toBe("ar");
    expect(() => parsePatientArticlePage(wire, "fa")).toThrow(/audience mismatch/);
    expect(() =>
      parsePatientArticlePage({ ...wire, data: [{ ...arabic, fallback_used: true }] }, "ar"),
    ).toThrow(/audience mismatch/);
    expect(() =>
      parsePatientArticle(
        {
          success: true,
          data: { ...detail, ...arabic, related: { category_id: null, items: [card] } },
        },
        "ar",
      ),
    ).toThrow(/audience mismatch/);
    expect(
      patientImageUrl(imagePath.replace("language=en", "language=ar"), articleId, versionId, "ar"),
    ).toContain("language=ar");
  } finally {
    sessionStorage.removeItem("checkupino.articleAudience.v1");
    vi.unstubAllEnvs();
  }
});

describe("Saved and personal archives", () => {
  it("requests twenty articles and places the reading and bookmark actions in one responsive row", async () => {
    await view();
    expect(state.list).toHaveBeenLastCalledWith(
      expect.objectContaining({ per_page: 20 }),
      expect.objectContaining({ skip: false }),
    );
    const read = screen.getByRole("link", { name: en["patientArticles.read"] });
    const actions = read.closest(".article-card-actions");
    expect(actions).toHaveClass("justify-content-between");
    expect(actions).toContainElement(
      screen.getByRole("button", { name: en["patientArticles.save"] }),
    );
    expect(read.closest(".row")).toHaveClass(
      "row-cols-1",
      "row-cols-md-2",
      "row-cols-lg-3",
      "row-cols-xl-4",
    );
  });

  it("searches the full category picker and keeps the selected archive scope", async () => {
    await view("/my/articles?bookmarked=1");
    const category = screen.getByRole("combobox", { name: en["patientArticles.category"] });
    fireEvent.change(category, { target: { value: "Category 28" } });
    fireEvent.click(await screen.findByRole("option", { name: "Category 28" }));
    expect(state.list).toHaveBeenLastCalledWith(
      expect.objectContaining({ category_id: categoryId.slice(0, -2) + "37", bookmarked: "1" }),
      expect.objectContaining({ skip: false }),
    );
    expect(screen.getAllByRole("combobox")).toHaveLength(1);
    expect(screen.queryByRole("button", { name: en["patientArticles.next"] })).toBeNull();
  });

  it("uses the owner-scoped reader for doctor-recommended articles", async () => {
    await view("/my/articles?assigned=1");
    expect(state.list).toHaveBeenCalledWith(
      expect.objectContaining({ assigned: "1" }),
      expect.objectContaining({ skip: false }),
    );
    expect(
      screen.getByText(en["articleAssignments.fromDoctors"], { selector: "li.active" }),
    ).toBeVisible();
    expect(screen.getByRole("link", { name: card.title })).toBeVisible();
    expect(libraryQuerySchema.safeParse({ recommended: "1", assigned: "1" }).success).toBe(false);
  });

  it("preserves the server-owned saved/category filter on the existing library route", async () => {
    const category = "01k7g3sjhb0000000000000005";
    await view(`/my/articles?bookmarked=1&category_id=${category}`);
    expect(state.list).toHaveBeenCalledWith(
      expect.objectContaining({ bookmarked: "1", category_id: category }),
      expect.objectContaining({ skip: false }),
    );
    expect(
      screen.getByText(en["patientArticles.saved"], { selector: "li.active" }),
    ).toBeInTheDocument();
  });
  it("handles unavailable personal suggestions without falling back to a general result", async () => {
    await view("/my/articles?recommended=1");
    expect(state.list).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ skip: true }),
    );
    expect(screen.queryByText(card.title)).toBeNull();
    expect(
      screen.getByText(en["recommendationRules.personalStates.unavailable"]),
    ).toBeInTheDocument();
    expect(libraryQuerySchema.safeParse({ recommended: "1", bookmarked: "1" }).success).toBe(false);
  });
});

describe("patient published-article contract", () => {
  it("refuses staff fields and image bindings to other articles, versions or origins", () => {
    expect(parsePatientArticle({ success: true, data: detail }).title).toBe("Published title");
    expect(() => parsePatientArticle({ success: true, data: { ...detail, working: {} } })).toThrow(
      /unrecognized_keys/,
    );
    expect(() =>
      parsePatientArticlePage({
        success: true,
        data: [
          {
            ...card,
            thumbnail: {
              content_path: "/api/admin/article-media/123/content",
              alt: "",
              width: 1,
              height: 1,
            },
          },
        ],
        meta: { pagination: page },
      }),
    ).toThrow("Patient image binding rejected.");
    expect(patientImageUrl(imagePath, articleId, versionId, "en")).toContain(imagePath);
    for (const path of [
      "https://external.test" + imagePath,
      imagePath + "&extra=1",
      imagePath.replace(versionId, assetId),
      imagePath.replace("language=en", "language=fa"),
    ])
      expect(() => patientImageUrl(path, articleId, versionId, "en")).toThrow(
        "Patient image binding rejected.",
      );
  });
  it("renders only allowed article-bound images and inert links/formatting", () => {
    const html = patientArticleHtml(
      `<p onclick="evil()">Text<script>evil()</script><img src="${imagePath}" onerror="evil()"><img src="/api/admin/article-media/${assetId}/content"><img src="https://external.test/x"><a href="javascript:evil()">Link</a></p>`,
      card,
    );
    expect(html).toContain("/api/my/articles/");
    expect(html).not.toMatch(/script|onclick|onerror|api\/admin|external.test|javascript:/);
  });
  it("accepts only the Sapiba cover route and prefers admitted native covers", () => {
    const source_thumbnail = "https://profile.sapiba.ir/wp-content/uploads/2023/10/%D8%A2.webp";
    const imported = parsePatientArticle({ success: true, data: { ...detail, source_thumbnail } });
    expect(patientArticleCover(imported)).toEqual({ src: source_thumbnail, alt: "" });
    expect(
      patientArticleCover({
        ...imported,
        thumbnail: { content_path: imagePath, alt: "Native", width: 1, height: 1 },
      })?.src,
    ).toContain(imagePath);
    for (const invalid of [
      source_thumbnail.replace("https:", "http:"),
      source_thumbnail.replace("sapiba.ir/", "sapiba.ir.example/"),
      source_thumbnail.replace("/uploads/", "/plugins/"),
      source_thumbnail + "?id=1",
      source_thumbnail.replace("%D8%A2", "%2fexample"),
    ]) {
      expect(() =>
        parsePatientArticle({ success: true, data: { ...detail, source_thumbnail: invalid } }),
      ).toThrow(/source_thumbnail/);
    }
  });
  it("anchors sanitized section headings in document order, including repeated titles", () => {
    const contents = patientArticleContents({
      ...detail,
      body_html:
        '<h2 id="foreign">آزمایش‌ها</h2><h3>Follow <em>up</em></h3><h3>Follow up</h3><h4> </h4><script><h2>Ignore</h2></script>',
    });
    expect(contents.headings.map(({ id, title }) => [id, title])).toEqual([
      ["article-section-1", "آزمایش‌ها"],
      ["article-section-2", "Follow up"],
      ["article-section-3", "Follow up"],
    ]);
    expect(contents.html).toContain('<h2 id="article-section-1" tabindex="-1">آزمایش‌ها</h2>');
    expect(contents.html).not.toMatch(/foreign|Ignore/);
  });
  it("bounds query state instead of accepting staff filters or malformed IDs", () => {
    expect(libraryQuerySchema.parse({}).per_page).toBe(20);
    for (const query of [{ status: "draft" }, { page: "0" }, { per_page: "25" }, { tag_id: "123" }])
      expect(libraryQuerySchema.safeParse(query).success).toBe(false);
  });
});

describe("retained patient blog views", () => {
  beforeEach(() => vi.stubGlobal("matchMedia", () => ({ matches: false })));
  afterEach(() => vi.unstubAllGlobals());

  it("places matching suggestions first, followed by related cards below the body", async () => {
    const other = { ...card, id: assetId, title: "Another published guide" };
    state.detail.mockReturnValue({
      currentData: { ...detail, related: { category_id: categoryId, items: [other] } },
      isFetching: false,
      isError: false,
    });
    state.suggestions.mockReturnValue({ currentData: matched, isError: false });
    await view(`/my/articles/${articleId}?category_id=${categoryId}`);
    const body = screen.getByText("Published body.");
    const forYou = screen.getByRole("region", { name: en["recommendationRules.forYou"] });
    const related = screen.getByRole("region", { name: en["patientArticles.related"] });
    expect(body.compareDocumentPosition(forYou) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(forYou.compareDocumentPosition(related) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(forYou).getByRole("link", { name: suggested.title })).toHaveAttribute(
      "href",
      `/my/articles/${suggested.id}?category_id=${categoryId}`,
    );
    expect(within(related).getByRole("link", { name: other.title })).toHaveAttribute(
      "href",
      `/my/articles/${assetId}?category_id=${categoryId}`,
    );
    expect(state.detail).toHaveBeenCalledWith(
      { id: articleId, categoryId, language: "en" },
      expect.anything(),
    );
    expect(state.suggestions).toHaveBeenCalledWith(
      { articleId, categoryId, language: "en" },
      expect.objectContaining({
        refetchOnFocus: true,
        pollingInterval: 60000,
        skipPollingIfUnfocused: true,
      }),
    );
    expect(state.list).not.toHaveBeenCalled();
  });
  it("hides For You until a rule matches and keeps category reading available", async () => {
    state.detail.mockReturnValue({
      currentData: { ...detail, related: { category_id: categoryId, items: [suggested] } },
    });
    state.suggestions.mockReturnValue({
      currentData: {
        state: "insufficient_information",
        items: [],
        answer_confirmation_required: true,
      },
    });
    await view(`/my/articles/${articleId}`);
    expect(
      screen.queryByRole("region", { name: en["recommendationRules.forYou"] }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("region", { name: en["patientArticles.related"] })).toBeVisible();
  });
  it("keeps reviewed explanations on the full recommendation archive", async () => {
    state.suggestions.mockReturnValue({ currentData: matched });
    await view("/my/articles?recommended=1");
    expect(screen.getByText("Rule explanation")).toBeVisible();
    expect(screen.getByRole("link", { name: suggested.title })).toHaveAttribute(
      "href",
      `/my/articles/${suggested.id}?recommended=1`,
    );
    expect(state.suggestions).toHaveBeenCalledWith({ language: "en" }, expect.anything());
  });
  it("keeps image layouts while removing arbitrary classes and styles", () => {
    const html = patientArticleHtml(
      `<figure class="image image-style-side position-fixed" style="position:fixed"><img src="${imagePath}"><figcaption>Caption</figcaption></figure>`,
      card,
    );
    expect(html).toContain('class="image image-style-side"');
    expect(html).toContain("<figcaption>Caption</figcaption>");
    expect(html).not.toContain("position");
  });
  it("keeps library query state on article links and shows a neutral missing cover", async () => {
    await view("/my/articles?q=heart");
    expect(screen.getByRole("link", { name: "Published title" })).toHaveAttribute(
      "href",
      `/my/articles/${articleId}?q=heart`,
    );
    expect(screen.getByRole("figure", { name: "Image unavailable" })).toBeVisible();
    expect(screen.queryByText("Add New")).not.toBeInTheDocument();
  });
  it("centers the cover and omits redundant metadata above the article body", async () => {
    state.detail.mockReturnValue({
      currentData: {
        ...detail,
        thumbnail: { content_path: imagePath, alt: "Article cover", width: 400, height: 300 },
      },
      isFetching: false,
      isError: false,
    });
    await view(`/my/articles/${articleId}?q=heart`);
    const cover = screen.getByRole("img", { name: "Article cover" });
    expect(screen.queryByText("Actual author")).not.toBeInTheDocument();
    const body = screen.getByText("Published body.").closest(".patient-article-body");
    expect(cover.parentElement).toHaveClass("justify-content-center");
    expect(cover.parentElement?.nextElementSibling).toBe(body);
    expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Table of contents" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to articles" })).toHaveAttribute(
      "href",
      "/my/articles?q=heart",
    );
    expect(screen.queryByRole("button", { name: /publish|edit|comment/i })).not.toBeInTheDocument();
  });
  it("shows linked contents in the language and direction of the actual article", async () => {
    state.detail.mockReturnValue({
      currentData: {
        ...detail,
        content_language: "fa",
        fallback_used: true,
        body_html: "<h2>تندرستی</h2><p>یک پاراگراف</p><h3>پیگیری</h3>",
      },
      isFetching: false,
      isError: false,
    });
    await view(`/my/articles/${articleId}`);
    const contents = screen.getByRole("navigation", { name: "فهرست مطالب" });
    expect(contents.querySelector("details")?.open).toBe(false);
    fireEvent.click(contents.querySelector("summary")!);
    expect(contents.closest("[dir]")).toHaveAttribute("dir", "rtl");
    expect(screen.getByRole("link", { name: "تندرستی" })).toHaveAttribute(
      "href",
      "#article-section-1",
    );
    expect(screen.getByRole("heading", { name: "تندرستی" })).toHaveAttribute(
      "id",
      "article-section-1",
    );
  });
  it("labels complete-translation fallback inside the selected Farsi shell", async () => {
    state.detail.mockReturnValue({
      currentData: { ...detail, fallback_used: true },
      isFetching: false,
      isError: false,
      refetch: vi.fn<() => void>(),
    });
    await view(`/my/articles/${articleId}`, "fa");
    expect(screen.getByText("موجود به زبان انگلیسی")).toBeVisible();
    expect(screen.getByText("Published body.").closest("[lang]")).toHaveAttribute("lang", "en");
  });
  it("replaces a failed cover without retrying it automatically", async () => {
    state.list.mockReturnValue({
      currentData: {
        items: [
          {
            ...card,
            thumbnail: { content_path: imagePath, alt: "Published cover", width: 1, height: 1 },
          },
        ],
        pagination: page,
      },
      isFetching: false,
      isError: false,
      refetch: vi.fn<() => void>(),
    });
    await view();
    fireEvent.error(screen.getByRole("img", { name: "Published cover" }));
    expect(screen.getByRole("figure", { name: "Image unavailable" })).toBeVisible();
    expect(screen.queryByRole("img", { name: "Published cover" })).not.toBeInTheDocument();
  });
  it.each(["admin", "root-admin"])(
    "allows %s published reading without patient personal operations",
    async (role) => {
      state.roles = [role];
      const first = await view();
      expect(await screen.findByText("Published title")).toBeVisible();
      expect(screen.queryByRole("button", { name: /save/i })).toBeNull();
      expect(
        state.suggestions.mock.calls.every(([, opts]) => (opts as { skip: boolean }).skip),
      ).toBe(true);
      first.unmount();
      await view("/my/articles/" + articleId);
      expect(await screen.findByText("Published body.")).toBeVisible();
      expect(screen.queryByRole("button", { name: /save/i })).toBeNull();
      expect(
        state.suggestions.mock.calls.every(([, opts]) => (opts as { skip: boolean }).skip),
      ).toBe(true);
    },
  );
  it("refuses staff personalized article query strings", async () => {
    state.roles = ["admin"];
    await view("/my/articles?bookmarked=1");
    expect(screen.getByRole("alert")).toHaveTextContent("You do not have access");
    expect(state.list.mock.calls.every(([, opts]) => (opts as { skip: boolean }).skip)).toBe(true);
  });
  it("does not mount patient query consumers for other roles", async () => {
    state.roles = ["doctor"];
    await view();
    expect(screen.getByRole("alert")).toHaveTextContent("You do not have access");
    expect(state.list).not.toHaveBeenCalled();
  });
  it("does not continue showing an old article while a new request fails", async () => {
    state.detail.mockReturnValue({
      currentData: detail,
      isFetching: false,
      isError: true,
      refetch: vi.fn<() => void>(),
    });
    await view(`/my/articles/${articleId}`);
    expect(screen.queryByText("Published body.")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Retry" })).toBeVisible();
  });
});
