import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ErrorState, LoadingState } from "../../modules/checkupino/feedback";
import { Dialog } from "../../modules/checkupino/overlays";
import {
  useDoctorArticleAssignmentsQuery,
  useSetDoctorArticleAssignmentMutation,
} from "../../modules/checkupino/patientArticles/api";
import { normalizeProductLocale } from "../../modules/checkupino/preferences/localization";

interface Props {
  readonly reservationId: string;
  readonly patientName: string;
  readonly onClose: () => void;
}

export default function DoctorArticleAssignments({ reservationId, patientName, onClose }: Props) {
  const { t, i18n } = useTranslation();
  const locale = normalizeProductLocale(i18n.resolvedLanguage);
  const searchId = useId();
  const searchInput = useRef<HTMLInputElement>(null);
  const active = useRef<{ abort(): void } | null>(null);
  const [search, setSearch] = useState("");
  const [q, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [assignedOnly, setAssignedOnly] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const options = useDoctorArticleAssignmentsQuery(
    { reservationId, language: locale, page, q, assigned: assignedOnly ? "1" : undefined },
    { refetchOnMountOrArgChange: true, refetchOnFocus: true },
  );
  const [save] = useSetDoctorArticleAssignmentMutation();
  const results = options.isError ? undefined : options.currentData;

  useEffect(
    () => () => {
      const request = active.current;
      active.current = null;
      request?.abort();
    },
    [],
  );

  const update = async (articleId: string, assigned: boolean) => {
    if (active.current || options.isError || options.isFetching) return;
    setFailed(false);
    setSaving(true);
    const request = save({ reservationId, articleId, assigned });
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
              value={search}
              onChange={(event) => setSearch(event.currentTarget.value)}
            />
            <button className="btn btn-primary" type="submit">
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
      {results && (
        <>
          {!options.isFetching && results.items.length === 0 && (
            <p className="text-muted">{t("patientArticles.noResults")}</p>
          )}
          <ul className="list-group list-group-flush">
            {results.items.map((item) => (
              <li
                className="list-group-item d-flex align-items-center justify-content-between gap-2 px-0"
                key={item.id}
              >
                <div>
                  <span
                    lang={item.content_language}
                    dir={item.content_language === "fa" ? "rtl" : "ltr"}
                  >
                    {item.title}
                  </span>
                  {item.assigned && (
                    <span className="badge bg-success-subtle text-success ms-2">
                      {t("articleAssignments.recommended")}
                    </span>
                  )}
                </div>
                <button
                  className={item.assigned ? "btn btn-light btn-sm" : "btn btn-soft-primary btn-sm"}
                  type="button"
                  disabled={saving || options.isFetching}
                  onClick={() => void update(item.id, !item.assigned)}
                >
                  {t(item.assigned ? "articleAssignments.remove" : "articleAssignments.add")}
                </button>
              </li>
            ))}
          </ul>
          {(page > 1 || results.pagination.last_page > 1) && (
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
