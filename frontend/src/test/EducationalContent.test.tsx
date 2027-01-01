import { fireEvent, render, screen } from "@testing-library/react";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import en from "../locales/en.json";
import fa from "../locales/fa.json";
import EducationalContent, { EducationalArticle } from "../pages/EducationalContent";

const state = vi.hoisted(() => ({
  section: vi.fn<(...args: unknown[]) => unknown>(),
  article: vi.fn<(...args: unknown[]) => unknown>(),
  roles: ["patient"],
}));

vi.mock("../Layouts/ShellAuthContext", () => ({
  useShellAuth: () => ({ userProfile: { id: 8, roles: state.roles } }),
}));
vi.mock("../modules/checkupino/education/api", () => ({
  useEducationSectionQuery: state.section,
  useEducationArticleQuery: state.article,
}));
vi.mock("../modules/checkupino/recommendations/api", () => ({
  usePersonalSuggestionsQuery: () => ({}),
}));

const category = {
  id: "01k7g3sjhb0000000000000001",
  label: "قلب و عروق",
  slug: "sapiba-edu-heart-disease",
  language: "fa",
};
const surgery = {
  ...category,
  id: "01k7g3sjhb0000000000000005",
  label: "جراحی عمومی (خودمراقبتی)",
  slug: "sapiba-edu-op",
};
const item = {
  id: "01k7g3sjhb0000000000000002",
  version_id: "01k7g3sjhb0000000000000003",
  title: "آموزش خودمراقبتی قلب",
  summary: "خلاصه مقاله",
  content_language: "fa",
  fallback_used: true,
  categories: [],
  tags: [],
  thumbnail: null,
};
const pagination = { current_page: 1, last_page: 1, per_page: 20, total: 1 };
const cover = {
  content_path: `/api/my/articles/${item.id}/media/01k7g3sjhb0000000000000004?version_id=${item.version_id}&language=fa`,
  alt: "Education cover",
  width: 400,
  height: 600,
  variants: [
    {
      content_path: `/api/my/articles/${item.id}/media/01k7g3sjhb0000000000000006?version_id=${item.version_id}&language=fa`,
      alt: "Education cover",
      width: 200,
      height: 300,
    },
  ],
};

async function view(path: string, locale = "en") {
  const i18n = Object.assign(createInstance(), {
    reportNamespaces: { addUsedNamespaces: () => {}, getUsedNamespaces: () => [] },
  });
  await i18n.use(initReactI18next).init({
    lng: locale,
    fallbackLng: "en",
    resources: { en: { translation: en }, fa: { translation: fa } },
    interpolation: { escapeValue: false },
  });
  return render(
    <I18nextProvider i18n={i18n}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/my/education/:section" element={<EducationalContent />} />
          <Route path="/my/education/articles/:articleId" element={<EducationalArticle />} />
        </Routes>
      </MemoryRouter>
    </I18nextProvider>,
  );
}

beforeEach(() => {
  state.roles = ["patient"];
  state.section.mockReset();
  state.article.mockReset();
});

