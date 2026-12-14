import { render, screen } from "@testing-library/react";
import { readFileSync, statSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import {
  ARTICLE_BODY_LIMITS,
  ARTICLE_RENDER_LIMITS,
  LEGACY_ARTICLE_WRITE_LIMITS,
  articleBodySchema,
  articleWriteLimitsSchema,
  validArticleBody,
} from "../modules/checkupino/content/bodyPolicy";
import { articleRichHtml } from "../modules/checkupino/content/articleRichHtml";
import { Preview } from "../pages/Administration/content/Shared";
import { questionnaireRichHtml } from "../pages/Administration/questionnaireRichHtml";
import { versionSchema } from "../modules/checkupino/content/api";
import { parsePatientArticle, patientArticleHtml } from "../modules/checkupino/patientArticles/api";
import { emptySeo } from "../modules/checkupino/content/seo";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { resolvedLanguage: "en" } }),
}));

describe("ordinary article body and full Preview limits", () => {
  it("counts paired UTF16 units and rejects lone surrogates or control bytes", () => {
    const boundary = `<p>${"😀".repeat(249996)}x</p>`;
    expect(boundary.length).toBe(ARTICLE_BODY_LIMITS.body_utf16_units);
    expect(validArticleBody(boundary)).toBe(true);
    expect(validArticleBody(boundary + "x")).toBe(false);
    expect(articleBodySchema.safeParse("\ud800").success).toBe(false);
    expect(articleBodySchema.safeParse("bad\u0000value").success).toBe(false);
    expect(
      validArticleBody("ن".repeat(40000), { ...ARTICLE_BODY_LIMITS, body_utf8_bytes: 80000 }),
    ).toBe(true);
    expect(
      validArticleBody("ن".repeat(40001), { ...ARTICLE_BODY_LIMITS, body_utf8_bytes: 80000 }),
    ).toBe(false);
  });

  it("keeps large stored bodies readable while honoring smaller write contexts", () => {
    const body = `<p>${"آموزشی ".repeat(20000)}FULL-TAIL</p>`;
    expect(articleBodySchema.safeParse(body).success).toBe(true);
    expect(validArticleBody(body, LEGACY_ARTICLE_WRITE_LIMITS)).toBe(false);
    expect(articleWriteLimitsSchema.safeParse(LEGACY_ARTICLE_WRITE_LIMITS).success).toBe(true);
    expect(
      articleWriteLimitsSchema.safeParse({ ...ARTICLE_BODY_LIMITS, body_utf16_units: 500001 })
        .success,
    ).toBe(false);
    expect(articleRichHtml(body, [])).toBe(body);
    expect(articleRichHtml(body, [], true)).toContain("FULL-TAIL</p>");
    expect(() => questionnaireRichHtml(body)).toThrow("Rich text exceeds its bound.");
  });

  it("checks sanitized output expansion and the rendered ceiling", () => {
    const expanding = "&".repeat(
      Math.floor(ARTICLE_BODY_LIMITS.body_utf16_units / "&amp;".length) + 1,
    );
    expect(() => articleRichHtml(expanding, [])).toThrow("Invalid article body.");
    expect(() =>
      articleRichHtml("a".repeat(ARTICLE_RENDER_LIMITS.body_utf16_units + 1), [], true),
    ).toThrow("Invalid article body.");
  });

  it.each([false, true])(
    "renders the entire long Farsi article with whole-language fallback (presentation=%s)",
    (presentation) => {
      const start = "<h2>عنوان مقاله</h2><p>";
      const end = "FULL-ARTICLE-END</p>";
      const body =
        start + "ن".repeat(ARTICLE_BODY_LIMITS.body_utf16_units - start.length - end.length) + end;
      const view = render(
        <Preview
          initialLanguage="en"
          version={{
            translations: { fa: { title: "مقاله", summary: "", body_html: body } },
            ...(presentation
              ? { presentation: { publication: null, thumbnail: null, inline: [] } }
              : {}),
          }}
        />,
      );
      const article = view.container.querySelector("article");
      expect(article?.getAttribute("lang")).toBe("fa");
      expect(article?.getAttribute("dir")).toBe("rtl");
      expect(article?.textContent?.endsWith("FULL-ARTICLE-END")).toBe(true);
      expect(article?.textContent?.length).toBeGreaterThan(250000);
      expect(view.container.querySelector("img, script, iframe")).toBeNull();
      expect(screen.queryByRole("alert")).toBeNull();
    },
  );
});

// Explicit local specimen acceptance; normal unit runs never read private exports.
const specimenFile = process.env.CHECKUPINO_ARTICLE_BODY_SPECIMENS;
it.skipIf(!specimenFile)(
  "keeps all11 explicit specimens through client readers and full Preview",
  () => {
    if (!specimenFile) throw new Error("Explicit specimen path required.");
    if (statSync(specimenFile).size > 8 * 1024 * 1024)
      throw new Error("Specimen package exceeds bound.");
    const specimen = JSON.parse(readFileSync(specimenFile, "utf8")) as {
      scope: string;
      articles: { source_id: number; title: string; body_html: string; content_hash: string }[];
    };
    if (
      specimen.scope !== "actual_article_content_prepare_and_stored_read_no_persistence" ||
      specimen.articles.length !== 11
    )
      throw new Error("Expected exact ordinary-contract specimen package.");
    for (const source of specimen.articles) {
      const id = "01j00000000000000000000001";
      const version = "01j00000000000000000000002";
      const translation = {
        title: source.title,
        summary: "",
        body_html: source.body_html,
        seo: emptySeo(),
      };
      const record = versionSchema.parse({
        id: version,
        version: 1,
        schema_version: 2,
        translations: { fa: translation },
        health_catalog_version: "health-2026-10-22.1",
        health_references: [],
        source_links: [],
        taxonomy: [],
        content_hash: source.content_hash,
        publishable_languages: ["fa"],
        actor: { id, name: "Synthetic specimen actor" },
        recorded_at: "2026-11-19T12:00:00+03:30",
      });
      const view = render(<Preview version={record} initialLanguage="en" />);
      const body = view.container.querySelector("article > div");
      const expected = document.createElement("template");
      expected.innerHTML = source.body_html;
      const text = expected.content.textContent?.replace(/\s+/gu, "");
      expect(body?.textContent?.replace(/\s+/gu, "")).toBe(text);
      expect(view.container.querySelector("article")).toHaveAttribute("dir", "rtl");
      const patient = parsePatientArticle({
        success: true,
        data: {
          id,
          version_id: version,
          title: source.title,
          summary: "",
          content_language: "fa",
          fallback_used: true,
          categories: [],
          tags: [],
          thumbnail: null,
          author: { display_name: "Synthetic specimen actor" },
          body_html: source.body_html,
          source_links: [],
        },
      });
      const patientBody = document.createElement("template");
      patientBody.innerHTML = patientArticleHtml(patient.body_html, patient);
      expect(patientBody.content.textContent?.replace(/\s+/gu, "")).toBe(text);
      view.unmount();
    }
  },
);
