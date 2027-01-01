import { useId } from "react";
import { useTranslation } from "react-i18next";
import { bilingualSourceLocale, normalizeProductLocale } from "../../modules/checkupino/preferences/localization";
import type { HealthAdviceNote } from "../../modules/checkupino/questionnaire/intake";

export default function HealthAdvice({
  guidance,
  className = "mb-4",
}: {
  readonly guidance?: readonly HealthAdviceNote[];
  readonly className?: string;
}) {
  const { t, i18n } = useTranslation();
  const titleId = useId();
  const locale = bilingualSourceLocale(normalizeProductLocale(i18n.resolvedLanguage));
  if (!guidance?.length) return null;

  const notes = guidance.map(({ question_key, choice_key, message }) => (
    <li lang={locale} dir={locale === "en" ? "ltr" : "rtl"} key={`${question_key}:${choice_key}`} className="mb-1">
      {message[locale]}
    </li>
  ));

  return (
    <section className={className} aria-labelledby={titleId}>
      <h2 id={titleId} className="h5">
        {t("intake.guidance")}
      </h2>
      <ul className="mb-2">{notes.slice(0, 3)}</ul>
      {notes.length > 3 && (
        <details>
          <summary className="text-primary">{t("intake.moreGuidance")}</summary>
          <ul className="mt-2 mb-0">{notes.slice(3)}</ul>
        </details>
      )}
    </section>
  );
}