it.each(["selfcare", "additional-topics"] as const)(
  "opens an Edu article through an icon tile and returns to %s",
  async (section) => {
    state.section.mockImplementation((args) => {
      const selected = (args as { categoryId?: string }).categoryId === category.id;
      return {
        currentData: selected
          ? { children: [], trail: [category], items: [{ ...item, thumbnail: cover }], pagination }
          : {
              children: [category, surgery],
              trail: [],
              items: [],
              pagination: { ...pagination, total: 0 },
            },
        isFetching: false,
        isError: false,
      };
    });
    state.article.mockReturnValue({
      currentData: { ...item, body_html: "<h2>مراقبت</h2><p>متن آموزشی</p>", source_links: [] },
      isFetching: false,
      isError: false,
    });

    await view(`/my/education/${section}`);
    expect(document.title).toBe(en[`education.sections.${section}`]);
    const tile = screen.getByRole("link", { name: category.label });
    expect(tile.getAttribute("dir")).toBe("rtl");
    expect(tile.querySelector(".ri-heart-pulse-line")).toBeTruthy();
    const surgeryTile = screen.getByRole("link", { name: surgery.label });
    expect(surgeryTile.querySelector("img")?.getAttribute("src")).toContain("op.png");
    fireEvent.click(tile);
    expect(document.title).toBe(category.label);
    expect(state.section).toHaveBeenLastCalledWith(
      { section, categoryId: category.id, language: "en", page: 1 },
      expect.anything(),
    );
    const link = screen.getByRole("link", { name: item.title });
    expect(link.getAttribute("href")).toContain(`/my/education/articles/${item.id}`);
    const card = link.closest(".blog-grid-card");
    expect(card?.getAttribute("dir")).toBe("rtl");
    expect(card?.closest(".row")).toHaveClass("row-cols-1", "row-cols-md-2", "row-cols-lg-3", "row-cols-xl-4");
    const image = screen.getByRole("img", { name: cover.alt });
    expect(image).toHaveClass("w-100", "d-block");
    const imageLink = screen.getByRole("link", {
      name: en["patientArticles.openArticle"].replace("{{title}}", item.title),
    });
    const readButton = screen.getByRole("link", { name: en["patientArticles.read"] });
    expect(image.closest("a")).toBe(imageLink);
    expect(imageLink.getAttribute("href")).toBe(link.getAttribute("href"));
    expect(readButton.getAttribute("href")).toBe(link.getAttribute("href"));
    expect(readButton.classList.contains("btn-primary")).toBe(true);
    expect(image.classList.contains("w-100")).toBe(true);
    expect(image.classList.contains("h-auto")).toBe(true);
    expect(image.getAttribute("width")).toBe("400");
    expect(image.getAttribute("height")).toBe("600");
    expect(image.getAttribute("srcset")).toContain(cover.variants[0].content_path + " 200w");
    expect(image.getAttribute("sizes")).toBe("(min-width: 1200px) 25vw, (min-width: 992px) 33vw, (min-width: 768px) 50vw, 100vw");
    expect(image.style.maxWidth).toBe("");
    fireEvent.click(image);
    expect(document.title).toBe(item.title);
    expect(screen.getByText("متن آموزشی")).toBeTruthy();
    expect(state.article).toHaveBeenLastCalledWith(
      { articleId: item.id, language: "en", categoryId: category.id },
      expect.anything(),
    );
    fireEvent.click(
      screen.getByRole("link", { name: `Back to ${en[`education.sections.${section}`]}` }),
    );
    expect(screen.getByRole("link", { name: item.title })).toBeTruthy();
  },
);

it("shows the assigned artwork and subject icons in the Farsi Additional topics tiles", async () => {
  const plasticSurgery = { ...surgery, slug: "sapiba-edu-plastic-surgery" };
  const doseGuide = { ...category, slug: "sapiba-edu-guide-doses-of-tirzepatide" };
  state.section.mockReturnValue({
    currentData: {
      children: [plasticSurgery, doseGuide],
      trail: [],
      items: [],
      pagination: { ...pagination, total: 0 },
    },
    isFetching: false,
    isError: false,
  });
  await view("/my/education/additional-topics", "fa");
  const surgeryTile = screen.getByRole("link", { name: plasticSurgery.label });
  expect(surgeryTile).toHaveAttribute("dir", "rtl");
  expect(surgeryTile.querySelector("img")).toHaveAttribute(
    "src",
    expect.stringContaining("cosmetic-surgery.png"),
  );
  expect(surgeryTile.querySelector(".bg-primary-subtle")).toBeTruthy();
  const guideTile = screen.getByRole("link", { name: doseGuide.label });
  expect(guideTile.querySelector(".ri-syringe-line")).toHaveAttribute("aria-hidden", "true");
  expect(guideTile).toHaveAttribute(
    "href",
    `/my/education/additional-topics?category_id=${doseGuide.id}`,
  );
});

