import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TransportRequest, TransportResponse } from "../core";
import en from "../locales/en.json";
import fa from "../locales/fa.json";
import ar from "../locales/ar.json";
import SmsTemplates from "../pages/Administration/SmsTemplates";
import { adaptSmsTemplateSnapshot, parsePatternDraft } from "../modules/checkupino/settings/smsTemplates";

const { execute, auth, site } = vi.hoisted(() => ({
  execute: vi.fn<(request: TransportRequest) => Promise<TransportResponse<unknown>>>(),
  auth: { userProfile: { id: 1, roles: ["admin"] } },
  site: { hospitalSite: true },
}));
vi.mock("../modules/checkupino/api/transport", async original => ({
  ...(await original<typeof import("../modules/checkupino/api/transport")>()),
  checkupinoTransport: { request: execute },
}));
vi.mock("../Layouts/ShellAuthContext", () => ({ useShellAuth: () => auth }));
vi.mock("../Components/Hooks/UserHooks", () => ({ useProfile: () => ({ userProfile: auth.userProfile }) }));
vi.mock("../modules/checkupino/settings/SiteAppearance", () => ({ useSiteAppearance: () => site }));
vi.mock("../modules/checkupino/auth/authority", () => ({
  adminAuthAuthority: {
    getSnapshot: () => ({ identity: auth.userProfile }),
    subscribe: () => () => {},
  },
}));
const wire = (id: number | null, source = "site", revision = "a") => ({
  success: true, data: { patterns: [{ purpose: "patient_otp", pattern_id: id, source }], revision: revision.repeat(64) },
});
const reply = (data: unknown) => ({ data, status: 200, headers: {} });
const writes = () => execute.mock.calls.map(([r]) => r).filter(r => r.method === "PUT");
async function page(locale: "en" | "fa" | "ar" = "en") {
  const instance = Object.assign(createInstance(), {
    reportNamespaces: { addUsedNamespaces: () => {}, getUsedNamespaces: () => [] },
  });
  await instance.use(initReactI18next).init({ lng: locale, keySeparator: false, interpolation: { escapeValue: false },
    resources: { en: { translation: en }, fa: { translation: fa }, ar: { translation: ar } } });
  render(<I18nextProvider i18n={instance}><MemoryRouter><SmsTemplates /></MemoryRouter></I18nextProvider>);
}
beforeEach(() => {
  auth.userProfile.roles = ["admin"]; site.hospitalSite = true; execute.mockReset();
});
describe("owned SMS template settings", () => {
  it("validates strict wire and localized integer input without accepting text", () => {
    expect(parsePatternDraft("")).toBeNull();
    expect(parsePatternDraft("۱۲۳")).toBe(123);
    expect(parsePatternDraft("١٢٣")).toBe(123);
    expect(parsePatternDraft("2147483647")).toBe(2147483647);
    for (const invalid of ["0", "2147483648", "12.3", "01", "1e3", "-1", "abc"]) expect(parsePatternDraft(invalid)).toBeUndefined();
    expect(() => adaptSmsTemplateSnapshot(wire(1,"legacy_environment"), true)).toThrow("SMS template contract rejected.");
    expect(() => adaptSmsTemplateSnapshot(wire(0), true)).toThrow(/Too small/);
    expect(() => adaptSmsTemplateSnapshot(wire(123,"unset"), true)).toThrow("SMS template contract rejected.");
    expect(adaptSmsTemplateSnapshot(wire(630106,"legacy_environment"), false).patterns[0].pattern_id).toBe(630106);
  });
  it("uses the normal reviewed write, verifies revision, and sends the exact integer or explicit null only", async () => {
    let current = wire(null,"unset");
    execute.mockImplementation(async r => {
      if (r.method === "GET") return reply(current);
      const body = r.body as { patterns: { pattern_id: number | null }[] };
      current = wire(body.patterns[0].pattern_id, "site", "b");
      return reply(current);
    });
    await page();
    const label = en["smsTemplates.patient_otp"];
    const input = await screen.findByLabelText(label);
    fireEvent.change(input, { target: { value: "2147483648" } });
    expect(screen.getByRole("button", { name: en["generalSettings.save"] })).toBeDisabled();
    fireEvent.change(input, { target: { value: "76543" } });
    await userEvent.click(screen.getByRole("button", { name: en["generalSettings.save"] }));
    const dialog = screen.getByRole("dialog");
    const confirm = within(dialog).getByRole("button", { name: en["adminManage.confirm"] });
    expect(confirm).toBeDisabled();
    await userEvent.click(within(dialog).getByLabelText(en["smsTemplates.confirm"]));
    await userEvent.click(confirm);
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toMatchObject({ path: "/api/admin/sms-templates", body: {
      revision: "a".repeat(64), patterns: [{ purpose: "patient_otp", pattern_id: 76543 }], confirmed: true,
    }});
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(screen.getByLabelText(label)).toHaveValue("76543"));
    fireEvent.change(screen.getByLabelText(label), { target: { value: "" } });
    await userEvent.click(screen.getByRole("button", { name: en["generalSettings.save"] }));
    const clearDialog = screen.getByRole("dialog");
    await userEvent.click(within(clearDialog).getByLabelText(en["smsTemplates.confirm"]));
    await userEvent.click(within(clearDialog).getByRole("button", { name: en["adminManage.confirm"] }));
    await waitFor(() => expect(writes()).toHaveLength(2));
    expect(writes()[1]?.body).toMatchObject({ patterns: [{ purpose: "patient_otp", pattern_id: null }] });
  });
  it("does not fetch settings for a main ordinary admin", async () => {
    site.hospitalSite = false;
    await page();
    expect(screen.getByRole("alert")).toHaveTextContent(en["smsTemplates.unavailable"]);
    expect(execute).not.toHaveBeenCalled();
  });
  it.each(["fa","ar"] as const)("shows the actual localized field in %s", async locale => {
    execute.mockResolvedValue(reply(wire(null,"unset")));
    await page(locale);
    expect(await screen.findByLabelText((locale === "fa" ? fa : ar)["smsTemplates.patient_otp"])).toBeInTheDocument();
    expect(writes()).toHaveLength(0);
  });
});
