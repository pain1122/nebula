import { PRODUCT_TIME_ZONE, normalizeNumericInput, type ProductLocale } from "./localization";

export interface SolarDate {
  readonly year: number;
  readonly month: number;
  readonly day: number;
}

export type SolarMonth = Omit<SolarDate, "day">;

const millisecondsPerDay = 86_400_000;
const locales = {
  ar: "ar-EG-u-ca-persian-nu-arab",
  en: "en-US-u-ca-persian-nu-latn",
  fa: "fa-IR-u-ca-persian-nu-arabext",
};
const numericCalendar = new Intl.DateTimeFormat(locales.en, {
  timeZone: "UTC",
  year: "numeric",
  month: "numeric",
  day: "numeric",
});

function parseIsoDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? date : null;
}

function dateParts(formatter: Intl.DateTimeFormat, date: Date): SolarDate {
  const parts = formatter.formatToParts(date);
  const part = (type: "year" | "month" | "day") =>
    Number(parts.find((item) => item.type === type)?.value);
  return { year: part("year"), month: part("month"), day: part("day") };
}

export function solarDateFromIso(value: string): SolarDate | null {
  const date = parseIsoDate(value);
  return date ? dateParts(numericCalendar, date) : null;
}

const dateOrder = ({ year, month, day }: SolarDate) => (year * 100 + month) * 100 + day;

export function isoFromSolarDate(date: SolarDate): string | null {
  const { year, month, day } = date;
  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    !Number.isInteger(day) ||
    year < 1 ||
    year > 9378 ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31
  ) {
    return null;
  }

  // A Solar Hijri year spans parts of two Gregorian years. Compare civil days in UTC.
  let first = Date.UTC(year + 621, 0, 1) / millisecondsPerDay;
  let last = Date.UTC(year + 623, 0, 1) / millisecondsPerDay - 1;
  const wanted = dateOrder(date);
  while (first <= last) {
    const midpoint = Math.floor((first + last) / 2);
    const candidate = new Date(midpoint * millisecondsPerDay);
    const actual = dateOrder(dateParts(numericCalendar, candidate));
    if (actual === wanted) {
      const iso = candidate.toISOString().split("T")[0];
      return parseIsoDate(iso) ? iso : null;
    }
    if (actual < wanted) first = midpoint + 1;
    else last = midpoint - 1;
  }
  return null;
}

export function parseSolarDateInput(value: string): string | null {
  const match = /^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/.exec(normalizeNumericInput(value).trim());
  if (!match) return null;
  const [, year, month, day] = match;
  return isoFromSolarDate({ year: Number(year), month: Number(month), day: Number(day) });
}

const digits = { fa: "۰۱۲۳۴۵۶۷۸۹", ar: "٠١٢٣٤٥٦٧٨٩" };
export function solarDigits(value: string | number, locale: ProductLocale): string {
  const text = String(value);
  return locale !== "en" ? text.replace(/\d/g, (digit) => digits[locale][Number(digit)]) : text;
}

export function formatSolarDateInput(value: string, locale: ProductLocale): string {
  const parts = solarDateFromIso(value);
  if (!parts) return "";
  const { year, month, day } = parts;
  return solarDigits(
    [
      String(year).padStart(4, "0"),
      String(month).padStart(2, "0"),
      String(day).padStart(2, "0"),
    ].join("/"),
    locale,
  );
}

function tehranSolarClock(locale: ProductLocale) {
  return new Intl.DateTimeFormat(locales[locale], {
    timeZone: PRODUCT_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZoneName: "short",
  });
}

const solarClocks = { ar: tehranSolarClock("ar"), en: tehranSolarClock("en"), fa: tehranSolarClock("fa") };

export function formatSolarTimestamp(value: string, locale: ProductLocale): string {
  return solarClocks[locale].format(new Date(value));
}

const tehranDate = new Intl.DateTimeFormat("en-US-u-ca-gregory-nu-latn", {
  timeZone: PRODUCT_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function tehranToday(now = new Date()): string {
  const { year, month, day } = dateParts(tehranDate, now);
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function addIsoDays(value: string, days: number): string {
  const date = parseIsoDate(value);
  if (!date) return "";
  return new Date(date.getTime() + days * millisecondsPerDay).toISOString().split("T")[0];
}

export function shiftSolarMonth({ year, month }: SolarMonth, increment: number): SolarMonth {
  const index = year * 12 + month - 1 + increment;
  return { year: Math.floor(index / 12), month: (((index % 12) + 12) % 12) + 1 };
}

export function iranWeekday(value: string): number {
  const date = parseIsoDate(value);
  return date ? (date.getUTCDay() + 1) % 7 : 0;
}

export function solarMonthDays(month: SolarMonth): readonly string[] {
  const first = isoFromSolarDate({ ...month, day: 1 });
  if (!first) return [];
  const days = [first];
  for (let offset = 1; offset < 31; offset++) {
    const day = addIsoDays(first, offset);
    if (solarDateFromIso(day)?.month !== month.month) break;
    days.push(day);
  }
  return days;
}

export function solarMonthNames(locale: ProductLocale): readonly string[] {
  const formatter = new Intl.DateTimeFormat(locales[locale], { month: "long", timeZone: "UTC" });
  return Array.from({ length: 12 }, (_, index) =>
    formatter.format(new Date(Date.UTC(2024, index + 2, 25))),
  );
}

const solarDateLabels = {
  ar: new Intl.DateTimeFormat(locales.ar, { dateStyle: "full", timeZone: "UTC" }),
  en: new Intl.DateTimeFormat(locales.en, { dateStyle: "full", timeZone: "UTC" }),
  fa: new Intl.DateTimeFormat(locales.fa, { dateStyle: "full", timeZone: "UTC" }),
};

export function solarDateLabel(value: string, locale: ProductLocale): string {
  const date = parseIsoDate(value);
  return date ? solarDateLabels[locale].format(date) : "";
}

export function iranWeekdays(locale: ProductLocale): readonly string[] {
  const formatter = new Intl.DateTimeFormat(locales[locale], {
    weekday: locale !== "en" ? "narrow" : "short",
    timeZone: "UTC",
  });
  return Array.from({ length: 7 }, (_, index) =>
    formatter.format(new Date(Date.UTC(2024, 2, 23 + index))),
  );
}
