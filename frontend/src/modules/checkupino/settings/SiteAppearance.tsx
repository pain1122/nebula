import { createContext, useContext, useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { checkupinoTransport } from "../api/transport";
import { z } from "../forms";
import { bilingualSourceLocale, normalizeProductLocale } from "../preferences/localization";
import { runtimeConfig } from "../../../core";

const localized = z.object({ en: z.string(), fa: z.string(), ar: z.string().optional() });
export const siteAppearanceLocales = ["en", "fa", "ar"] as const;
export const isSiteColor = (value: string) => /^#[0-9a-f]{6}$/i.test(value);
const optionalColor = z.string().refine((value) => !value || isSiteColor(value));
const uploadedLogoPattern = /^\/api\/site-appearance\/logo\/[a-f0-9]{64}$/;
export const isUploadedSiteLogo = (url: string) => uploadedLogoPattern.test(url);
export const siteLogoSrc = (url: string) =>
  isUploadedSiteLogo(url) ? runtimeConfig.backendOrigin + url : url;
const emptyLocalized = { en: "", fa: "" };
const logoUrl = z.string().refine((value) => !value || /^https:\/\//i.test(value) || isUploadedSiteLogo(value));
export const logoUploads = { logo_url: "logo", logo_dark_url: "logo_dark", icon_url: "icon" } as const;
export type LogoField = keyof typeof logoUploads;
export type LogoFiles = Partial<Record<LogoField, File>>;
export const siteCopyFields = ["login_intro", "patient_welcome", "footer"] as const;
export type SiteCopyField = typeof siteCopyFields[number];
export const siteLocalizedFields = ["name", "slogan", ...siteCopyFields, "notice"] as const;
const appearanceSchema = z.object({
  name: localized,
  slogan: localized,
  logo_url: logoUrl,
  logo_dark_url: logoUrl.default(""),
  icon_url: logoUrl.default(""),
  login_intro: localized.default(emptyLocalized),
  patient_welcome: localized.default(emptyLocalized),
  footer: localized.default(emptyLocalized),
  accent_color: optionalColor,
  secondary_color: optionalColor.default(""),
});
const settingsSchema = appearanceSchema.extend({ notice: localized });
const editableSchema = z.object({
  data: z.object({ settings: settingsSchema, revision: z.string().regex(/^[a-f0-9]{64}$/) }),
});
export type SiteAppearanceSettings = z.infer<typeof settingsSchema>;
type Appearance = z.infer<typeof appearanceSchema>;
const publicAppearanceSchema = z.object({ data: appearanceSchema.extend({ hospital_site: z.boolean(), shared_catalog_mode: z.enum(["separate", "combined"]).optional() }) });
type SiteBootstrap = { appearance: Appearance; hospitalSite: boolean; sharedCatalogMode: "separate" | "combined" | null };
const neutralIcon = "data:,";
const neutralAccent = "#475569";
const neutralSecondary = "#64748B";

const AppearanceContext = createContext<{
  appearance: Appearance | null;
  hospitalSite: boolean;
  sharedCatalogMode: "separate" | "combined" | null;
  setSharedCatalogMode: (value: "separate" | "combined") => void;
  updateAppearance: (value: Appearance) => void;
}>({ appearance: null, hospitalSite: false, sharedCatalogMode: null, setSharedCatalogMode: () => undefined, updateAppearance: () => undefined });

export async function readSiteSettings(signal: AbortSignal) {
  const response = await checkupinoTransport.request<unknown>({
    method: "GET",
    path: "/api/admin/site-appearance",
    signal,
  });
  return editableSchema.parse(response.data).data;
}

export async function saveSiteSettings(settings: SiteAppearanceSettings, revision: string, logos: LogoFiles = {}) {
  const uploading = Object.values(logos).some(Boolean);
  let body: FormData | { settings: SiteAppearanceSettings; revision: string } = { settings, revision };
  if (uploading) {
    body = new FormData();
    for (const field of Object.keys(logoUploads) as LogoField[]) {
      const file = logos[field];
      if (file) body.append(logoUploads[field], file);
    }
    body.append("revision", revision);
    for (const field of siteLocalizedFields) {
      for (const locale of siteAppearanceLocales) {
        if (settings[field][locale] === undefined) continue;
        body.append(`settings[${field}][${locale}]`, settings[field][locale] ?? "");
      }
    }
    for (const field of Object.keys(logoUploads) as LogoField[]) {
      body.append(`settings[${field}]`, settings[field]);
    }
    body.append("settings[accent_color]", settings.accent_color);
    body.append("settings[secondary_color]", settings.secondary_color);
  }
  const response = await checkupinoTransport.request<unknown>({
    method: uploading ? "POST" : "PUT",
    path: uploading ? "/api/admin/site-appearance/logo" : "/api/admin/site-appearance",
    body,
  });
  return editableSchema.parse(response.data).data;
}

function useSiteColor(slot: "accent" | "secondary", color?: string) {
  useLayoutEffect(() => {
    if (!color) return undefined;
    const root = document.documentElement;
    const token = `--site-${slot}`;
    const attribute = `data-site-${slot}`;
    const rgb = [1, 3, 5].map((start) => Number.parseInt(color.slice(start, start + 2), 16));
    const luminance = (channels: number[]) => channels.map((value) => {
      const channel = value / 255;
      return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    }).reduce((sum, channel, index) => sum + channel * [0.2126, 0.7152, 0.0722][index], 0);
    const readable = (background: number[], target: number) => {
      const bg = luminance(background);
      for (let step = 0; step <= 100; step++) {
        const channels = rgb.map((value) => Math.round(value + (target - value) * step / 100));
        const fg = luminance(channels);
        if ((Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05) >= 4.5) return channels;
      }
      return [target, target, target];
    };
    const light = readable([255, 255, 255], 0);
    const dark = readable([32, 36, 40], 255);
    root.setAttribute(attribute, "");
    root.style.setProperty(token, color);
    root.style.setProperty(`${token}-rgb`, rgb.join(","));
    root.style.setProperty(`${token}-text`, luminance(rgb) > 0.179 ? "#000" : "#fff");
    root.style.setProperty(`${token}-readable-light`, light.join(","));
    root.style.setProperty(`${token}-readable-dark`, dark.join(","));
    return () => {
      root.removeAttribute(attribute);
      for (const property of [token, `${token}-rgb`, `${token}-text`, `${token}-readable-light`, `${token}-readable-dark`]) {
        root.style.removeProperty(property);
      }
    };
  }, [slot, color]);
}

function localizedValue(field: { en: string; fa: string; ar?: string } | undefined, locale: ReturnType<typeof normalizeProductLocale>) {
  return field?.[locale] || field?.[bilingualSourceLocale(locale)] || field?.[locale === "fa" ? "en" : "fa"] || "";
}

function parseSiteBootstrap(value: unknown): SiteBootstrap {
  const { hospital_site, shared_catalog_mode, ...appearance } = publicAppearanceSchema.parse(value).data;
  if (hospital_site && !Object.values(appearance.name).some(value => value?.trim())) throw new Error("Missing hospital identity");
  return { appearance, hospitalSite: hospital_site, sharedCatalogMode: shared_catalog_mode ?? null };
}

function embeddedSiteBootstrap(): SiteBootstrap | null {
  const node = document.getElementById("checkupino-site-bootstrap");
  if (!(node instanceof HTMLScriptElement) || node.type !== "application/json" || !node.textContent) return null;
  try { return parseSiteBootstrap(JSON.parse(node.textContent)); } catch { return null; }
}
export function SiteAppearanceProvider({ children }: { children: ReactNode }) {
  const { t, i18n } = useTranslation();
  // The response from this site's owner is authoritative. No hostname guess,
  // cross-tenant cache, or unconfirmed Checkupino fallback renders children.
  const [site, setSite] = useState<SiteBootstrap | null>(embeddedSiteBootstrap);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (site) return undefined;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => { controller.abort(); setFailed(true); }, 30000);
    void checkupinoTransport.request<unknown>({
      method: "GET", path: "/api/site-appearance", signal: controller.signal,
    }).then((response) => {
      if (controller.signal.aborted) return;
      setSite(parseSiteBootstrap(response.data));
    }).catch(() => { if (!controller.signal.aborted) setFailed(true); }).finally(() => window.clearTimeout(timeout));
    return () => { window.clearTimeout(timeout); controller.abort(); };
  }, [attempt, site]);

  const appearance = site?.appearance;
  const hospitalSite = site?.hospitalSite === true;
  const locale = normalizeProductLocale(i18n.resolvedLanguage);
  const brand = localizedValue(appearance?.name, locale) || (hospitalSite ? t("siteAppearance.hospitalFallback") : t("product.brand"));
  // Apply colors and metadata before the first branded paint.
  useSiteColor("accent", appearance?.accent_color || (hospitalSite ? neutralAccent : undefined));
  useSiteColor("secondary", appearance?.secondary_color || (hospitalSite ? neutralSecondary : undefined));
  useLayoutEffect(() => {
    if (!appearance) {
      document.title = t("siteAppearance.bootstrapLoading");
      document.querySelector('link[rel="icon"]')?.setAttribute("href", neutralIcon);
      return;
    }
    const root = document.documentElement;
    const link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    const description = document.querySelector('meta[name="description"]');
    const theme = document.querySelector('meta[name="theme-color"]');
    const previous = { title: document.title, icon: link?.getAttribute("href"), description: description?.getAttribute("content"), theme: theme?.getAttribute("content") };
    const url = appearance.icon_url || appearance.logo_url;
    link?.setAttribute("href", url ? siteLogoSrc(url) : (hospitalSite ? neutralIcon : "/favicon.ico"));
    document.title = brand;
    description?.setAttribute("content", brand);
    theme?.setAttribute("content", appearance.accent_color || (hospitalSite ? neutralAccent : "#000000"));
    root.dataset.siteReady = "true";
    const restore = (element: Element | null, attr: string, value: string | null | undefined) => {
      if (value == null) element?.removeAttribute(attr);
      else element?.setAttribute(attr, value);
    };
    return () => {
      delete root.dataset.siteReady;
      document.title = previous.title;
      restore(link, "href", previous.icon);
      restore(description, "content", previous.description);
      restore(theme, "content", previous.theme);
    };
  }, [appearance, hospitalSite, brand, t]);

  if (!site) return (
    <main className="d-flex flex-column align-items-center justify-content-center min-vh-100 text-body p-4" aria-busy={!failed}>
      {failed ? <>
        <p role="alert">{t("siteAppearance.bootstrapError")}</p>
        <button type="button" className="btn btn-outline-secondary" onClick={() => { setFailed(false); setAttempt(value => value + 1); }}>{t("siteAppearance.bootstrapRetry")}</button>
      </> : <output>{t("siteAppearance.bootstrapLoading")}</output>}
    </main>
  );
  return (
    <AppearanceContext.Provider value={{
      appearance: site.appearance,
      hospitalSite: site.hospitalSite,
      sharedCatalogMode: site.sharedCatalogMode,
      setSharedCatalogMode: value => setSite(current => current ? { ...current, sharedCatalogMode: value } : current),
      updateAppearance: value => setSite(current => current ? { ...current, appearance: value } : current),
    }}>
      {children}
    </AppearanceContext.Provider>
  );
}
export const useSiteAppearance = () => useContext(AppearanceContext);

