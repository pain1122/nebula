import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { changeProductLanguage } from "../../../i18n";
import { SiteAppearanceProvider, SiteLogo, SiteSlogan, useSiteBrand, saveSiteSettings } from "./SiteAppearance";

const transport = vi.hoisted(() => ({ request: vi.fn<(r:{method:string;path:string;body?:unknown})=>Promise<unknown>>() }));
vi.mock("../api/transport", () => ({ checkupinoTransport: transport }));

const settings = {
  name: { en: "Hospital A", fa: "بیمارستان الف" },
  slogan: { en: "Care for everyone", fa: "مراقبت برای همه" },
  notice: { en: "", fa: "" },
  login_intro: { en: "Hospital A login", fa: "ورود بیمارستان الف" },
  patient_welcome: { en: "Patient welcome", fa: "" },
  footer: { en: "Hospital A footer", fa: "" },
  logo_url: "https://example.test/day.png",
  logo_dark_url: "https://example.test/night.png",
  icon_url: "https://example.test/icon.png",
  accent_color: "#315F83",
  secondary_color: "#2BA698",
};

function Probe() {
  const { brand, text, copy } = useSiteBrand();
  return <><span>{brand}</span><span>{text("Sign in to your Checkupino account.")}</span><span>{copy("login_intro")}</span>
    <SiteSlogan /><SiteLogo fallback="/day.png" height={54} />
    <SiteLogo fallback="/night.png" height={54} dark /><SiteLogo fallback="/icon.png" height={22} compact /></>;
}

