export const educationSections = [
  { key: "pedu", icon: "ri-team-line" },
  { key: "followup", icon: "ri-user-heart-line" },
  { key: "discharge", icon: "ri-hospital-line" },
  { key: "age-and-gender", icon: "ri-parent-line" },
  { key: "selfcare", icon: "ri-hand-heart-line" },
  { key: "human-body", icon: "ri-heart-pulse-line" },
  { key: "health-calendar", icon: "ri-calendar-2-line" },
  { key: "additional-topics", icon: "ri-folder-open-line" },
] as const;

export type EducationSection = (typeof educationSections)[number]["key"];

export const educationPublicId = /^(?:h[0-7][0-9a-hjkmnp-tv-z]{25}_)?[0-7][0-9a-hjkmnp-tv-z]{25}$/;

export function educationSection(value: string | null | undefined) {
  return educationSections.find(({ key }) => key === value);
}

export function educationSectionPath(
  section: EducationSection,
  categoryId?: string,
  page = 1,
  q = "",
) {
  const search = new URLSearchParams();
  if (categoryId) search.set("category_id", categoryId);
  if (page > 1) search.set("page", String(page));
  if (categoryId && q) search.set("q", q);
  return `/my/education/${section}${search.size ? `?${search}` : ""}`;
}

export function educationArticlePath(
  articleId: string,
  section: EducationSection,
  categoryId?: string,
  page = 1,
  q = "",
) {
  const search = new URLSearchParams({ section });
  if (categoryId) search.set("category_id", categoryId);
  if (page > 1) search.set("page", String(page));
  if (categoryId && q) search.set("q", q);
  return `/my/education/articles/${articleId}?${search}`;
}