export function useSiteBrand() {
  const { appearance, hospitalSite } = useSiteAppearance();
  const { t, i18n } = useTranslation();
  const locale = normalizeProductLocale(i18n.resolvedLanguage);
  const local = (field?: { en: string; fa: string; ar?: string }) => localizedValue(field, locale);
  const defaultName = t("product.brand");
  const brand = local(appearance?.name) || (hospitalSite ? t("siteAppearance.hospitalFallback") : defaultName);
  const text = (value: string) => value.split(defaultName).join(brand);
  return { brand, text, slogan: local(appearance?.slogan), copy: (field: SiteCopyField) => local(appearance?.[field]) };
}
export function SiteLogo({ fallback, height, compact = false, dark = false }: {
  fallback: string;
  height: number;
  compact?: boolean;
  dark?: boolean;
}) {
  const { appearance, hospitalSite } = useSiteAppearance();
  const { brand } = useSiteBrand();
  const [failedUrl, setFailedUrl] = useState("");
  const url = (compact ? appearance?.icon_url : dark ? appearance?.logo_dark_url : "") || appearance?.logo_url;
  if (hospitalSite && (!url || url === failedUrl)) return <span data-site-logo-fallback="" aria-label={brand} className="d-inline-block text-body fw-semibold text-break" style={{ maxWidth: compact ? height : Math.max(144, height * 4) }}>{compact ? brand.charAt(0) : brand}</span>;
  return <img
    src={url && url !== failedUrl ? siteLogoSrc(url) : fallback}
    alt={brand}
    height={height}
    style={url && url !== failedUrl ? { width: "auto", maxWidth: compact ? height : Math.max(144, height * 4), objectFit: "contain" } : undefined}
    referrerPolicy="no-referrer"
    onError={url && url !== failedUrl ? () => setFailedUrl(url) : undefined}
  />;
}

