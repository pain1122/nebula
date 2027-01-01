import { describe, expect, it } from "vitest";

import {
  createDevelopmentManifest,
  defineDevtoolModule,
  manifestRouteHref,
  visibleManifestNavigation,
  visibleManifestRoutes,
} from "../core";
import { createProductAdminMenuItems, productMenuLinkActive } from "../panel/menu";
import { adminProductRegistry } from "../panel/registry";

const guest = { authenticated: false, roles: [] } as const;
const admin = { authenticated: true, roles: ["admin"] } as const;
const rootAdmin = { authenticated: true, roles: ["root-admin"] } as const;

it("offers hospital admins appearance settings without platform controls", () => {
  const nav = createProductAdminMenuItems(admin, true).flatMap((item) => [
    item,
    ...(item.subItems ?? []),
  ]);
  expect(nav.find((item) => item.id === "hospital-site-appearance")?.link).toBe(
    "/settings/site-appearance",
  );
  expect(nav.some((item) => item.id === "admin-general-settings")).toBe(false);
  expect(nav.some((item) => item.id === "hospitals" || item.link === "/hospitals")).toBe(false);
  expect(nav.some((item) => item.id === "patients")).toBe(true);
  const leaves = (actor: typeof rootAdmin | typeof admin, hospital = false) =>
    createProductAdminMenuItems(actor, hospital).flatMap((item) => [
      item,
      ...(item.subItems ?? []),
    ]);
  expect(leaves(admin).some((item) => item.id === "hospital-site-appearance")).toBe(false);
  expect(leaves(rootAdmin).find((item) => item.id === "hospital-site-appearance")?.link).toBe(
    "/settings/site-appearance",
  );
  expect(leaves(rootAdmin, true).some((item) => item.id === "hospital-site-appearance")).toBe(
    false,
  );
  expect(leaves(rootAdmin, true).some((item) => item.link === "/hospitals")).toBe(false);
  expect(leaves(admin, true).some((item) => item.link === "/settings/sms-templates")).toBe(true);
  expect(leaves(rootAdmin).some((item) => item.link === "/settings/sms-templates")).toBe(true);
  expect(leaves(admin).some((item) => item.link === "/settings/sms-templates")).toBe(false);
  expect(leaves(rootAdmin, true).some((item) => item.link === "/settings/sms-templates")).toBe(
    false,
  );
  expect(leaves(admin).some((item) => item.link === "/hospitals")).toBe(true);
  expect(leaves(rootAdmin).some((item) => item.link === "/hospitals")).toBe(true);
});
const educationKeys = [
  "pedu",
  "followup",
  "discharge",
  "age-and-gender",
  "selfcare",
  "human-body",
  "health-calendar",
  "additional-topics",
];

