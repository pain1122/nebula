import { manifestRouteHref, visibleManifestNavigation, type ManifestActor } from "../core";
import { educationSection, educationSections } from "../modules/checkupino/education/sections";
import { adminProductRegistry } from "./registry";
import { isCentralHospitalDirectoryRoute } from "../modules/checkupino/manifest";
import { canManageSmsTemplates } from "../modules/checkupino/settings/smsTemplates";

const questionnaireCreatePath = "/questionnaires/0";
const intakeEditorLink = questionnaireCreatePath + "?type=intake";

export interface ProductAdminMenuItem {
  readonly active?: boolean;
  readonly product?: boolean;
  readonly subItems?: readonly ProductAdminMenuItem[];
  readonly icon?: string;
  readonly id?: string;
  readonly isHeader?: boolean;
  readonly label: string;
  readonly link?: string;
}

export const createProductAdminMenuItems = (
  actor: ManifestActor,
  hospitalSite = false,
): readonly ProductAdminMenuItem[] => {
  const routesById = new Map(adminProductRegistry.routes.map((route) => [route.id, route]));
  const productItems: ProductAdminMenuItem[] = visibleManifestNavigation(
    adminProductRegistry,
    actor,
  )
    .filter((item) => item.section === "product" && item.routeId &&
      (!hospitalSite || !isCentralHospitalDirectoryRoute(item.routeId)))
    .map((item) => {
      const route = routesById.get(item.routeId!);
      if (!route) throw new Error(`Missing registered route for navigation "${item.id}".`);

      return {
        icon: item.icon,
        id: item.id,
        label: item.id === "patient-questionnaire" ? "questionnaire.available" : item.labelKey,
        link: manifestRouteHref("/", route),
      };
    });

  if (productItems.length === 0) return [];
  if (hospitalSite ? actor.roles.includes("admin") : actor.roles.includes("root-admin")) {
    const appearance = routesById.get("admin.site-appearance");
    if (!appearance) throw new Error("Missing hospital appearance route.");
    productItems.push({
      id: "hospital-site-appearance",
      icon: "ri-settings-3-line",
      label: appearance.titleKey,
      link: manifestRouteHref("/", appearance),
    });
  }
  if (canManageSmsTemplates(actor.roles, hospitalSite)) {
    const sms = routesById.get("admin.sms-templates");
    if (!sms) throw new Error("Missing SMS templates route.");
    productItems.push({ id: "admin-sms-templates", icon: "ri-message-2-line", label: sms.titleKey, link: manifestRouteHref("/", sms) });
  }
  if (actor.roles.includes("doctor")) {
    const profileRoute = routesById.get("user.profile");
    if (!profileRoute) throw new Error("Missing owner profile route.");
    productItems.push({
      id: "doctor-practice",
      icon: "ri-stethoscope-line",
      label: "doctorPractice.title",
      link: manifestRouteHref("/", profileRoute),
    });
  }

  const adminQuestionnaires = productItems.find((item) => item.id === "questionnaires");
  if (adminQuestionnaires)
    productItems.push(
      {
        ...adminQuestionnaires,
        id: "questionnaire-create",
        label: "adminManage.create",
        link: questionnaireCreatePath,
      },
      {
        ...adminQuestionnaires,
        id: "questionnaire-intake-create",
        label: "intake.create",
        link: intakeEditorLink,
      },
    );

  const questionnaire = productItems.find((item) => item.id === "patient-questionnaire");
  if (questionnaire)
    productItems.push({
      ...questionnaire,
      id: "patient-submissions",
      label: "questionnaire.history",
      link: questionnaire.link + "?view=submissions",
    });
  const groups = [
    {
      id: "care",
      label: "navigation.appointments",
      icon: "ri-calendar-2-line",
      ids: [
        "admin-reservations",
        "schedules",
        "medical-requests",
        "patient-booking",
        "patient-reservations",
        "doctor-reservations",
        "doctor-practice",
      ],
    },
    {
      id: "questionnaires",
      label: "navigation.questionnaires",
      icon: "ri-survey-line",
      ids: [
        "questionnaires",
        "questionnaire-create",
        "questionnaire-intake-create",
        "questionnaire-submissions",
        "patient-questionnaire",
        "patient-submissions",
      ],
    },
    {
      id: "people",
      label: "navigation.people",
      icon: "ri-team-line",
      ids: ["doctors", "patients", "hospitals", "admin-users"],
    },
    {
      id: "catalog",
      label: "navigation.catalog",
      icon: "ri-folder-line",
      ids: ["checkups", "checkup-categories", "specialties"],
    },
    {
      id: "content",
      label: "navigation.content",
      icon: "ri-article-line",
      ids: [
        "articles",
        "article-create",
        "article-taxonomies",
        "patient-articles",
        "recommendation-rules",
      ],
    },
    {
      id: "education",
      label: "education.title",
      icon: "ri-book-open-line",
      ids: educationSections.map(({ key }) => `patient-education-${key}`),
    },
    {
      id: "settings",
      label: "navigation.settings",
      icon: "ri-settings-3-line",
      ids: ["admin-general-settings", "admin-upload-limits", "hospital-site-appearance", "admin-sms-templates"],
    },
  ];
  const emitted = new Set<string>();
  const grouped: ProductAdminMenuItem[] = [];
  for (const item of productItems) {
    const group = groups.find((candidate) => candidate.ids.includes(item.id ?? ""));
    if (!group) {
      grouped.push({ ...item, product: true });
      continue;
    }
    if (emitted.has(group.id)) continue;
    emitted.add(group.id);
    const children = group.ids
      .flatMap((id) => productItems.filter((child) => child.id === id))
      .map((child) => ({ ...child, product: true }));
    if (children.length === 1) grouped.push(children[0]!);
    else
      grouped.push({
        id: "product-" + group.id,
        label: group.label,
        icon: group.icon,
        product: true,
        subItems: children,
      });
  }

  return [
    {
      label:
        actor.roles.includes("root-admin") || actor.roles.includes("admin")
          ? "product.navigation.productAdmin"
          : actor.roles.includes("doctor")
            ? "booking.doctorPanel"
            : "booking.patientPanel",
      isHeader: true,
    },
    ...grouped,
  ];
};

// Use the existing route and its query state; details retain their list's parent.
export const productMenuLinkActive = (
  link: string | undefined,
  pathname: string,
  search: string,
) => {
  if (!link) return false;
  const [path, query] = link.split("?");
  const questionnaireCreate = pathname === questionnaireCreatePath;
  const intakeEditor = questionnaireCreate && new URLSearchParams(search).get("type") === "intake";
  if (link === intakeEditorLink) return intakeEditor;
  if (link === questionnaireCreatePath) return questionnaireCreate && !intakeEditor;
  if (path === "/questionnaires" && questionnaireCreate) return false;
  if (path === "/articles" && pathname === "/articles/new") return false;
  if (path === "/my/questionnaire") {
    if (pathname !== path) return false;
    const params = new URLSearchParams(search);
    const history = params.get("view") === "submissions" || params.has("submission");
    return query ? history : !history;
  }
  if (path?.startsWith("/my/education/") && pathname.startsWith("/my/education/articles/")) {
    const section =
      educationSection(new URLSearchParams(search).get("section")) ?? educationSections[0];
    return path === `/my/education/${section.key}`;
  }
  return pathname === path || (path !== "/" && pathname.startsWith(path + "/"));
};