export function SiteSlogan() {
  const { appearance } = useSiteAppearance();
  const { t } = useTranslation();
  const { brand, slogan, text } = useSiteBrand();
  return <>
    {!appearance?.logo_url && (appearance?.name.en || appearance?.name.fa || appearance?.name.ar) && <strong className="d-block mb-1">{brand}</strong>}
    {slogan || text(t("product.auth.logoTagline"))}
  </>;
}

export function SiteNotice() {
  const { appearance } = useSiteAppearance();
  const { t, i18n } = useTranslation();
  const locale = normalizeProductLocale(i18n.resolvedLanguage);
  const [notice, setNotice] = useState<z.infer<typeof localized> | null>(null);
  useEffect(() => {
    if (appearance === null) return undefined;
    const controller = new AbortController();
    void checkupinoTransport.request<unknown>({
      method: "GET", path: "/api/my/site-notice", signal: controller.signal,
    }).then((response) => {
      if (!controller.signal.aborted) {
        setNotice(z.object({ data: localized }).parse(response.data).data);
      }
    }).catch(() => undefined);
    return () => controller.abort();
  }, [appearance]);
  const source = locale === "ar" && notice?.ar ? "ar" : locale === "ar" && !notice?.en ? "fa" : bilingualSourceLocale(locale);
  return notice?.[source] ? (
    <section className="card">
      <div className="card-body">
        <h2 className="card-title">{t("siteAppearance.notice")}</h2>
        <p lang={source} dir={source === "en" ? "ltr" : "rtl"} className="mb-0 text-break" style={{ whiteSpace: "pre-wrap" }}>{notice[source]}</p>
      </div>
    </section>
  ) : null;
}
