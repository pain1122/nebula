import {
  articleLanguages,
  articleDirection,
  isArticleLanguage,
  type ArticleLanguage,
} from "../content/audience";
import { articleAudienceViewEnabled } from "./audienceView";
import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ErrorState, LoadingState } from "../feedback";
import { Dialog } from "../overlays";
import {
  onboardingArticleLimit,
  useArticleAssignmentOptionsQuery,
  useSetArticleAssignmentMutation,
  type ArticleAssignmentOption,
  type ArticleAssignmentTarget,
} from "./api";
import { bilingualSourceLocale, normalizeProductLocale } from "../preferences/localization";

type DialogTarget =
  | Exclude<ArticleAssignmentTarget, { kind: "draft" }>
  | {
      kind: "draft";
      selected: readonly ArticleAssignmentOption[];
      onChange: (selection: ArticleAssignmentOption[]) => void;
    };

interface Props {
  readonly target: DialogTarget;
  readonly patientName?: string;
  readonly onClose: () => void;
}

export function ArticleAssignmentDialog({ target, patientName, onClose }: Props) {
  const { t, i18n } = useTranslation();
  const locale = normalizeProductLocale(i18n.resolvedLanguage);
  const [audienceChoice, setAudienceChoice] = useState<ArticleLanguage>(locale);
  const language = articleAudienceViewEnabled() ? audienceChoice : bilingualSourceLocale(locale);
  const searchId = useId();
  const searchInput = useRef<HTMLInputElement>(null);
  const active = useRef<{ abort(): void } | null>(null);
  const [search, setSearch] = useState("");
  const [q, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [assignedOnly, setAssignedOnly] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const draft = target.kind === "draft" ? target : null;
  const selectedOnly = draft !== null && assignedOnly;
  const options = useArticleAssignmentOptionsQuery(
    {
      target: draft ? { kind: "draft" } : target,
      language,
      page,
      q,
      assigned: assignedOnly && !draft ? "1" : undefined,
    },
    { skip: selectedOnly, refetchOnMountOrArgChange: true, refetchOnFocus: true },
  );
  const [save] = useSetArticleAssignmentMutation();
  const results = selectedOnly || options.isError ? undefined : options.currentData;
  const items = selectedOnly ? draft.selected : results?.items;
  const assigned = (item: ArticleAssignmentOption) =>
    draft ? draft.selected.some((selected) => selected.id === item.id) : item.assigned;

  useEffect(
    () => () => {
      const request = active.current;
      active.current = null;
      request?.abort();
    },
    [],
  );

  const update = async (item: ArticleAssignmentOption) => {
    if (target.kind === "draft") {
      if (assigned(item)) {
        target.onChange(target.selected.filter((selected) => selected.id !== item.id));
      } else if (target.selected.length < onboardingArticleLimit) {
        target.onChange([...target.selected, item]);
      }
      return;
    }
    if (active.current || options.isError || options.isFetching) return;
    setFailed(false);
    setSaving(true);
    const request = save({ target, articleId: item.id, assigned: !item.assigned });
    active.current = request;
    try {
      await request.unwrap();
    } catch {
      if (active.current === request) setFailed(true);
    }
    if (active.current !== request) return;
    try {
      await options.refetch();
    } finally {
      if (active.current === request) {
        active.current = null;
        setSaving(false);
      }
    }
  };

  return (
    <Dialog
      open
      busy={saving}
      title={t("articleAssignments.choose")}
      description={patientName}
      size="lg"
      locale={locale}
      onClose={onClose}
      initialFocusRef={searchInput}
      footer={
        <button className="btn btn-light" type="button" disabled={saving} onClick={onClose}>
          {t("medical.close")}
        </button>
      }
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          setQuery(search.trim());
          setPage(1);
        }}
      >
        <fieldset disabled={saving}>
          {articleAudienceViewEnabled() && (
            <div className="mb-3">
              <label className="form-label" htmlFor={searchId + "-audience"}>
                {t("patientArticles.audience")}
              </label>
              <select
                className="form-select"
                id={searchId + "-audience"}
                value={language}
                onChange={(event) => {
                  if (isArticleLanguage(event.target.value)) {
                    setAudienceChoice(event.target.value);
                    setPage(1);
                    setSearch("");
                    setQuery("");
                  }
                }}
              >
                {articleLanguages.map((value) => (
                  <option key={value} value={value}>
                    {t(`patientArticles.language.${value}`)}
                  </option>
                ))}
              </select>
            </div>
          )}
          <label className="form-label" htmlFor={searchId}>
            {t("patientArticles.search")}
          </label>
          <div className="input-group mb-3">
            <input
              ref={searchInput}
              className="form-control"
              id={searchId}
              type="search"
              maxLength={120}
              disabled={selectedOnly}
              value={search}
              onChange={(event) => setSearch(event.currentTarget.value)}
            />
            <button className="btn btn-primary" type="submit" disabled={selectedOnly}>
              {t("patientArticles.search")}
            </button>
          </div>
          <label className="form-check mb-3">
            <input
              className="form-check-input"
              type="checkbox"
              checked={assignedOnly}
              onChange={(event) => {
                setAssignedOnly(event.currentTarget.checked);
                setPage(1);
              }}
            />
            <span className="form-check-label">{t("articleAssignments.selectedOnly")}</span>
          </label>
        </fieldset>
      </form>
      {failed && (
        <p className="alert alert-warning" role="alert">
          {t("articleAssignments.saveFailed")}
        </p>
      )}
      {options.isFetching && <LoadingState locale={locale} />}
      {options.error && (
        <ErrorState locale={locale} error={options.error} onRetry={() => void options.refetch()} />
      )}
      {draft && draft.selected.length === onboardingArticleLimit && (
        <output className="d-block">
          {t("articleAssignments.selectionLimit", { count: onboardingArticleLimit })}
        </output>
      )}
      {items && (
        <>
          {!options.isFetching && items.length === 0 && (
            <p className="text-muted">{t("patientArticles.noResults")}</p>
          )}
          <ul className="list-group list-group-flush">
            {items.map((item) => (
              <li
                className="list-group-item d-flex align-items-center justify-content-between gap-2 px-0"
                key={item.id}
              >
                <div>
                  <span lang={item.content_language} dir={articleDirection(item.content_language)}>
                    {item.title}
                  </span>
                  {assigned(item) && (
                    <span className="badge bg-success-subtle text-success ms-2">
                      {t(draft ? "articleAssignments.selected" : "articleAssignments.recommended")}
                    </span>
                  )}
                </div>
                <button
                  className={
                    assigned(item) ? "btn btn-light btn-sm" : "btn btn-soft-primary btn-sm"
                  }
                  type="button"
                  disabled={
                    saving ||
                    options.isFetching ||
                    Boolean(
                      draft && draft.selected.length >= onboardingArticleLimit && !assigned(item),
                    )
                  }
                  onClick={() => void update(item)}
                >
                  {t(assigned(item) ? "articleAssignments.remove" : "articleAssignments.add")}
                </button>
              </li>
            ))}
          </ul>
          {results && (page > 1 || results.pagination.last_page > 1) && (
            <div className="d-flex gap-2 mt-3">
              <button
                className="btn btn-light btn-sm"
                type="button"
                disabled={saving || options.isFetching || page <= 1}
                onClick={() => setPage(page - 1)}
              >
                {t("booking.previous")}
              </button>
              <button
                className="btn btn-light btn-sm"
                type="button"
                disabled={saving || options.isFetching || page >= results.pagination.last_page}
                onClick={() => setPage(page + 1)}
              >
                {t("booking.next")}
              </button>
            </div>
          )}
        </>
      )}
    </Dialog>
  );
}