it("keeps the category search through pagination and the article reader", async () => {
  state.section.mockImplementation((args) => {
    const { page, q } = args as { page: number; q?: string };
    const matched = q !== "ناموجود";
    return {
      currentData: {
        children: [],
        trail: [category],
        items: matched ? [item] : [],
        pagination: {
          ...pagination,
          current_page: page,
          last_page: matched ? 3 : 1,
          total: matched ? 36 : 0,
        },
      },
      isFetching: false,
      isError: false,
    };
  });
  state.article.mockReturnValue({
    currentData: { ...item, body_html: "<p>متن آموزشی</p>", source_links: [] },
    isFetching: false,
    isError: false,
  });

  await view(`/my/education/selfcare?category_id=${category.id}&page=2`, "fa");
  const search = screen.getByRole("searchbox", { name: fa["patientArticles.search"] });
  expect(screen.queryByRole("combobox")).toBeNull();
  fireEvent.change(search, { target: { value: "  قلب  " } });
  fireEvent.click(screen.getByRole("button", { name: fa["patientArticles.search"] }));
  const query = { section: "selfcare", categoryId: category.id, language: "fa", q: "قلب" };
  expect(state.section).toHaveBeenLastCalledWith({ ...query, page: 1 }, expect.anything());
  fireEvent.click(screen.getByRole("link", { name: fa["education.next"] }));
  expect(state.section).toHaveBeenLastCalledWith({ ...query, page: 2 }, expect.anything());
  fireEvent.click(screen.getByRole("link", { name: fa["patientArticles.read"] }));
  const back = screen.getByRole("link", {
    name: fa["education.backTo"].replace("{{name}}", fa["education.sections.selfcare"]),
  });
  fireEvent.click(back);
  expect(state.section).toHaveBeenLastCalledWith({ ...query, page: 2 }, expect.anything());
  const restored = screen.getByRole<HTMLInputElement>("searchbox");
  expect(restored.value).toBe("قلب");
  fireEvent.change(restored, { target: { value: "ناموجود" } });
  fireEvent.click(screen.getByRole("button", { name: fa["patientArticles.search"] }));
  expect(screen.getByText(fa["education.noSearchResults"])).toBeTruthy();
  expect(screen.queryByRole("link", { name: item.title })).toBeNull();
});

it("shows Follow-up articles directly in the Farsi panel", async () => {
  state.section.mockReturnValue({
    currentData: { children: [], trail: [], items: [item], pagination },
    isFetching: false,
    isError: false,
  });
  await view("/my/education/followup", "fa");
  expect(screen.getByRole("heading", { name: "آموزش و پیگیری بیمار" })).toBeTruthy();
  expect(screen.queryByRole("list", { name: "زیرشاخه‌ها" })).toBeNull();
  expect(screen.queryByRole("searchbox")).toBeNull();
  expect(screen.getByRole("link", { name: item.title }).closest(".row-cols-xl-4")).toBeTruthy();
  expect(state.section).toHaveBeenLastCalledWith(
    { section: "followup", categoryId: undefined, language: "fa", page: 1 },
    expect.anything(),
  );
});

it("uses the imported Health Calendar artwork without cropping it", async () => {
  const month = { ...category, label: "فروردین ماه", slug: "sapiba-edu-farvardin" };
  state.section.mockReturnValue({
    currentData: {
      children: [month],
      trail: [],
      items: [],
      pagination: { ...pagination, total: 0 },
    },
    isFetching: false,
    isError: false,
  });

  await view("/my/education/health-calendar", "fa");
  const image = screen.getByRole("link", { name: month.label }).querySelector("img");
  expect(image?.getAttribute("src")).toContain("farvardin.png");
  expect(image?.classList.contains("object-fit-contain")).toBe(true);
});