describe("tenant site appearance", () => {
  it("uses configured text, logo variants, colors and favicon on the same origin", async () => {
    await changeProductLanguage("en");
    const link = document.createElement("link");
    link.rel = "icon"; link.href = "/favicon.ico"; document.head.append(link);
    const { notice: _notice, ...publicSettings } = settings;
    transport.request.mockResolvedValueOnce({ data: { data: { ...publicSettings, hospital_site: true } } });
    const view = render(<SiteAppearanceProvider><Probe /></SiteAppearanceProvider>);
    expect(await screen.findByText("Hospital A login")).toBeInTheDocument();
    expect(screen.getByText("Sign in to your Hospital A account.")).toBeInTheDocument();
    expect(screen.getByText("Care for everyone")).toBeInTheDocument();
    expect(screen.getAllByRole("img", { name: "Hospital A" }).map((node) => node.getAttribute("src"))).toEqual([
      settings.logo_url, settings.logo_dark_url, settings.icon_url,
    ]);
    await waitFor(() => expect(link.href).toBe(settings.icon_url));
    expect(document.documentElement.style.getPropertyValue("--site-accent")).toBe(settings.accent_color);
    view.unmount();
    expect(document.documentElement.style.getPropertyValue("--site-accent")).toBe("");
    expect(link.getAttribute("href")).toBe("data:,");
    link.remove();
  });

  it("reads configured Arabic text and preserves the legacy fallback", async () => {
    await changeProductLanguage("ar");
    transport.request.mockResolvedValueOnce({data:{data:{...settings,name:{...settings.name,ar:"Arabic hospital"},login_intro:{...settings.login_intro,ar:"Arabic intro"},hospital_site:true}}});
    const view=render(<SiteAppearanceProvider><Probe /></SiteAppearanceProvider>);
    expect(await screen.findByText("Arabic intro")).toBeInTheDocument();
    expect(screen.getAllByRole("img",{name:"Arabic hospital"})).toHaveLength(3);
    expect(screen.getByText("Care for everyone")).toBeInTheDocument();
    view.unmount();
    await changeProductLanguage("en");
  });
  it("does not mount branded children during a delayed cold start, and applies identity before paint", async () => {
    await changeProductLanguage("en");
    let resolve!: (value: unknown) => void;
    transport.request.mockReturnValueOnce(new Promise(value => { resolve = value; }));
    const view = render(<SiteAppearanceProvider><Probe /></SiteAppearanceProvider>);
    expect(screen.getByRole("status")).toHaveTextContent("Loading site");
    expect(screen.queryByText(/Checkupino account/)).toBeNull();
    expect(screen.queryByRole("img")).toBeNull();
    expect(document.documentElement.dataset.siteReady).toBeUndefined();
    await act(async () => resolve({ data: { data: { ...settings, hospital_site: true } } }));
    expect(screen.getByText("Hospital A login")).toBeInTheDocument();
    expect(document.documentElement.dataset.siteReady).toBe("true");
    expect(document.documentElement.style.getPropertyValue("--site-accent")).toBe(settings.accent_color);
    expect(document.title).toBe("Hospital A");
    view.unmount();
  });

  it("fails closed when owner identity is unavailable or missing, and retries without default branding", async () => {
    await changeProductLanguage("en");
    transport.request.mockRejectedValueOnce(new Error("offline"));
    const view = render(<SiteAppearanceProvider><Probe /></SiteAppearanceProvider>);
    expect(await screen.findByRole("alert")).toHaveTextContent("The site settings could not be loaded");
    expect(screen.queryByRole("img")).toBeNull();
    transport.request.mockResolvedValueOnce({ data: { data: settings } });
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.queryByText(/Checkupino account/)).toBeNull();
    transport.request.mockResolvedValueOnce({ data: { data: { ...settings, hospital_site: true } } });
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Hospital A login")).toBeInTheDocument();
    view.unmount();
  });

  it("uses neutral hospital colors and text, never Checkupino assets, when a hospital logo is absent or fails", async () => {
    await changeProductLanguage("en");
    transport.request.mockResolvedValueOnce({ data: { data: { ...settings, hospital_site: true, logo_url: "", logo_dark_url: "", icon_url: "", accent_color: "", secondary_color: "" } } });
    const view = render(<SiteAppearanceProvider><Probe /></SiteAppearanceProvider>);
    expect(await screen.findByText("Hospital A login")).toBeInTheDocument();
    expect(view.container.querySelectorAll("[data-site-logo-fallback]")).toHaveLength(3);
    expect(document.documentElement.style.getPropertyValue("--site-accent")).toBe("#475569");
    view.unmount();
    transport.request.mockResolvedValueOnce({ data: { data: { ...settings, hospital_site: true } } });
    const second = render(<SiteAppearanceProvider><Probe /></SiteAppearanceProvider>);
    expect(await screen.findByText("Hospital A login")).toBeInTheDocument();
    fireEvent.error(screen.getAllByRole("img", { name: "Hospital A" })[0]);
    expect(second.container.querySelector("[data-site-logo-fallback]")).toBeInTheDocument();
    expect(second.container.querySelector('img[src="/day.png"]')).toBeNull();
    second.unmount();
  });

  it("permits the main-site defaults only after the owner explicitly identifies itself as the main site", async () => {
    await changeProductLanguage("en");
    transport.request.mockResolvedValueOnce({ data: { data: { ...settings, name: { en: "", fa: "" }, logo_url: "", logo_dark_url: "", icon_url: "", accent_color: "", secondary_color: "", hospital_site: false } } });
    const view=render(<SiteAppearanceProvider><Probe /></SiteAppearanceProvider>);
    expect(await screen.findByText("Sign in to your Checkupino account.")).toBeInTheDocument();
    expect(view.container.querySelector('img[src="/day.png"]')).not.toBeNull();
    view.unmount();
  });
  it("uses the server-owned embedded appearance synchronously without another appearance request", async () => {
    await changeProductLanguage("en");
    const script=document.createElement("script"); script.type="application/json"; script.id="checkupino-site-bootstrap";
    script.textContent=JSON.stringify({data:{...settings,hospital_site:true}}); document.head.append(script);
    const view=render(<SiteAppearanceProvider><Probe /></SiteAppearanceProvider>);
    expect(screen.getByText("Hospital A login")).toBeInTheDocument();
    expect(screen.queryByRole("status")).toBeNull();
    expect(document.documentElement.style.getPropertyValue("--site-accent")).toBe(settings.accent_color);
    expect(transport.request).not.toHaveBeenCalled();
    view.unmount();script.remove();
  });

  it("rejects malformed embedded data and falls back to the neutral owner lookup", async () => {
    await changeProductLanguage("en");
    const script=document.createElement("script"); script.type="application/json"; script.id="checkupino-site-bootstrap";
    script.textContent=JSON.stringify({data:settings});document.head.append(script);
    let resolve!: (value:unknown)=>void;transport.request.mockReturnValueOnce(new Promise(r=>{resolve=r;}));
    const view=render(<SiteAppearanceProvider><Probe /></SiteAppearanceProvider>);
    expect(screen.getByRole("status")).toHaveTextContent("Loading site");
    expect(screen.queryByRole("img")).toBeNull();
    await act(async()=>resolve({data:{data:{...settings,hospital_site:true}}}));
    expect(screen.getByText("Hospital A login")).toBeInTheDocument();
    expect(transport.request).toHaveBeenCalledTimes(1);
    view.unmount();script.remove();
  });
  it("uploads each logo slot with the current revision and bilingual copy", async () => {
    const revision = "a".repeat(64);
    transport.request.mockResolvedValueOnce({ data: { data: { settings, revision } } });
    await saveSiteSettings(settings, revision, {
      logo_dark_url: new File(["logo"], "dark.png", { type: "image/png" }),
      icon_url: new File(["icon"], "icon.png", { type: "image/png" }),
    });
    const req = transport.request.mock.calls.at(-1)?.[0];
    if (!req) throw new Error("missing request");
    expect(req.method).toBe("POST");
    expect((req.body as FormData).get("revision")).toBe(revision);
    expect((req.body as FormData).get("logo_dark")).toBeInstanceOf(File);
    expect((req.body as FormData).get("icon")).toBeInstanceOf(File);
    expect((req.body as FormData).get("settings[login_intro][en]")).toBe("Hospital A login");
  });
});