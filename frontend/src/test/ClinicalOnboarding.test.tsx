import { configureStore } from "@reduxjs/toolkit";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import type { TransportRequest, TransportResponse } from "../core";
import en from "../locales/en.json";
import fa from "../locales/fa.json";
import DoctorCreate, { PatientCreate } from "../pages/Users/ClinicalAccountCreate";
import { HospitalCreate } from "../pages/Administration/Hospitals";
import DoctorLocationEditor from "../pages/Users/DoctorLocationEditor";
import PatientIntake from "../pages/Questionnaire/PatientIntake";
import { TransportError, classifyWireFailure } from "../modules/checkupino/api/wire";
import { clinicalRequest, hospitalList } from "../modules/checkupino/profiles/onboarding";
import { checkupinoApi } from "../modules/checkupino/query/api";

const { execute, listeners, actor } = vi.hoisted(() => ({
  execute: vi.fn<(r: TransportRequest) => Promise<TransportResponse<unknown>>>(),
  listeners: new Set<() => void>(),
  actor: { id: 2, status: "authenticated" },
}));
vi.mock("../modules/checkupino/api/transport", async (original) => ({
  ...(await original<typeof import("../modules/checkupino/api/transport")>()),
  checkupinoTransport: { request: execute },
}));
vi.mock("../modules/checkupino/auth/authority", () => ({
  adminAuthAuthority: {
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => ({ status: actor.status, identity: { id: actor.id } }),
  },
}));
vi.mock("../Layouts/ShellAuthContext", () => ({
  useShellAuth: () => ({
    capabilities: { manageMarketplaceUsers: true, manageAdminIdentities: false },
  }),
}));
const publicId = "01m4hfgan168p6q5ftp528285f";
const revision = "a".repeat(64);
const hospital = {
  public_id: publicId,
  name: "Synthetic clinic",
  slug: "synthetic-clinic",
  timezone: "Asia/Tehran",
  country_code: null,
  province: null,
  city: "Synthetic city",
  address: null,
  contact_phone: null,
  contact_email: null,
  website_url: null,
  profile: null,
  is_active: true,
  archived: false,
};
const practice = {
  owner_id: 4,
  revision,
  verified: true,
  professional: {
    specialty_ids: [1],
    primary_specialty_id: 1,
    experience_years: 4,
    fee: 500000,
    bio: "",
  },
  specialty_options: [{ id: 1, name: "Synthetic specialty" }],
  workplaces: [],
};
const reply = (data: unknown): TransportResponse<unknown> => ({
  status: 200,
  headers: {},
  data: { data },
});
const context = {
  revision,
  specialties: [{ id: 1, name: "Synthetic specialty" }],
  verification_on_create: true,
};
const accounts = "/api/admin/clinical-accounts";
const defaultIntakePath = accounts + "/health-intakes/default";
const label = (text: string) => ({ en: text, fa: text });
const assessmentForm = {
  public_id: "01m4hfgan168p6q5ftp528285e",
  title: "Test Erfan health assessment",
  version: 1,
  definition: {
    version: 1,
    sections: [
      {
        key: "history",
        label: label("History"),
        questions: [
          { key: "full_name", label: label("Assessment full name"), type: "text", required: true },
          {
            key: "q05",
            label: label("Chronic conditions"),
            type: "multiple",
            required: false,
            choices: [
              { key: "heart_failure", label: label("Heart failure") },
              { key: "asthma", label: label("Asthma") },
            ],
          },
          {
            key: "q07",
            label: label("Do you use tobacco?"),
            type: "single",
            required: true,
            choices: [{ key: "daily", label: label("Daily tobacco use") }],
          },
        ],
      },
      {
        key: "details",
        label: label("Tobacco details"),
        when: { question: "q07", choices: ["daily"] },
        questions: [
          {
            key: "tobacco_products",
            label: label("Which products?"),
            type: "multiple",
            required: true,
            choices: [{ key: "cigarette", label: label("Cigarettes") }],
          },
        ],
      },
    ],
  },
};
const patientCredentials = {
  email: "synthetic@example.test",
  password: "vazosi-bemuta-civano-1934",
  access_url: "http://localhost:3000/panel/patient-access#" + "a".repeat(64),
};
const receipt = (accountRole: "doctor" | "patient") => ({
  user: {
    id: 10,
    public_id: publicId,
    role: accountRole,
    email: null,
    phone: null,
    NID: null,
    birth_date: null,
  },
  ...(accountRole === "patient" ? { credentials: patientCredentials } : {}),
});
async function page(element: ReactNode, lang = "en", path = "/") {
  const i18n = Object.assign(createInstance(), {
    reportNamespaces: { addUsedNamespaces: () => {}, getUsedNamespaces: () => [] },
  });
  await i18n.use(initReactI18next).init({
    lng: lang,
    keySeparator: false,
    resources: { en: { translation: en }, fa: { translation: fa } },
    interpolation: { escapeValue: false },
  });
  return render(
    <MemoryRouter initialEntries={[path]}>
      <I18nextProvider i18n={i18n}>{element}</I18nextProvider>
    </MemoryRouter>,
  );
}
beforeEach(() => {
  execute.mockReset();
  listeners.clear();
  sessionStorage.clear();
  actor.id = 2;
  actor.status = "authenticated";
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());
const enter = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const accountFields = (copy = en, doctor = false) => {
  for (const [key, value] of Object.entries({
    first_name: "Synthetic",
    last_name: "Person",
    email: "synthetic@example.test",
    phone: "09000000123",
    birth_date: "1368/10/11",
    NID: "1234567890",
  }))
    enter(copy[("onboarding.field." + key) as keyof typeof copy], value);
  if (doctor) {
    enter(copy["onboarding.field.password"], "cedar lantern valley compass");
    enter(copy["onboarding.field.password_confirmation"], "cedar lantern valley compass");
  }
  expect(screen.queryByLabelText(copy["adminManage.reason"])).toBeNull();
  fireEvent.click(screen.getByRole("checkbox", { name: copy["doctorPractice.confirm"] }));
};

const waitForAccountFields = (copy = en) =>
  waitFor(() => expect(screen.getByLabelText(copy["onboarding.field.first_name"])).toBeEnabled());

describe("approved clinical onboarding", () => {
  it.each(["en", "fa"] as const)(
    "prefills and updates the same patient in the %s onboarding form",
    async (language) => {
      const copy = language === "fa" ? fa : en;
      const path = `${accounts}/${publicId}/registration`;
      let registration = {
        patient_id: publicId,
        active: true,
        revision,
        access_url: null as string | null,
        can_issue_access_link: false,
        fields: {
          first_name: "Synthetic",
          last_name: "Person",
          email: "synthetic@example.test",
          phone: null as string | null,
          birth_date: "1990-01-01",
          NID: "1234567890",
          patient_status: "free",
        },
      };
      execute.mockImplementation(async (request) => {
        if (request.path !== path) throw new Error("Unexpected registration request");
        if (request.method === "PUT") {
          registration = {
            ...registration,
            revision: "b".repeat(64),
            can_issue_access_link: true,
            fields: { ...registration.fields, phone: "09000000123", email: "edited@example.test" },
          };
        }
        return reply(registration);
      });
      await page(<PatientCreate />, language, `/patients/new?edit=${publicId}`);
      await waitForAccountFields(copy);
      expect(
        screen.getByRole("heading", { level: 1, name: copy["onboarding.editPatient"] }),
      ).toBeVisible();
      expect(screen.getByLabelText(copy["onboarding.field.email"])).toHaveValue(
        "synthetic@example.test",
      );
      expect(screen.getByLabelText(copy["onboarding.field.phone"])).toHaveValue("");
      expect(screen.getByLabelText(copy["onboarding.field.NID"])).toHaveValue("1234567890");
      expect(screen.getByRole("button", { name: copy["articleAssignments.choose"] })).toBeVisible();
      enter(copy["onboarding.field.email"], "edited@example.test");
      enter(copy["onboarding.field.phone"], "09000000123");
      fireEvent.click(screen.getByRole("checkbox", { name: copy["doctorPractice.confirm"] }));
      fireEvent.click(screen.getByRole("button", { name: copy["users.save"] }));
      expect(await screen.findByText(copy["users.saved"])).toBeVisible();
      await waitForAccountFields(copy);
      expect(screen.getByLabelText(copy["onboarding.field.email"])).toHaveValue(
        "edited@example.test",
      );
      expect(
        screen.queryByRole("dialog", { name: copy["onboarding.patientAdded"] }),
      ).not.toBeInTheDocument();
      expect(execute.mock.calls.map(([request]) => request.path)).toEqual([path, path, path, path]);
      expect(execute.mock.calls.find(([request]) => request.method === "PUT")?.[0].body).toEqual({
        email: "edited@example.test",
        phone: "09000000123",
        confirmed: true,
        expected_revision: revision,
      });
    },
  );

  it("creates a link for older patients on demand and copies it from above the edit form", async () => {
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, "writeText");
    execute.mockImplementation(async (request) => {
      if (request.method === "POST") {
        expect(request.path).toBe(`${accounts}/${publicId}/access-link`);
        return reply({ patient_id: publicId, access_url: patientCredentials.access_url });
      }
      return reply({
        patient_id: publicId,
        active: true,
        revision,
        access_url: null,
        can_issue_access_link: true,
        fields: {
          first_name: "Synthetic",
          last_name: "Person",
          email: "synthetic@example.test",
          phone: "09000000123",
          birth_date: "1990-01-01",
          NID: "1234567890",
          patient_status: "free",
        },
      });
    });
    await page(<PatientCreate />, "en", `/patients/new?edit=${publicId}`);
    const box = await screen.findByRole("region", { name: en["onboarding.patientAccessLink"] });
    const name = screen.getByLabelText(en["onboarding.field.first_name"]);
    expect(box.compareDocumentPosition(name) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(execute.mock.calls.every(([request]) => request.method === "GET")).toBe(true);
    await user.click(within(box).getByRole("button", { name: en["onboarding.createAccessLink"] }));
    expect(await within(box).findByRole("textbox")).toHaveValue(patientCredentials.access_url);
    await user.click(within(box).getByRole("button", { name: en["onboarding.copyAccessLink"] }));
    expect(writeText).toHaveBeenCalledWith(patientCredentials.access_url);
    expect(await within(box).findByRole("status")).toHaveTextContent(
      en["onboarding.accessLinkCopied"],
    );
  });

  it("saves the article choices and resets the patient form for another account", async () => {
    const article = {
      id: publicId,
      title: "Synthetic reading",
      content_language: "en",
      assigned: false,
    };
    let submitted = false;
    const refreshedContext = { ...context, revision: "b".repeat(64) };
    execute.mockImplementation(async (request) => {
      if (request.path === accounts + "/article-options") {
        return {
          status: 200,
          headers: {},
          data: {
            success: true,
            data: [article],
            meta: { pagination: { current_page: 1, last_page: 1, per_page: 12, total: 1 } },
          },
        };
      }
      if (request.path === defaultIntakePath) return reply({ assessment: null });
      if (request.method === "GET") return reply(submitted ? refreshedContext : context);
      submitted = true;
      return reply(receipt("patient"));
    });
    const store = configureStore({
      reducer: { [checkupinoApi.reducerPath]: checkupinoApi.reducer },
      middleware: (getDefaultMiddleware) => getDefaultMiddleware().concat(checkupinoApi.middleware),
    });
    await page(
      <Provider store={store}>
        <PatientCreate />
      </Provider>,
    );
    await waitForAccountFields();
    accountFields();
    fireEvent.click(screen.getByRole("button", { name: en["articleAssignments.choose"] }));
    const dialog = within(
      await screen.findByRole("dialog", { name: en["articleAssignments.choose"] }),
    );
    fireEvent.click(await dialog.findByRole("button", { name: en["articleAssignments.add"] }));
    expect(dialog.getByText(en["articleAssignments.selected"])).toBeVisible();
    fireEvent.click(dialog.getByText(en["medical.close"], { selector: "button" }));
    expect(screen.getByText(article.title)).toBeVisible();
    expect(execute.mock.calls.every(([request]) => request.method === "GET")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: en["users.create"] }));
    const confirmation = within(
      await screen.findByRole("dialog", { name: en["onboarding.patientAdded"] }),
    );
    expect(
      execute.mock.calls.find(([request]) => request.method === "POST")?.[0].body,
    ).toMatchObject({ role: "patient", article_ids: [article.id] });
    expect(window.scrollTo).toHaveBeenCalledWith({ top: 0 });
    fireEvent.click(confirmation.getByText(en["adminManage.close"], { selector: "button" }));
    await waitForAccountFields();
    for (const key of ["first_name", "last_name", "email", "phone", "birth_date", "NID"] as const)
      expect(screen.getByLabelText(en[`onboarding.field.${key}`])).toHaveValue("");
    expect(screen.getByRole("checkbox", { name: en["doctorPractice.confirm"] })).not.toBeChecked();
    expect(screen.queryByText(article.title)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: en["users.create"] })).toBeDisabled();

    accountFields();
    enter(en["onboarding.field.email"], "another-patient@example.test");
    fireEvent.click(screen.getByRole("button", { name: en["users.create"] }));
    await screen.findByRole("dialog", { name: en["onboarding.patientAdded"] });
    const secondWrite = execute.mock.calls.filter(([request]) => request.method === "POST").at(1);
    expect(secondWrite?.[0].body).toMatchObject({ expected_revision: refreshedContext.revision });
    expect(secondWrite?.[0].body).not.toHaveProperty("article_ids");
  });

  it("passes search and paging through the transport query contract rather than the plain path", async () => {
    execute.mockResolvedValue(reply({ hospitals: [hospital], page: 2, last_page: 2, total: 21 }));
    await clinicalRequest(
      "GET",
      "/api/admin/hospitals?q=Synthetic%20city&page=2",
      hospitalList,
      new AbortController().signal,
    );
    expect(execute.mock.calls[0]?.[0]).toMatchObject({
      path: "/api/admin/hospitals",
      query: { q: "Synthetic city", page: "2" },
    });
  });
  it.each(["en", "fa"])(
    "creates a fixed-role patient without password fields and shows credentials once in %s",
    async (lang) => {
      execute.mockImplementation(async (r) => {
        if (r.path === defaultIntakePath) return reply({ assessment: assessmentForm });
        return reply(r.method === "GET" ? context : receipt("patient"));
      });
      await page(<PatientCreate />, lang);
      const copy = lang === "fa" ? fa : en;
      await waitForAccountFields(copy);
      await screen.findByRole("heading", {
        name: assessmentForm.title,
        description: copy["intake.optional"],
      });
      expect(screen.getByRole("radio", { name: "Daily tobacco use" })).toBeVisible();
      expect(screen.queryByLabelText("Assessment full name")).toBeNull();
      expect(screen.queryByRole("button", { name: copy["intake.open"] })).toBeNull();
      expect(screen.queryByLabelText(copy["onboarding.field.password"])).toBeNull();
      expect(screen.queryByLabelText(copy["onboarding.field.password_confirmation"])).toBeNull();
      accountFields(copy);
      fireEvent.click(screen.getByRole("button", { name: copy["users.create"] }));
      const dialog = await screen.findByRole("dialog", { name: copy["onboarding.patientAdded"] });
      expect(within(dialog).getByText(patientCredentials.email)).toBeVisible();
      expect(within(dialog).getByText(patientCredentials.password)).toBeVisible();
      expect(within(dialog).getByText(patientCredentials.access_url)).toBeVisible();
      const body = execute.mock.calls.find(([r]) => r.method === "POST")?.[0].body;
      expect(body).toMatchObject({
        role: "patient",
        birth_date: "1990-01-01",
        expected_revision: revision,
        confirmed: true,
      });
      expect(body).not.toHaveProperty("verified");
      expect(body).not.toHaveProperty("accountRole");
      expect(body).not.toHaveProperty("password");
      expect(body).not.toHaveProperty("password_confirmation");
      expect(body).not.toHaveProperty("assessment");
      expect(execute.mock.calls.some(([r]) => r.path === "/api/auth/confirm-password")).toBe(false);
      fireEvent.keyDown(dialog, { key: "Escape" });
      expect(screen.queryByText(patientCredentials.password)).toBeNull();
      expect(screen.queryByText(patientCredentials.access_url)).toBeNull();
      expect(sessionStorage.length).toBe(0);
    },
  );
  it.each([
    ["operator", "en"],
    ["operator", "fa"],
    ["patient", "en"],
    ["patient", "fa"],
  ] as const)(
    "lets the %s complete a conditional intake and read the results in %s",
    async (role, language) => {
      const copy = language === "fa" ? fa : en;
      const operator = role === "operator";
      const path = "/api/my/health-intakes";
      const resultPath = operator ? accounts + "/" + publicId + "/health-intakes" : path;
      const intakeId = assessmentForm.public_id;
      const submissionId = "01m4hfgan168p6q5ftp528285d";
      const versionId = "01m4hfgan168p6q5ftp528285c";
      const articleId = "01m4hfgan168p6q5ftp528285b";
      const title = "Synthetic education for reported tobacco use";
      const tobacco = { en: "Current daily use", fa: "مصرف فعلی روزانه" };
      const educationTopic = { en: "Nutrition", fa: "تغذیه" };
      const educationResponse = { en: "Prefer not to answer", fa: "تمایلی به پاسخ ندارم" };
      const guidance = [
        {
          question_key: "q05",
          choice_key: "heart_failure",
          message: { en: "Heart failure guidance", fa: "راهنمای نارسایی قلبی" },
        },
        {
          question_key: "q05",
          choice_key: "asthma",
          message: { en: "Asthma guidance", fa: "راهنمای آسم" },
        },
        {
          question_key: "q07",
          choice_key: "daily",
          message: { en: "Daily tobacco use guidance", fa: "راهنمای مصرف روزانه دخانیات" },
        },
        {
          question_key: "tobacco_products",
          choice_key: "cigarette",
          message: { en: "Cigarette history guidance", fa: "راهنمای سابقه مصرف سیگار" },
        },
      ];
      const saved = { public_id: submissionId, version: 1, submitted_at: "2026-12-06T12:00:00Z" };
      execute.mockImplementation(async (request) => {
        if (request.path === accounts + "/create-context") return reply(context);
        if (request.path === accounts && request.method === "POST")
          return reply({ ...receipt("patient"), assessment: saved });
        if (request.path === defaultIntakePath) return reply({ assessment: assessmentForm });
        if (request.path === path + "/" + intakeId && request.method === "GET") {
          return reply({
            ...assessmentForm,
            latest: null,
            prefill: { full_name: "Synthetic Person" },
          });
        }
        if (request.path === path + "/" + intakeId && request.method === "POST") {
          return reply(saved);
        }
        if (request.path === resultPath + "/submissions/" + submissionId + "/advice") {
          return reply({
            needs: operator ? [educationTopic] : [],
            health_promotion: {
              source: operator ? "onboarding_operator" : "patient",
              readiness: { en: "Yes, on my own", fa: "بله، خودم پاسخ می‌دهم" },
              age_years: 36,
              height_cm: 175,
              weight_kg: operator ? 70 : null,
              bmi: operator ? 22.86 : null,
              reported_factors: [
                {
                  key: "q07",
                  question: { en: "Do you use tobacco?", fa: "آیا دخانیات مصرف می‌کنید؟" },
                  answers: [tobacco],
                },
              ],
              education_response: operator ? null : educationResponse,
              guidance,
            },
            suggestions: {
              state: "matched",
              items: [
                {
                  article: {
                    id: articleId,
                    version_id: versionId,
                    title,
                    summary: "Synthetic educational reading",
                    content_language: "en",
                    fallback_used: false,
                    categories: [],
                    tags: [],
                    thumbnail: null,
                  },
                  explanation: "Synthetic explanation for the reported answer.",
                  explanation_language: "en",
                  rule_id: "01m4hfgan168p6q5ftp528285a",
                },
              ],
            },
          });
        }
        throw new Error("Unmapped intake request: " + request.path);
      });

      if (operator) {
        await page(<PatientCreate />, language);
        await waitForAccountFields(copy);
        accountFields(copy);
      } else {
        await page(<PatientIntake intakeId={intakeId} />, language);
      }

      fireEvent.click(
        await screen.findByRole("checkbox", {
          name: copy[operator ? "intake.operatorConsent" : "intake.consent"],
        }),
      );
      fireEvent.click(screen.getByRole("checkbox", { name: "Heart failure" }));
      fireEvent.click(screen.getByRole("checkbox", { name: "Asthma" }));
      fireEvent.click(screen.getByRole("radio", { name: "Daily tobacco use" }));
      if (!operator) fireEvent.click(screen.getByRole("button", { name: copy["booking.next"] }));
      fireEvent.click(screen.getByRole("checkbox", { name: "Cigarettes" }));
      expect(execute.mock.calls.some(([request]) => request.method === "POST")).toBe(false);
      fireEvent.click(
        screen.getByRole("button", { name: copy[operator ? "users.create" : "intake.submit"] }),
      );
      if (operator) {
        const dialog = await screen.findByRole("dialog", { name: copy["onboarding.patientAdded"] });
        fireEvent.keyDown(dialog, { key: "Escape" });
        expect(
          screen.getByRole("checkbox", { name: copy["intake.operatorConsent"] }),
        ).not.toBeChecked();
        expect(screen.getByRole("checkbox", { name: "Heart failure" })).not.toBeChecked();
      }
      expect(await screen.findByRole("link", { name: title })).toHaveAttribute(
        "href",
        (operator ? "/articles/" : "/my/articles/") + articleId,
      );
      expect(
        screen.queryByRole("heading", {
          name: language === "fa" ? "مطالب پیشنهادی" : "Suggested reading",
        }),
      ).toBeNull();
      const nextSteps = within(screen.getByRole("region", { name: copy["intake.guidance"] }));
      const [preview] = nextSteps.getAllByRole("list", { hidden: true });
      expect(within(preview).getAllByRole("listitem")).toHaveLength(3);
      expect(nextSteps.getByText(guidance[0].message[language])).toBeVisible();
      expect(nextSteps.getByText(guidance[1].message[language])).toBeVisible();
      const remaining = nextSteps.getByText(guidance[3].message[language]);
      expect(remaining).not.toBeVisible();
      fireEvent.click(nextSteps.getByText(copy["intake.moreGuidance"]));
      expect(remaining).toBeVisible();
      const summary = within(screen.getByRole("region", { name: copy["intake.healthPromotion"] }));
      expect(summary.getByText(tobacco[language])).toBeInTheDocument();
      expect(summary.getByText(language === "fa" ? "۳۶" : "36")).toBeInTheDocument();
      expect(
        summary.getByText(copy[operator ? "intake.sourceOperator" : "intake.sourcePatient"]),
      ).toBeInTheDocument();
      expect(summary.queryAllByText(language === "fa" ? "۲۲٫۸۶" : "22.86")).toHaveLength(
        operator ? 1 : 0,
      );
      expect(summary.queryAllByText(copy["intake.notRecorded"])).toHaveLength(operator ? 0 : 2);
      expect(
        screen.getByText((operator ? educationTopic : educationResponse)[language]),
      ).toBeInTheDocument();
      const body = execute.mock.calls.find(
        ([r]) => r.method === "POST" && r.path === (operator ? accounts : path + "/" + intakeId),
      )?.[0].body as { assessment?: unknown } | undefined;
      expect(operator ? body?.assessment : body).toMatchObject({
        version: 1,
        consent: true,
        answers: {
          full_name: "Synthetic Person",
          q05: ["heart_failure", "asthma"],
          q07: "daily",
          tobacco_products: ["cigarette"],
        },
      });
    },
  );
  it("keeps partial answers until the operator clears them and saves only the patient", async () => {
    execute.mockImplementation(async (r) => {
      if (r.path === defaultIntakePath) return reply({ assessment: assessmentForm });
      return reply(r.method === "GET" ? context : receipt("patient"));
    });
    await page(<PatientCreate />);
    await waitForAccountFields();
    accountFields();
    fireEvent.click(await screen.findByRole("radio", { name: "Daily tobacco use" }));
    const create = screen.getByRole("button", { name: en["users.create"] });
    fireEvent.click(create);
    expect(await screen.findByRole("alert")).toHaveTextContent(en["intake.onboardingIncomplete"]);
    expect(execute.mock.calls.some(([request]) => request.method === "POST")).toBe(false);
    expect(screen.getByRole("radio", { name: "Daily tobacco use" })).toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: en["intake.clearAnswers"] }));
    expect(screen.getByRole("radio", { name: "Daily tobacco use" })).not.toBeChecked();
    expect(screen.getByLabelText(en["onboarding.field.first_name"])).toHaveValue("Synthetic");
    fireEvent.click(create);
    await screen.findByRole("dialog", { name: en["onboarding.patientAdded"] });
    expect(execute.mock.calls.find(([r]) => r.method === "POST")?.[0].body).not.toHaveProperty(
      "assessment",
    );
  });
  it("requires an explicit verification choice and active specialty for a new doctor", async () => {
    execute.mockImplementation(async (r) =>
      reply(r.method === "GET" ? context : receipt("doctor")),
    );
    await page(<DoctorCreate />);
    await screen.findByRole("option", { name: "Synthetic specialty" });
    expect(screen.getByRole("checkbox", { name: en["onboarding.verifyDoctor"] })).not.toBeChecked();
    accountFields(en, true);
    enter(en["doctorPractice.primary"], "1");
    enter(en["onboarding.field.fee"], "650000");
    fireEvent.click(screen.getByRole("checkbox", { name: en["onboarding.verifyDoctor"] }));
    expect(screen.getByRole("button", { name: en["users.create"] })).toBeDisabled();
    enter(en["adminManage.reason"], "Synthetic verification reason");
    fireEvent.click(screen.getByRole("button", { name: en["users.create"] }));
    await screen.findByText(en["users.saved"]);
    expect(execute.mock.calls.find(([r]) => r.method === "POST")?.[0].body).toMatchObject({
      role: "doctor",
      specialty_id: 1,
      fee: 650000,
      verified: true,
    });
  });
  it("does not dispatch a stale account form and requires explicit fresh context", async () => {
    let reads = 0;
    execute.mockImplementation(async (r) => {
      if (r.path === defaultIntakePath) return reply({ assessment: null });
      return reply({ ...context, revision: ++reads === 1 ? revision : "b".repeat(64) });
    });
    await page(<PatientCreate />);
    await waitFor(() =>
      expect(screen.getByLabelText(en["onboarding.field.first_name"])).toBeEnabled(),
    );
    accountFields();
    fireEvent.click(screen.getByRole("button", { name: en["users.create"] }));
    await screen.findByText(en["onboarding.uncertain"]);
    expect(execute.mock.calls.every(([r]) => r.method === "GET")).toBe(true);
  });
  it("keeps uncertain delivery marked without automatically repeating a credential write", async () => {
    execute.mockImplementation(async (r) => {
      if (r.method === "POST") throw new TransportError(classifyWireFailure({ status: 503 }));
      if (r.path === defaultIntakePath) return reply({ assessment: null });
      return reply(context);
    });
    await page(<PatientCreate />);
    await waitFor(() =>
      expect(screen.getByLabelText(en["onboarding.field.first_name"])).toBeEnabled(),
    );
    accountFields();
    fireEvent.click(screen.getByRole("button", { name: en["users.create"] }));
    await screen.findByText(en["onboarding.uncertain"]);
    expect(execute.mock.calls.filter(([r]) => r.method === "POST")).toHaveLength(1);
    expect(sessionStorage.getItem("checkupino.clinical.pending.v1.2.account-patient")).toBe("1");
    expect(
      sessionStorage.getItem("checkupino.clinical.pending.v1.2.account-patient"),
    ).not.toContain("cedar");
  });
  it("keeps doctor password confirmation and cancels without replay or loss of the form", async () => {
    execute.mockImplementation(async (r) => {
      if (r.method === "POST") throw new TransportError(classifyWireFailure({ status: 423 }));
      return reply(context);
    });
    await page(<DoctorCreate />);
    await screen.findByRole("option", { name: "Synthetic specialty" });
    accountFields(en, true);
    enter(en["doctorPractice.primary"], "1");
    fireEvent.click(screen.getByRole("button", { name: en["users.create"] }));
    await screen.findByLabelText(/Current password/);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(execute.mock.calls.filter(([r]) => r.method === "POST")).toHaveLength(1);
    expect(screen.getByLabelText(en["onboarding.field.first_name"])).toHaveValue("Synthetic");
    await waitFor(() => expect(sessionStorage.length).toBe(0));
  });
  it.each(["en", "fa"])(
    "creates an organizational hospital with no price field in %s",
    async (lang) => {
      execute.mockImplementation(async (r) =>
        reply(r.method === "GET" ? { revision } : { hospital }),
      );
      await page(<HospitalCreate />, lang);
      const copy = lang === "fa" ? fa : en;
      await screen.findByLabelText(copy["onboarding.field.name"]);
      enter(copy["onboarding.field.name"], "Synthetic clinic");
      enter(copy["onboarding.field.slug"], "synthetic-clinic");
      expect(screen.queryByLabelText(copy["adminManage.reason"])).toBeNull();
      expect(screen.queryByLabelText(copy["onboarding.field.timezone"])).toBeNull();
      expect(screen.queryByLabelText(copy["onboarding.field.country_code"])).toBeNull();
      fireEvent.click(screen.getByRole("checkbox", { name: copy["doctorPractice.confirm"] }));
      fireEvent.click(screen.getByRole("button", { name: copy["users.save"] }));
      await screen.findByText(copy["users.saved"]);
      expect(execute.mock.calls.find(([r]) => r.method === "POST")?.[0].body).toMatchObject({
        name: "Synthetic clinic",
        timezone: "Asia/Tehran",
        country_code: "IR",
        confirmed: true,
      });
      expect(execute.mock.calls.find(([r]) => r.method === "POST")?.[0].body).not.toHaveProperty(
        "price",
      );
    },
  );
  it("adds only the current doctor's selected location and explicitly priced services", async () => {
    actor.id = 4;
    execute.mockImplementation(async (r) => {
      if (r.path.startsWith("/api/doctor/location-options"))
        return reply({
          owner_id: 4,
          revision,
          default_price: 500000,
          hospitals: [
            {
              public_id: publicId,
              name: "Synthetic clinic",
              city: null,
              address: null,
              timezone: "Asia/Tehran",
              revision,
            },
          ],
          page: 1,
          last_page: 1,
          services: [{ id: 7, title: "Synthetic service", currency: "IRR" }],
        });
      return reply(r.method === "POST" ? { ...practice, revision: "b".repeat(64) } : practice);
    });
    const saved = vi.fn<() => void>();
    await page(
      <DoctorLocationEditor
        practice={practice}
        workplaceId={0}
        onClose={() => {}}
        onSaved={saved}
        onRefresh={() => {}}
      />,
    );
    await screen.findByRole("option", { name: "Synthetic clinic" });
    enter(en["booking.workplace"], publicId);
    fireEvent.click(screen.getByRole("checkbox", { name: "Synthetic service" }));
    enter(en["onboarding.servicePrice"], "650000");
    expect(screen.queryByLabelText(en["adminManage.reason"])).toBeNull();
    fireEvent.click(screen.getByRole("checkbox", { name: en["doctorPractice.confirm"] }));
    fireEvent.click(screen.getByRole("button", { name: en["users.save"] }));
    await waitFor(() => expect(saved).toHaveBeenCalledOnce());
    const request = execute.mock.calls.find(([r]) => r.method === "POST")?.[0];
    expect(request?.path).toBe("/api/doctor/locations");
    expect(request?.body).toEqual({
      hospital_public_id: publicId,
      hospital_revision: revision,
      expected_revision: revision,
      services: [{ id: 7, price: 650000, currency: "IRR" }],
      confirmed: true,
    });
  });
  it("aborts a pending context read on account invalidation before credential dispatch", async () => {
    let reads = 0;
    execute.mockImplementation(async (r) => {
      if (r.path === defaultIntakePath) return reply({ assessment: null });
      if (++reads === 1) return reply(context);
      return new Promise((_, reject) =>
        r.signal?.addEventListener("abort", () =>
          reject(new DOMException("aborted", "AbortError")),
        ),
      );
    });
    await page(<PatientCreate />);
    await waitFor(() =>
      expect(screen.getByLabelText(en["onboarding.field.first_name"])).toBeEnabled(),
    );
    accountFields();
    fireEvent.click(screen.getByRole("button", { name: en["users.create"] }));
    await waitFor(() => expect(reads).toBe(2));
    actor.status = "guest";
    for (const listener of listeners) listener();
    expect(execute.mock.calls.some(([r]) => r.method === "POST")).toBe(false);
    const contextReads = execute.mock.calls.filter(
      ([r]) => r.path === accounts + "/create-context",
    );
    expect(contextReads[1]?.[0].signal?.aborted).toBe(true);
  });
});
