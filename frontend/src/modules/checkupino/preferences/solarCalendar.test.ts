import { describe, expect, it } from "vitest";
import {
  formatSolarDateInput,
  iranWeekday,
  isoFromSolarDate,
  parseSolarDateInput,
  solarDateFromIso,
  solarMonthDays,
  tehranToday,
} from "./solarCalendar";

describe("Solar Hijri dates", () => {
  it("round-trips Nowruz, leap Esfand, and a saved birth date without a timezone shift", () => {
    expect(solarDateFromIso("2024-03-20")).toEqual({ year: 1403, month: 1, day: 1 });
    expect(parseSolarDateInput("۱۴۰۳/۱۲/۳۰")).toBe("2025-03-20");
    expect(parseSolarDateInput("١٤٠٤/٠١/٠١")).toBe("2025-03-21");
    expect(formatSolarDateInput("1990-04-15", "fa")).toBe("۱۳۶۹/۰۱/۲۶");
    expect(formatSolarDateInput("1990-04-15", "en")).toBe("1369/01/26");
  });

  it("rejects impossible dates and uses each Persian month's actual length", () => {
    expect(parseSolarDateInput("1404/12/30")).toBeNull();
    expect(isoFromSolarDate({ year: 1404, month: 7, day: 31 })).toBeNull();
    expect(solarDateFromIso("2026-02-31")).toBeNull();
    expect(solarMonthDays({ year: 1403, month: 12 })).toHaveLength(30);
    expect(solarMonthDays({ year: 1404, month: 12 })).toHaveLength(29);
    expect(solarMonthDays({ year: 1405, month: 1 })).toHaveLength(31);
  });

  it("uses Tehran's civil day and starts the week on Saturday", () => {
    expect(tehranToday(new Date("2026-03-20T21:00:00Z"))).toBe("2026-03-21");
    expect(iranWeekday("2026-03-21")).toBe(0);
    expect(iranWeekday("2026-03-27")).toBe(6);
  });
});
