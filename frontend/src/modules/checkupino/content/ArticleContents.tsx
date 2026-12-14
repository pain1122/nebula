import { useTranslation } from "react-i18next";
import type { ArticleHeading } from "./articleHeadings";
import "./ArticleContents.css";

export function ArticleContents({
  headings,
  language,
}: {
  readonly headings: readonly ArticleHeading[];
  readonly language: "en" | "fa";
}) {
  const { t } = useTranslation();
  if (!headings.length) return null;
  const label = t("patientArticles.contents", { lng: language });
  return (
    <nav
      className="article-contents border rounded p-3 mb-4"
      lang={language}
      dir={language === "fa" ? "rtl" : "ltr"}
      aria-label={label}
    >
      <p className="fw-semibold mb-2">{label}</p>
      <ul className="list-unstyled mb-0">
        {headings.map(({ id, title, level }) => (
          <li key={id} data-level={level}>
            <a href={"#" + id}>{title}</a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