describe("Checkupino product registry", () => {
  it("shows both creation links in the staff questionnaire group", () => {
    const create = "/questionnaires/0";
    const intake = create + "?type=intake";
    for (const actor of [admin, rootAdmin]) {
      const group = createProductAdminMenuItems(actor).find(
        (item) => item.id === "product-questionnaires",
      );
      expect(group?.subItems?.map((item) => item.link)).toEqual([
        "/questionnaires",
        create,
        intake,
        "/questionnaire-submissions",
      ]);
    }
    for (const actor of [
      guest,
      { authenticated: true, roles: ["doctor"] },
      { authenticated: true, roles: ["patient"] },
    ]) {
      expect(
        createProductAdminMenuItems(actor).some((item) =>
          item.subItems?.some((child) => child.link === create || child.link === intake),
        ),
      ).toBe(false);
    }
    expect(productMenuLinkActive(intake, create, "?type=intake")).toBe(true);
    expect(productMenuLinkActive(create, create, "?type=intake")).toBe(false);
    expect(productMenuLinkActive("/questionnaires", create, "?type=intake")).toBe(false);
    expect(productMenuLinkActive(intake, create, "")).toBe(false);
    expect(productMenuLinkActive(create, create, "")).toBe(true);
    expect(productMenuLinkActive("/questionnaires", create, "")).toBe(false);
  });

  it("groups the main Education sections and Additional topics for patients", () => {
    const patient = { authenticated: true, roles: ["patient"] };
    const group = createProductAdminMenuItems(patient).find(
      (item) => item.id === "product-education",
    );
    expect(group?.label).toBe("education.title");
    expect(group?.subItems?.map((item) => item.link)).toEqual(
      educationKeys.map((key) => `/my/education/${key}`),
    );
    for (const actor of [guest, { authenticated: true, roles: ["doctor"] }]) {
      expect(
        visibleManifestRoutes(adminProductRegistry, actor).some((route) =>
          route.path.startsWith("my/education/"),
        ),
      ).toBe(false);
      expect(
        createProductAdminMenuItems(actor).some((item) => item.id === "product-education"),
      ).toBe(false);
    }
    expect(
      productMenuLinkActive(
        "/my/education/selfcare",
        "/my/education/articles/example",
        "?section=selfcare",
      ),
    ).toBe(true);
    expect(
      productMenuLinkActive("/my/articles", "/my/education/articles/example", "?section=selfcare"),
    ).toBe(false);
  });

  it("permits patient and staff published article routes but not guests or doctors", () => {
    const patient = { authenticated: true, roles: ["patient"] };
    const paths = visibleManifestRoutes(adminProductRegistry, patient).map((route) => route.path);
    expect(paths).toContain("my/articles");
    expect(paths).toContain("my/articles/:articleId");
    for (const actor of [guest, { authenticated: true, roles: ["doctor"] }]) {
      expect(
        visibleManifestRoutes(adminProductRegistry, actor).map((route) => route.path),
      ).not.toContain("my/articles");
    }
    for (const actor of [admin, rootAdmin]) {
      expect(visibleManifestRoutes(adminProductRegistry, actor).map((route) => route.path)).toEqual(
        expect.arrayContaining(["my/articles", "my/articles/:articleId"]),
      );
    }
    expect(JSON.stringify(createProductAdminMenuItems(patient))).toContain("patient-articles");
  });
  it("owns one canonical record for each approved neutral navigable entry", () => {
    expect(
      adminProductRegistry.routes.map(({ id, moduleId, path, titleKey }) => ({
        id,
        moduleId,
        path,
        titleKey,
      })),
    ).toEqual([
      {
        id: "recommendations.rules",
        moduleId: "checkupino",
        path: "recommendation-rules",
        titleKey: "recommendationRules.title",
      },
      {
        id: "recommendations.create",
        moduleId: "checkupino",
        path: "recommendation-rules/new",
        titleKey: "recommendationRules.new",
      },
      {
        id: "recommendations.detail",
        moduleId: "checkupino",
        path: "recommendation-rules/:ruleId",
        titleKey: "recommendationRules.title",
      },
      ...[
        ["articles", "articles"],
        ["article-create", "articles/new"],
        ["article-detail", "articles/:articleId"],
        ["article-taxonomies", "article-taxonomies"],
        ["medical-requests", "medical-requests"],
        ["medical-detail", "medical-requests/:requestId"],
        ["questionnaires", "questionnaires"],
        ["questionnaire-detail", "questionnaires/:questionnaireId"],
        ["questionnaire-submissions", "questionnaire-submissions"],
        ["submission-detail", "questionnaire-submissions/:submissionId"],
        ["doctors", "doctors"],
        ["patients", "patients"],
        ["doctor-create", "doctors/new"],
        ["patient-create", "patients/new"],
        ["hospitals", "hospitals"],
        ["hospital-create", "hospitals/new"],
        ["hospital-detail", "hospitals/:hospitalId"],
        ["schedule-index-redirect", "schedules/workplaces"],
        ["activity", "activity"],
        ["schedules", "schedules"],
        ["payments", "payments"],
        ["payment-detail", "payments/:paymentId"],
        ["schedule-detail", "schedules/workplaces/:workplaceId"],
        ["specialties", "specialties"],
        ["specialty-detail", "specialties/:specialtyId"],
        ["checkups", "checkups"],
        ["checkup-detail", "checkups/:checkupId"],
        ["checkup-categories", "checkup-categories"],
        ["category-detail", "checkup-categories/:categoryId"],
      ].map(([id, path]) => ({
        id: `admin.${id}`,
        moduleId: "checkupino",
        path,
        titleKey: `adminManage.${id}`,
      })),
      {
        id: "auth.login",
        moduleId: "checkupino",
        path: "login",
        titleKey: "routes.auth.login",
      },
      {
        id: "auth.register",
        moduleId: "checkupino",
        path: "register",
        titleKey: "product.register.title",
      },
      {
        id: "auth.patient-access",
        moduleId: "checkupino",
        path: "patient-access",
        titleKey: "product.auth.patientAccess.title",
      },
      {
        id: "admin.home",
        moduleId: "checkupino",
        path: "",
        titleKey: "routes.admin.home",
      },
      {
        id: "admin.users",
        moduleId: "checkupino",
        path: "users",
        titleKey: "users.staff",
      },
      {
        id: "user.profile",
        moduleId: "checkupino",
        path: "profile",
        titleKey: "profileOverview.title",
      },
      {
        id: "admin.support-profile",
        moduleId: "checkupino",
        path: "users/:userId",
        titleKey: "profileOverview.support",
      },
      {
        id: "admin.reservations",
        moduleId: "checkupino",
        path: "reservations",
        titleKey: "adminReservations.title",
      },
      {
        id: "admin.reservation-detail",
        moduleId: "checkupino",
        path: "reservations/:reservationId",
        titleKey: "adminReservations.detailTitle",
      },
      {
        id: "admin.upload-limits",
        moduleId: "checkupino",
        path: "upload-limits",
        titleKey: "uploads.title",
      },
      {
        id: "admin.general-settings",
        moduleId: "checkupino",
        path: "settings/general",
        titleKey: "generalSettings.title",
      },
      {
        id: "admin.site-appearance",
        moduleId: "checkupino",
        path: "settings/site-appearance",
        titleKey: "siteAppearance.title",
      },
      {
        id: "admin.sms-templates",
        moduleId: "checkupino",
        path: "settings/sms-templates",
        titleKey: "smsTemplates.title",
      },
      { id: "patient.booking", moduleId: "checkupino", path: "book", titleKey: "booking.title" },
      {
        id: "patient.articles",
        moduleId: "checkupino",
        path: "my/articles",
        titleKey: "patientArticles.title",
      },
      {
        id: "patient.article-detail",
        moduleId: "checkupino",
        path: "my/articles/:articleId",
        titleKey: "patientArticles.article",
      },
      ...educationKeys.map((key) => ({
        id: `patient.education.${key}`,
        moduleId: "checkupino",
        path: `my/education/${key}`,
        titleKey: `education.sections.${key}`,
      })),
      {
        id: "patient.education-article",
        moduleId: "checkupino",
        path: "my/education/articles/:articleId",
        titleKey: "education.title",
      },
      {
        id: "patient.reservations",
        moduleId: "checkupino",
        path: "my/reservations",
        titleKey: "booking.myReservations",
      },
      {
        id: "patient.questionnaire",
        moduleId: "checkupino",
        path: "my/questionnaire",
        titleKey: "questionnaire.title",
      },
      {
        id: "doctor.reservations",
        moduleId: "checkupino",
        path: "doctor/reservations",
        titleKey: "booking.doctorReservations",
      },
      {
        id: "patient.medical",
        moduleId: "checkupino",
        path: "my/reservations/:reservationId/medical",
        titleKey: "medical.title",
      },
      {
        id: "doctor.medical",
        moduleId: "checkupino",
        path: "doctor/reservations/:reservationId/medical",
        titleKey: "medical.title",
      },
    ]);
    expect(
      [...adminProductRegistry.navigation].sort((left, right) => left.id.localeCompare(right.id)),
    ).toMatchObject(
      [
        {
          id: "recommendation-rules",
          moduleId: "checkupino",
          routeId: "recommendations.rules",
          section: "product",
        },
        ...[
          "articles",
          "article-create",
          "article-taxonomies",
          "medical-requests",
          "questionnaires",
          "questionnaire-submissions",
          "doctors",
          "patients",
          "hospitals",
          "activity",
          "checkups",
          "checkup-categories",
          "specialties",
          "schedules",
          "payments",
        ].map((id) => ({
          id,
          moduleId: "checkupino",
          routeId: `admin.${id}`,
          section: "product",
        })),
        {
          id: "admin-home",
          moduleId: "checkupino",
          routeId: "admin.home",
          section: "product",
        },
        {
          id: "admin-users",
          moduleId: "checkupino",
          routeId: "admin.users",
          section: "product",
        },
        {
          id: "admin-reservations",
          moduleId: "checkupino",
          routeId: "admin.reservations",
          section: "product",
        },
        {
          id: "admin-upload-limits",
          moduleId: "checkupino",
          routeId: "admin.upload-limits",
          section: "product",
        },
        {
          id: "admin-general-settings",
          moduleId: "checkupino",
          routeId: "admin.general-settings",
          section: "product",
        },
        {
          id: "system-extension-slot",
          inert: true,
          moduleId: "checkupino",
          section: "system",
        },
        {
          id: "patient-booking",
          moduleId: "checkupino",
          routeId: "patient.booking",
          section: "product",
        },
        {
          id: "patient-articles",
          moduleId: "checkupino",
          routeId: "patient.articles",
          section: "product",
        },
        ...educationKeys.map((key) => ({
          id: `patient-education-${key}`,
          moduleId: "checkupino",
          routeId: `patient.education.${key}`,
          section: "product",
        })),
        {
          id: "patient-reservations",
          moduleId: "checkupino",
          routeId: "patient.reservations",
          section: "product",
        },
        {
          id: "patient-questionnaire",
          moduleId: "checkupino",
          routeId: "patient.questionnaire",
          section: "product",
        },
        {
          id: "doctor-reservations",
          moduleId: "checkupino",
          routeId: "doctor.reservations",
          section: "product",
        },
      ].sort((left, right) => left.id.localeCompare(right.id)),
    );
  });

  it("derives guest, admin, and root visibility from route access once", () => {
    expect(visibleManifestRoutes(adminProductRegistry, guest).map((route) => route.id)).toEqual([
      "auth.login",
      "auth.register",
      "auth.patient-access",
    ]);
    expect(visibleManifestRoutes(adminProductRegistry, admin).map((route) => route.id)).toEqual([
      "admin.articles",
      "admin.article-create",
      "admin.article-detail",
      "admin.article-taxonomies",
      "admin.medical-requests",
      "admin.medical-detail",
      "admin.questionnaires",
      "admin.questionnaire-detail",
      "admin.questionnaire-submissions",
      "admin.submission-detail",
      "admin.doctors",
      "admin.patients",
      "admin.doctor-create",
      "admin.patient-create",
      "admin.hospitals",
      "admin.hospital-create",
      "admin.hospital-detail",
      "admin.schedule-index-redirect",
      "admin.activity",
      "admin.schedules",
      "admin.payments",
      "admin.payment-detail",
      "admin.schedule-detail",
      "admin.specialties",
      "admin.specialty-detail",
      "admin.checkups",
      "admin.checkup-detail",
      "admin.checkup-categories",
      "admin.category-detail",
      "admin.home",
      "user.profile",
      "admin.support-profile",
      "admin.reservations",
      "admin.reservation-detail",
      "admin.site-appearance",
      "admin.sms-templates",
      "patient.articles",
      "patient.article-detail",
    ]);
    expect(visibleManifestNavigation(adminProductRegistry, admin).map((item) => item.id)).toEqual([
      "admin-home",
      "admin-reservations",
      "medical-requests",
      "questionnaires",
      "questionnaire-submissions",
      "doctors",
      "patients",
      "hospitals",
      "activity",
      "checkups",
      "checkup-categories",
      "specialties",
      "schedules",
      "payments",
      "articles",
      "patient-articles",
      "article-create",
      "article-taxonomies",
    ]);
    expect(
      visibleManifestNavigation(adminProductRegistry, rootAdmin).map((item) => item.id),
    ).toEqual([
      "admin-home",
      "admin-reservations",
      "medical-requests",
      "questionnaires",
      "questionnaire-submissions",
      "doctors",
      "patients",
      "admin-users",
      "hospitals",
      "activity",
      "checkups",
      "checkup-categories",
      "specialties",
      "schedules",
      "payments",
      "articles",
      "patient-articles",
      "article-create",
      "article-taxonomies",
      "recommendation-rules",
      "admin-general-settings",
      "admin-upload-limits",
      "system-extension-slot",
    ]);
    expect(visibleManifestNavigation(adminProductRegistry, guest)).toEqual([]);
  });

  it("groups visible product records without widening role access", () => {
    expect(createProductAdminMenuItems(guest)).toEqual([]);
    const leaves = (actor: Parameters<typeof createProductAdminMenuItems>[0]) =>
      createProductAdminMenuItems(actor).flatMap(
        (item) => item.subItems ?? (item.link ? [item] : []),
      );
    expect(leaves(admin).map((item) => item.link)).toEqual([
      "/",
      "/reservations",
      "/schedules",
      "/medical-requests",
      "/questionnaires",
      "/questionnaires/0",
      "/questionnaires/0?type=intake",
      "/questionnaire-submissions",
      "/doctors",
      "/patients",
      "/hospitals",
      "/activity",
      "/checkups",
      "/checkup-categories",
      "/specialties",
      "/payments",
      "/articles",
      "/articles/new",
      "/article-taxonomies",
      "/my/articles",
    ]);
    expect(leaves(rootAdmin).map((item) => item.link)).toContain("/users");
    expect(leaves(rootAdmin).map((item) => item.link)).toContain("/settings/general");
    expect(leaves(rootAdmin).map((item) => item.link)).toContain("/upload-limits");
    expect(
      createProductAdminMenuItems(admin)
        .filter((item) => item.subItems)
        .map((item) => item.id),
    ).toEqual([
      "product-care",
      "product-questionnaires",
      "product-people",
      "product-catalog",
      "product-content",
    ]);
    const patient = { authenticated: true, roles: ["patient"] };
    expect(leaves(patient).map((item) => item.link)).toEqual([
      "/",
      "/book",
      "/my/reservations",
      "/my/questionnaire",
      "/my/questionnaire?view=submissions",
      "/my/articles",
      ...educationKeys.map((key) => `/my/education/${key}`),
    ]);
    expect(new Set(leaves(rootAdmin).map((item) => item.link)).size).toBe(leaves(rootAdmin).length);
  });

  it.each([
    [
      "patient",
      [
        "patient.booking",
        "patient.articles",
        "patient.article-detail",
        ...educationKeys.map((key) => `patient.education.${key}`),
        "patient.education-article",
        "patient.reservations",
        "patient.questionnaire",
        "patient.medical",
      ],
      "booking.patientPanel",
    ],
    ["doctor", ["doctor.reservations", "doctor.medical"], "booking.doctorPanel"],
  ] as const)("keeps %s routes and navigation in their own version", (role, routes, header) => {
    const actor = { authenticated: true, roles: [role] };
    expect(visibleManifestRoutes(adminProductRegistry, actor).map((route) => route.id)).toEqual([
      "admin.home",
      "user.profile",
      ...routes,
    ]);
    expect(createProductAdminMenuItems(actor)[0]?.label).toBe(header);
    expect(createProductAdminMenuItems(actor).some((item) => item.link === "/users")).toBe(false);
    expect(createProductAdminMenuItems(actor).some((item) => item.link === "/upload-limits")).toBe(
      false,
    );
  });

  it("resolves the same relative records under root and subpath bases", () => {
    const login = adminProductRegistry.routes.find((route) => route.id === "auth.login");
    const home = adminProductRegistry.routes.find((route) => route.id === "admin.home");
    expect(login).toBeDefined();
    expect(home).toBeDefined();
    expect(manifestRouteHref("/", login!)).toBe("/login");
    expect(manifestRouteHref("/panel/", login!)).toBe("/panel/login");
    expect(manifestRouteHref("/panel", home!)).toBe("/panel");
    expect(manifestRouteHref("/control/", home!)).toBe("/control");
  });

  it("keeps missing and optional devtool modules inert", () => {
    const emptyDevtools = defineDevtoolModule({
      id: "empty-reference",
      kind: "devtool",
      navigation: [],
      routes: [],
    });
    const withoutDevtools = createDevelopmentManifest(adminProductRegistry.modules, []);
    const withEmptyDevtools = createDevelopmentManifest(adminProductRegistry.modules, [
      emptyDevtools,
    ]);
    expect(withoutDevtools.devtools).toEqual([]);
    expect(withEmptyDevtools.routes).toHaveLength(adminProductRegistry.routes.length);
    expect(withEmptyDevtools.navigation).toHaveLength(adminProductRegistry.navigation.length);
  });

  it("does not allow a future slot to become clickable without a route", () => {
    const futureModule = defineDevtoolModule({
      id: "future-reference",
      kind: "devtool",
      navigation: [
        {
          id: "future-reference-slot",
          inert: true,
          labelKey: "navigation.future-reference",
          order: 100,
          roles: ["root-admin"],
          section: "developer",
        },
      ],
      routes: [],
    });
    const manifest = createDevelopmentManifest(adminProductRegistry.modules, [futureModule]);

    expect(visibleManifestNavigation(manifest, admin)).toEqual([
      expect.objectContaining({ id: "admin-home" }),
      expect.objectContaining({ id: "admin-reservations" }),
      expect.objectContaining({ id: "medical-requests" }),
      expect.objectContaining({ id: "questionnaires" }),
      expect.objectContaining({ id: "questionnaire-submissions" }),
      expect.objectContaining({ id: "doctors" }),
      expect.objectContaining({ id: "patients" }),
      expect.objectContaining({ id: "hospitals" }),
      expect.objectContaining({ id: "activity" }),
      expect.objectContaining({ id: "checkups" }),
      expect.objectContaining({ id: "checkup-categories" }),
      expect.objectContaining({ id: "specialties" }),
      expect.objectContaining({ id: "schedules" }),
      expect.objectContaining({ id: "payments" }),
      expect.objectContaining({ id: "articles" }),
      expect.objectContaining({ id: "patient-articles" }),
      expect.objectContaining({ id: "article-create" }),
      expect.objectContaining({ id: "article-taxonomies" }),
    ]);
    const rootNavigation = visibleManifestNavigation(manifest, rootAdmin);
    expect(rootNavigation).toEqual([
      expect.objectContaining({ id: "admin-home" }),
      expect.objectContaining({ id: "admin-reservations" }),
      expect.objectContaining({ id: "medical-requests" }),
      expect.objectContaining({ id: "questionnaires" }),
      expect.objectContaining({ id: "questionnaire-submissions" }),
      expect.objectContaining({ id: "doctors" }),
      expect.objectContaining({ id: "patients" }),
      expect.objectContaining({ id: "admin-users" }),
      expect.objectContaining({ id: "hospitals" }),
      expect.objectContaining({ id: "activity" }),
      expect.objectContaining({ id: "checkups" }),
      expect.objectContaining({ id: "checkup-categories" }),
      expect.objectContaining({ id: "specialties" }),
      expect.objectContaining({ id: "schedules" }),
      expect.objectContaining({ id: "payments" }),
      expect.objectContaining({ id: "articles" }),
      expect.objectContaining({ id: "patient-articles" }),
      expect.objectContaining({ id: "article-create" }),
      expect.objectContaining({ id: "article-taxonomies" }),
      expect.objectContaining({ id: "recommendation-rules" }),
      expect.objectContaining({ id: "admin-general-settings" }),
      expect.objectContaining({ id: "admin-upload-limits" }),
      expect.objectContaining({
        id: "system-extension-slot",
        inert: true,
        section: "system",
      }),
      expect.objectContaining({ id: "future-reference-slot", inert: true }),
    ]);
    expect(
      rootNavigation.find((item) => item.id === "system-extension-slot")?.routeId,
    ).toBeUndefined();
    expect(
      rootNavigation.find((item) => item.id === "future-reference-slot")?.routeId,
    ).toBeUndefined();
  });
});
