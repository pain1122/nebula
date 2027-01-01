import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { Nav, NavItem } from "reactstrap";
import type { ArticleLanguage } from "../../../modules/checkupino/content/audience";

export default function LanguageTabs<T extends ArticleLanguage>({
  id,
  active,
  onChange,
  disabled = false,
  languages,
}: {
  readonly id: string;
  readonly active: T;
  readonly onChange: (language: T) => void;
  readonly languages: readonly T[];
  readonly disabled?: boolean;
}) {
  const { t } = useTranslation();
  const buttons = useRef<Partial<Record<T, HTMLButtonElement>>>({});
  const options = languages;
  return (
    <Nav
      className="nav-tabs-custom card-header-tabs border-bottom-0"
      role="tablist"
      aria-label={t("content.contentLanguage")}
    >
      {options.map((language) => (
        <NavItem key={language}>
          <button
            type="button"
            role="tab"
            id={`${id}-tab-${language}`}
            aria-controls={`${id}-pane-${language}`}
            aria-selected={active === language}
            tabIndex={active === language ? 0 : -1}
            className={active === language ? "nav-link active" : "nav-link"}
            disabled={disabled}
            ref={(element: HTMLButtonElement | null) => {
              if (element) buttons.current[language] = element;
            }}
            onClick={() => onChange(language)}
            onKeyDown={(event) => {
              if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
              event.preventDefault();
              const index = options.indexOf(language);
              const rtl = document.documentElement.dir === "rtl";
              const delta = (event.key === "ArrowRight" ? 1 : -1) * (rtl ? -1 : 1);
              const next =
                event.key === "Home"
                  ? options[0]
                  : event.key === "End"
                    ? options[options.length - 1]
                    : options[(index + delta + options.length) % options.length];
              onChange(next);
              buttons.current[next]?.focus();
            }}
          >
            <span
              className={language === "en" ? "ri-english-input me-1" : "ri-translate-2 me-1"}
              aria-hidden="true"
            />
            {t(`content.language.${language}`)}
          </button>
        </NavItem>
      ))}
    </Nav>
  );
}
