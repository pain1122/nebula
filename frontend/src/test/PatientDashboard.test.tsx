import { configureStore } from "@reduxjs/toolkit";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createInstance } from "i18next";
import { Provider } from "react-redux";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import type { TransportRequest, TransportResponse } from "../core";
import { checkupinoApi } from "../modules/checkupino/query/api";
import PatientDashboard from "../pages/DashboardEcommerce/PatientDashboard";
import en from "../locales/en.json";
import fa from "../locales/fa.json";

const { execute, identity } = vi.hoisted(() => ({
  execute: vi.fn<(request: TransportRequest) => Promise<TransportResponse<unknown>>>(),
  identity: {
    id: 4,
    public_id: "01k7g3sjhb0000000000000001",
    name: "Synthetic patient",
    email: "patient@example.test",
    phone: "09120000000",
    roles: ["patient"],
  },
}));
vi.mock("../Layouts/ShellAuthContext", () => ({ useShellAuth: () => ({ userProfile: identity }) }));
vi.mock("../modules/checkupino/auth/authority", () => ({
  adminAuthAuthority: {
    getSnapshot: () => ({ status: "authenticated", identity }),
    subscribe: () => () => {},
    bootstrap: vi.fn<() => void>(),
  },
}));
vi.mock("../modules/checkupino/api/transport", async (original) => ({
  ...(await original<typeof import("../modules/checkupino/api/transport")>()),
  checkupinoTransport: { request: execute },
}));
vi.mock("../Components/Common/DirectionalSwiper", () => ({
  default: ({ children }: { children: ReactNode }) => (
    <div data-testid="article-slider">{children}</div>
  ),
}));
vi.mock("swiper/react", () => ({
  SwiperSlide: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

const articleId = "01k7g3sjhb0000000000000002",
  categoryId = "01k7g3sjhb0000000000000003";
const article = {
  id: articleId,
  version_id: "01k7g3sjhb0000000000000004",
  title: "Published educational article",
  summary: "General reading",
  content_language: "en",
  fallback_used: false,
  categories: [{ id: categoryId, label: "Imported category" }],
  tags: [],
  thumbnail: null,
};
const pagination = { current_page: 1, last_page: 1, per_page: 6, total: 1 };
const profile = (owner = 4) => ({
  mode: "self",
  revision: "a".repeat(64),
  editable_fields: ["first_name", "last_name"],
  user: {
    ...identity,
    id: owner,
    first_name: "Synthetic",
    last_name: "patient",
    role: "patient",
    doctor_profile_id: null,
    account_state: "active",
    created_at: null,
  },
  summary: {
    reservations: 1,
    upcoming: 1,
    completed: 0,
    medical_requests: 3,
    published_reports: 2,
    questionnaire_submissions: 4,
  },
  reservations: [
    {
      public_id: "01k7g3sjhb0000000000000005",
      status: "confirmed",
      starts_at: "2026-11-17T12:00:00Z",
      ends_at: "2026-11-17T12:30:00Z",
      timezone: "Asia/Tehran",
    },
  ],
  requests: [],
  reports: [],
  submissions: [],
  activity: [],
});
const reply = (data: unknown): TransportResponse<unknown> => ({ data, status: 200, headers: {} });
const stores: ReturnType<typeof configureStore>[] = [];
let saved = false;
let recommendations: unknown;
let assessmentAdvice: unknown;
let assessmentAccess: unknown;
let healthAnswers: Record<string, string>;
let hasDoctorReading = false;
let categoryPages = 1;
let categoryCount = 1;
let categoryCards = 1;
let emptyCategory = false;
const laterArticle = {
  ...article,
  id: "01k7g3sjhb0000000000000008",
  title: "Later category article",
};
const adviceNote = {
  question_key: "q07",
  choice_key: "daily",
  message: { en: "Synthetic tobacco guidance", fa: "راهنمای آزمایشی دخانیات" },
};
const matchedReading = { ...article, title: "Matched article", id: "01k7g3sjhb0000000000000006" };
const matchedRecommendations = {
  state: "matched",
  categories: matchedReading.categories,
  items: [
    {
      article: matchedReading,
      explanation: "Matched an answer",
      explanation_language: "en",
      rule_id: "01k7g3sjhb0000000000000007",
    },
  ],
};

const health = () => ({
  owner_id: identity.public_id,
  revision: "b".repeat(64),
  schema_version: 1,
  version: 0,
  recorded_at: null,
  facts: healthAnswers,
  provenance: {},
  measurements: {},
  age: null,
  bmi: null,
  history: { weight: [], height: [] },
  history_truncated: { weight: false, height: false },
  catalog: { version: "health-2026-10-22.1", terms: [] },
});

beforeEach(() => {
  saved = false;
  recommendations = { state: "unavailable", items: [] };
  assessmentAdvice = null;
  assessmentAccess = { state: "unavailable" };
  healthAnswers = {};
  hasDoctorReading = false;
  categoryPages = 1;
  categoryCount = 1;
  categoryCards = 1;
  emptyCategory = false;
  identity.roles = ["patient"];
  execute.mockReset().mockImplementation(async (request) => {
    if (request.path === "/api/panel-profile") return reply({ data: profile() });
    if (request.path === "/api/my/health-intakes/latest/advice")
      return reply({ data: { assessment: assessmentAdvice } });
    if (request.path === "/api/my/health-intakes/panel-access")
      return reply({ data: assessmentAccess });
    if (request.path === "/api/my/health-intakes") return reply({ data: { items: [] } });
    if (request.path === "/api/my/article-taxonomies")
      return reply({
        success: true,
        data: [
          {
            id: categoryId,
            label: request.query?.language === "fa" ? "دسته واردشده" : "Imported category",
          },
          ...Array.from({ length: categoryCount - 1 }, (_, index) => ({
            id: "01k7g3sjhb00000000000000" + String(10 + index),
            label: "Category " + (index + 2),
          })),
        ],
        meta: { pagination },
      });
    if (request.path === "/api/my/articles")
      return reply({
        success: true,
        data:
          (request.query?.bookmarked && !saved) || (request.query?.assigned && !hasDoctorReading)
            ? []
            : request.query?.category_id && request.query.page === 2
              ? [laterArticle]
              : request.query?.category_id
                ? emptyCategory
                  ? []
                  : categoryCards === 1
                    ? [article]
                    : Array.from({ length: categoryCards }, (_, index) => ({
                        ...article,
                        id: "01k7g3sjhb00000000000000" + String(50 + index),
                        title: "Preview " + (index + 1),
                      }))
                : [article],
        meta: {
          pagination: request.query?.category_id
            ? { ...pagination, current_page: Number(request.query.page), last_page: categoryPages }
            : pagination,
        },
      });
    if (request.path === "/api/my/recommendations")
      return reply({ success: true, data: recommendations });
    if (request.path === "/api/my/article-bookmarks")
      return reply({
        success: true,
        data: { owner_id: 4, article_ids: saved ? [articleId] : [], limit: 1000 },
      });
    if (request.path === `/api/my/article-bookmarks/${articleId}`) {
      saved = (request.body as { saved: boolean }).saved;
      return reply({ success: true, data: { article_id: articleId, saved } });
    }
    if (request.path === "/api/my/health-profile") {
      if (request.method === "PUT") {
        healthAnswers = (request.body as { changes: Record<string, string> }).changes;
        recommendations = matchedRecommendations;
      }
      return reply({ data: health() });
    }
    if (request.path === "/api/my/health-profile/recommendation-confirmation") {
      recommendations = matchedRecommendations;
      return reply({ data: { ...health(), recommendation_answers_confirmed: true } });
    }
    throw new Error("Unexpected request " + request.path);
  });
});
afterEach(() => {
  for (const store of stores.splice(0)) store.dispatch(checkupinoApi.util.resetApiState());
});
async function view(language = "en") {
  const i18n = Object.assign(createInstance(), {
    reportNamespaces: { addUsedNamespaces: () => {}, getUsedNamespaces: () => [] },
  });
  await i18n.use(initReactI18next).init({
    lng: language,
    keySeparator: false,
    resources: { en: { translation: en }, fa: { translation: fa } },
    interpolation: { escapeValue: false },
  });
  const store = configureStore({
    reducer: { [checkupinoApi.reducerPath]: checkupinoApi.reducer },
    middleware: (defaults) => defaults().concat(checkupinoApi.middleware),
  });
  stores.push(store);
  return render(
    <Provider store={store}>
      <I18nextProvider i18n={i18n}>
        <MemoryRouter>
          <PatientDashboard />
        </MemoryRouter>
      </I18nextProvider>
    </Provider>,
  );
}

describe("Patient reading dashboard", () => {
  it("shows the doctor-recommended archive alongside the existing reading sections", async () => {
    hasDoctorReading = true;
    await view();
    const heading = await screen.findByRole("heading", {
      name: en["articleAssignments.fromDoctors"],
    });
    expect(
      within(heading.closest(".card")!).getByRole("link", { name: en["dashboard.viewAll"] }),
    ).toHaveAttribute("href", "/my/articles?assigned=1");
    expect(execute).toHaveBeenCalledWith(
      expect.objectContaining({
        method: "GET",
        path: "/api/my/articles",
        query: expect.objectContaining({ assigned: "1", per_page: 6 }),
      }),
    );
    expect(await screen.findByRole("heading", { name: "Imported category" })).toBeVisible();
  });

  it("offers a collapsed answer review even when dated rules have no matches yet", async () => {
    recommendations = {
      state: "insufficient_information",
      items: [],
      answer_confirmation_required: true,
    };
    await view();
    expect(
      await screen.findByRole("heading", { name: en["recommendationRules.forYou"] }),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("button", { name: en["recommendationRules.reviewAnswers"] }),
    ).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "Imported category" })).toBeVisible();
    expect(execute.mock.calls.map(([request]) => request.path)).not.toContain(
      "/api/my/health-profile",
    );
  });

  it.each(["en", "fa"])(
    "keeps the profile action visible when confirmed answers are missing in %s",
    async (language) => {
      recommendations = { state: "insufficient_information", items: [] };
      const labels = language === "fa" ? fa : en;
      await view(language);
      const heading = await screen.findByRole("heading", {
        name: labels["recommendationRules.forYou"],
      });
      const recommendationCard = within(heading.closest(".card")!);
      expect(
        await recommendationCard.findByText(
          labels["recommendationRules.personalStates.insufficient_information"],
        ),
      ).toBeVisible();
      expect(
        recommendationCard.getByRole("link", { name: labels["recommendationRules.editAnswers"] }),
      ).toHaveAttribute("href", "/profile#patient-health");
      expect(recommendationCard.queryByTestId("article-slider")).not.toBeInTheDocument();
    },
  );

  it("loads matched recommendations on the dashboard after a patient confirms saved answers", async () => {
    recommendations = {
      state: "insufficient_information",
      items: [],
      answer_confirmation_required: true,
    };
    healthAnswers = { smoking: "yes" };
    await view();
    fireEvent.click(
      await screen.findByRole("button", { name: en["recommendationRules.reviewAnswers"] }),
    );
    const confirm = await screen.findByRole("button", {
      name: en["recommendationRules.answersUnchanged"],
    });
    await waitFor(() => expect(confirm).toBeEnabled());
    fireEvent.click(confirm);
    const title = await screen.findByRole("heading", { name: matchedReading.title });
    const article = within(title).getByRole("link", { name: matchedReading.title });
    expect(article).toHaveAttribute("href", `/my/articles/${matchedReading.id}?recommended=1`);
    expect(execute).toHaveBeenCalledWith(
      expect.objectContaining({
        method: "PUT",
        path: "/api/my/health-profile/recommendation-confirmation",
        body: {
          expected_revision: health().revision,
          catalog_version: health().catalog.version,
          confirmed: true,
        },
      }),
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("reloads recommendations after the signed-in patient saves health answers from the dashboard", async () => {
    recommendations = { state: "insufficient_information", items: [] };
    await view();
    const open = screen.getByRole("button", { name: en["clinicalHome.myInformation"] });
    await waitFor(() => expect(open).toBeEnabled());
    fireEvent.click(open);
    const editor = within(
      await screen.findByRole("dialog", { name: en["clinicalHome.myInformation"] }),
    );
    fireEvent.click(await editor.findByRole("button", { name: en["health.edit"] }));
    fireEvent.change(editor.getByLabelText(en["health.smoking"]), { target: { value: "yes" } });
    fireEvent.click(editor.getByRole("checkbox", { name: en["health.confirm"] }));
    fireEvent.click(editor.getByRole("button", { name: en["users.save"] }));

    await waitFor(() =>
      expect(execute).toHaveBeenCalledWith(
        expect.objectContaining({
          method: "PUT",
          path: "/api/my/health-profile",
          body: expect.objectContaining({ changes: { smoking: "yes" } }),
        }),
      ),
    );
    await screen.findByText(matchedReading.title);
    expect(execute.mock.calls.map(([request]) => request.path)).not.toContain(
      "/api/auth/confirm-password",
    );
  });

  it.each(["en", "fa"] as const)(
    "shows Erfan guidance and independently loads regular categories in %s",
    async (language) => {
      const copy = language === "fa" ? fa : en;
      const label = language === "fa" ? "دسته واردشده" : "Imported category";
      const additional = { id: "01k7g3sjhb0000000000000009", label: "Another matched category" };
      assessmentAdvice = {
        guidance: [adviceNote],
        suggestions: {
          ...matchedRecommendations,
          categories: [{ id: categoryId, label: "Matched category" }, additional],
        },
      };
      await view(language);
      await screen.findByRole("heading", {
        name: label,
      });
      expect(screen.queryByRole("heading", { name: additional.label })).toBeNull();
      const nextSteps = await screen.findByRole("region", { name: copy["intake.guidance"] });
      expect(within(nextSteps).getByText(adviceNote.message[language])).toBeVisible();
      expect(nextSteps.nextElementSibling).toContainElement(
        screen.getByRole("heading", { name: copy["clinicalHome.quickAccess"] }),
      );
      expect(
        screen.getByRole("heading", { name: copy["patientArticles.saved"] }),
      ).toBeInTheDocument();
      expect(
        document.querySelector(`a[href="/my/articles?category_id=${categoryId}"]`),
      ).not.toBeNull();
      expect(document.querySelector('a[href="/my/articles?bookmarked=1"]')).not.toBeNull();
      expect(
        document.querySelector('a[href="/my/reservations?reservation=01k7g3sjhb0000000000000005"]'),
      ).not.toBeNull();
      expect(screen.queryByText(copy["profileOverview.activity"])).toBeNull();
      expect(screen.queryByText(copy["profileOverview.count.published_reports"])).toBeNull();
      expect(screen.queryByText(copy["medical.title"])).toBeNull();
      expect(
        execute.mock.calls
          .map(([r]) => r)
          .filter((r) => r.path === "/api/my/articles" && r.query?.category_id)
          .map((r) => r.query?.category_id),
      ).toEqual([categoryId]);
      expect(
        execute.mock.calls.some(
          ([r]) =>
            r.path.includes("health-profile") ||
            r.path.includes("auth/profile") ||
            r.path === "/api/my/recommendations",
        ),
      ).toBe(false);
    },
  );
  it("never renders cached assessment cards for a different article audience", async () => {
    vi.stubEnv("VITE_ARTICLE_AUDIENCE_VIEW", "1");
    sessionStorage.setItem("checkupino.articleAudience.v1", "ar");
    assessmentAdvice = { guidance: [adviceNote], suggestions: matchedRecommendations };
    recommendations = { ...matchedRecommendations, items: [{
      ...matchedRecommendations.items[0],
      article: { ...matchedReading, title: "Arabic audience recommendation", content_language: "ar" },
    }] };
    const prior = execute.getMockImplementation()!;
    execute.mockImplementation(async (request) => {
      if (request.path === "/api/my/articles")
        return reply({ success: true, data: [], meta: { pagination: { ...pagination, total: 0 } } });
      return prior(request);
    });
    try {
      await view();
      expect(await screen.findByText("Arabic audience recommendation")).toBeVisible();
      expect(screen.queryByText("Matched article")).not.toBeInTheDocument();
      expect(execute.mock.calls.some(([request]) => request.path === "/api/my/recommendations" &&
        request.query?.language === "ar" && request.query?.label_language === "en")).toBe(true);
    } finally {
      sessionStorage.removeItem("checkupino.articleAudience.v1");
      vi.unstubAllEnvs();
    }
  });

  it("keeps assessment guidance visible when the latest assessment matches no article rules", async () => {
    assessmentAdvice = { guidance: [adviceNote], suggestions: { state: "no_matches", items: [] } };
    recommendations = matchedRecommendations;
    await view();
    expect(await screen.findByText(adviceNote.message.en)).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: en["recommendationRules.forYou"] })).toBeNull();
    expect(await screen.findByRole("heading", { name: "Imported category" })).toBeVisible();
    expect(execute.mock.calls.some(([r]) => r.path === "/api/my/recommendations")).toBe(false);
  });
  it("shows the regular category even when a saved assessment has no current suggested cards", async () => {
    assessmentAdvice = {
      guidance: [],
      suggestions: {
        state: "no_matches",
        items: [],
        categories: [{ id: categoryId, label: "Saved category" }],
      },
    };
    await view();
    expect(await screen.findByRole("heading", { name: "Imported category" })).toBeVisible();
    expect(screen.queryByRole("heading", { name: en["recommendationRules.forYou"] })).toBeNull();
  });
  it.each(["en", "fa"] as const)(
    "prompts for the assessment and keeps general panel links available in %s",
    async (locale) => {
      const copy = locale === "fa" ? fa : en;
      const intake = "01m9j4496cejn5hn5nf421df83";
      assessmentAccess = { state: "required", intake_id: intake };
      recommendations = matchedRecommendations;
      await view(locale);
      expect(await screen.findByText(copy["intake.personalizedReadingPrompt"])).toBeVisible();
      expect(screen.getByRole("link", { name: copy["intake.open"] })).toHaveAttribute(
        "href",
        `/my/questionnaire?intake=${intake}`,
      );
      expect(screen.getByRole("link", { name: copy["patientArticles.title"] })).toBeVisible();
      expect(
        screen.queryByRole("heading", { name: copy["recommendationRules.forYou"] }),
      ).toBeNull();
    },
  );
  it("shows six-item category previews, with a filtered archive and article detail links", async () => {
    categoryPages = 2;
    await view();
    const heading = await screen.findByRole("heading", { name: "Imported category" });
    const category = within(heading.closest(".card")!);
    expect(await category.findByRole("heading", { name: article.title })).toBeVisible();
    expect(category.getByRole("link", { name: en["dashboard.viewAll"] })).toHaveAttribute(
      "href",
      `/my/articles?category_id=${categoryId}`,
    );
    expect(category.getAllByRole("link", { name: article.title })).toHaveLength(2);
    for (const link of category.getAllByRole("link", { name: article.title })) {
      expect(link).toHaveAttribute("href", `/my/articles/${articleId}?category_id=${categoryId}`);
    }
    expect(category.queryByRole("button", { name: en["patientArticles.moreArticles"] })).toBeNull();
    expect(
      execute.mock.calls
        .filter(([r]) => r.path === "/api/my/articles" && r.query?.category_id)
        .map(([r]) => r.query),
    ).toEqual([expect.objectContaining({ page: 1, per_page: 6, category_id: categoryId })]);
  });

  it("caps a populated category at six cards and hides an empty category", async () => {
    categoryCards = 8;
    await view();
    const category = within(
      (await screen.findByRole("heading", { name: "Imported category" })).closest(".card")!,
    );
    expect(await category.findByRole("heading", { name: "Preview 6" })).toBeVisible();
    expect(category.queryByRole("heading", { name: "Preview 7" })).toBeNull();
  });
  it("omits a category after its empty preview response", async () => {
    emptyCategory = true;
    await view();
    await waitFor(() => expect(execute.mock.calls.some(([r]) => r.query?.category_id)).toBe(true));
    await waitFor(() =>
      expect(screen.queryByRole("heading", { name: "Imported category" })).toBeNull(),
    );
  });
  it("loads category requests in bounded batches only after requesting more", async () => {
    categoryCount = 10;
    await view();
    await screen.findByRole("heading", { name: "Category 6" });
    const calls = () =>
      execute.mock.calls.filter(([r]) => r.path === "/api/my/articles" && r.query?.category_id);
    expect(calls()).toHaveLength(6);
    expect(screen.queryByRole("heading", { name: "Category 7" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: en["patientArticles.moreCategories"] }));
    await screen.findByRole("heading", { name: "Category 10" });
    expect(calls()).toHaveLength(10);
    expect(screen.queryByRole("button", { name: en["patientArticles.moreCategories"] })).toBeNull();
  });
  it("saves and removes through absolute ordinary writes and refreshes the saved slider", async () => {
    recommendations = matchedRecommendations;
    await view();
    const categoryHeading = await screen.findByRole("heading", { name: "Imported category" });
    const button = await within(categoryHeading.closest(".card")!).findByRole("button", {
      name: en["patientArticles.save"],
    });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    await screen.findAllByRole("button", { name: en["patientArticles.unsave"] });
    const put = execute.mock.calls.filter(([r]) => r.method === "PUT");
    expect(put).toHaveLength(1);
    expect(put[0][0].body).toEqual({ saved: true });
    const remove = screen.getAllByRole("button", { name: en["patientArticles.unsave"] })[0];
    await waitFor(() => expect(remove).toBeEnabled());
    fireEvent.click(remove);
    await screen.findByText(en["patientArticles.savedEmpty"]);
    expect(execute.mock.calls.filter(([r]) => r.method === "PUT")[1][0].body).toEqual({
      saved: false,
    });
  });
  it("reads own health only after opening the information modal and closes without a write", async () => {
    await view();
    const open = await screen.findByRole("button", { name: en["clinicalHome.myInformation"] });
    await waitFor(() => expect(open).toBeEnabled());
    fireEvent.click(open);
    const dialog = await screen.findByRole("dialog", { name: en["clinicalHome.myInformation"] });
    expect(dialog.querySelector(".modal-dialog")).toHaveClass("modal-xl");
    await screen.findByRole("heading", { name: en["health.title"] });
    await waitFor(() =>
      expect(execute.mock.calls.some(([r]) => r.path === "/api/my/health-profile")).toBe(true),
    );
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(execute.mock.calls.every(([r]) => r.method === "GET")).toBe(true);
    expect(execute.mock.calls.filter(([r]) => r.path === "/api/panel-profile")).toHaveLength(1);
  });
  it("does not load personal reading or the modal behind a mismatched owner summary", async () => {
    execute.mockResolvedValue(reply({ data: profile(8) }));
    await view();
    await screen.findByRole("alert");
    expect(screen.getByRole("button", { name: en["clinicalHome.myInformation"] })).toBeDisabled();
    expect(execute.mock.calls.every(([r]) => r.path === "/api/panel-profile")).toBe(true);
  });
});
