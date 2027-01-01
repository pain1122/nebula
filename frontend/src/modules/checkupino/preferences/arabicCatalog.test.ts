import { describe, expect, it } from "vitest";
import { createInstance } from "i18next";
import en from "../../../locales/en.json";
import ar from "../../../locales/ar.json";
import fa from "../../../locales/fa.json";
import { bilingualSourceLocale, formatProductDate } from "./localization";
import { formatSolarDateInput, parseSolarDateInput } from "./solarCalendar";

const placeholders = (value: string) => (value.match(/{{[^}]+}}/g) ?? []).sort();

describe("Arabic panel resources", () => {
  it("covers each source key and preserves its interpolation arguments", () => {
    const labels: Record<string, string> = ar;
    for (const [key, value] of Object.entries(en)) {
      expect(fa).toHaveProperty([key]);
      expect(labels[key]?.trim()).toBeTruthy();
      expect(placeholders(labels[key])).toEqual(placeholders(value));
    }
    for (const [key, value] of Object.entries(en).filter(([key]) =>
      key.startsWith("questionnaire.demo.") || key.startsWith("content.seo.example.") ||
      ["health.selfReport", "health.bmiHint", "health.smoking", "health.alcohol", "health.low_activity",
        "health.stress", "health.family_history", "questionnaire.resultHint"].includes(key)
    )) {
      expect(labels[key]).toBe(value);
    }
  });

  it("covers all six Arabic plural categories without dropping the counter", () => {
    const labels: Record<string, string> = ar;
    for (const base of ["content.media.visibleFiles", "content.seo.count", "product.dashboard.chart.salesValue", "product.dashboard.activity.star"]) {
      for (const form of new Intl.PluralRules("ar").resolvedOptions().pluralCategories) {
        expect(placeholders(labels[base + "_" + form])).toEqual(placeholders(labels[base]));
      }
    }
  });

  it("renders Arabic plurals and editorial bounds through i18next", async () => {
    const instance = createInstance();
    await instance.init({ lng: "ar", fallbackLng: false, keySeparator: false, resources: { ar: { translation: ar } } });
    expect(instance.t("content.media.visibleFiles", { count: 2 })).toContain("ملفان");
    expect(instance.t("content.media.visibleFiles", { count: 5 })).toBe("5 ملفات");
    expect(instance.t("content.seo.count", { count: 12, min: 5, max: 20 })).toBe("12 حرفًا · النطاق التحريري المقترح 5–20");
  });

  it("round-trips Arabic digits and keeps bilingual source content in an authored language", () => {
    expect(formatProductDate("2024-03-20", "ar")).toContain("٢٠٢٤");
    const displayed = formatSolarDateInput("2024-03-20", "ar");
    expect(displayed).toBe("١٤٠٣/٠١/٠١");
    expect(parseSolarDateInput(displayed)).toBe("2024-03-20");
    expect(bilingualSourceLocale("ar")).toBe("en");
    expect(bilingualSourceLocale("fa")).toBe("fa");
  });
});
