import { useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";

import { ContentPage, ContentState } from "../Administration/content/Shared";
import { useClinicalRead } from "../../modules/checkupino/profiles/useClinicalWrite";
import { RuleAccess } from "./Shared";
import { ruleBoard, ruleDetail } from "../../modules/checkupino/recommendations/api";
import RuleEditor from "./RuleEditor";

function Board() {
  const { t } = useTranslation();
  const [query, setQuery] = useSearchParams();
  const parameters = new URLSearchParams();
  for (const key of ["q", "state", "page"]) {
    const value = query.get(key);
    if (value) parameters.set(key, value);
  }
  const read = useClinicalRead(
    `/api/admin/recommendation-rules${parameters.size ? `?${parameters}` : ""}`,
    ruleBoard,
  );
  const [search, setSearch] = useState(query.get("q") ?? "");
  const update = (key: string, value: string) => {
    const next = new URLSearchParams(query);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== "page") next.delete("page");
    setQuery(next);
  };
  return (
    <ContentPage title={t("recommendationRules.title")}>
      <div className="d-flex justify-content-between flex-wrap gap-2 mb-3">
        <Link className="btn btn-primary" to="/recommendation-rules/new">
          {t("recommendationRules.new")}
        </Link>
      </div>
      <div className="card">
        <div className="card-body">
          <form
            className="row g-2"
            onSubmit={(event) => {
              event.preventDefault();
              update("q", search);
            }}
          >
            <div className="col-md-7">
              <label className="form-label" htmlFor="rule-search">
                {t("recommendationRules.search")}
              </label>
              <input
                id="rule-search"
                className="form-control"
                maxLength={100}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </div>
            <div className="col-md-3">
              <label className="form-label" htmlFor="rule-state">
                {t("recommendationRules.state")}
              </label>
              <select
                id="rule-state"
                className="form-select"
                value={query.get("state") ?? ""}
                onChange={(event) => update("state", event.target.value)}
              >
                <option value="">{t("recommendationRules.allStates")}</option>
                {["enabled", "disabled"].map((state) => (
                  <option key={state} value={state}>
                    {t(`recommendationRules.${state}`)}
                  </option>
                ))}
              </select>
            </div>
            <div className="col-md-2 align-self-end">
              <button className="btn btn-primary" type="submit">
                {t("recommendationRules.search")}
              </button>
            </div>
          </form>
        </div>
      </div>
      <ContentState busy={!read.data && !read.error} error={read.error} />
      {read.data && (
        <>
          <div className="card">
            <div className="table-responsive">
              <table className="table align-middle mb-0">
                <thead>
                  <tr>
                    {["slug", "state"].map((key) => (
                      <th key={key}>{t(`recommendationRules.${key}`)}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {read.data.items.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <Link aria-label={item.slug} to={`/recommendation-rules/${item.id}`}>
                          <bdi>{item.slug}</bdi>
                        </Link>
                      </td>
                      <td>
                        {t(
                          item.enabled
                            ? "recommendationRules.enabled"
                            : "recommendationRules.disabled",
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!read.data.items.length && <p className="p-3">{t("recommendationRules.empty")}</p>}
            </div>
          </div>
          <div className="d-flex gap-2 mb-4">
            <button
              type="button"
              className="btn btn-light"
              disabled={read.data.pagination.current_page <= 1}
              onClick={() => update("page", String(read.data!.pagination.current_page - 1))}
            >
              {t("recommendationRules.previous")}
            </button>
            <span className="align-self-center">
              {read.data.pagination.current_page} / {read.data.pagination.last_page}
            </span>
            <button
              type="button"
              className="btn btn-light"
              disabled={read.data.pagination.current_page >= read.data.pagination.last_page}
              onClick={() => update("page", String(read.data!.pagination.current_page + 1))}
            >
              {t("recommendationRules.next")}
            </button>
          </div>
        </>
      )}
    </ContentPage>
  );
}
function Workspace({ fresh = false }: { readonly fresh?: boolean }) {
  const { ruleId = "" } = useParams();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const valid = /^[0-7][0-9a-hjkmnp-tv-z]{25}$/.test(ruleId);
  const board = useClinicalRead("/api/admin/recommendation-rules", ruleBoard);
  const read = useClinicalRead(
    `/api/admin/recommendation-rules/${ruleId}`,
    ruleDetail,
    !fresh && valid,
  );
  return (
    <ContentPage title={t(fresh ? "recommendationRules.new" : "recommendationRules.title")}>
      <Link className="btn btn-light mb-3" to="/recommendation-rules">
        {t("recommendationRules.back")}
      </Link>
      <ContentState
        busy={(!board.data && !board.error) || (!fresh && valid && !read.data && !read.error)}
        error={board.error || (!fresh && (read.error || !valid))}
      />
      {board.data && (fresh || read.data) && (
        <RuleEditor
          key={read.data ? `${read.data.id}:${read.data.revision}` : "new"}
          board={board.data}
          detail={read.data ?? undefined}
          accepted={(id) => {
            if (fresh) void navigate(`/recommendation-rules/${id}`, { replace: true });
            else read.refetch();
          }}
          cancel={() => navigate("/recommendation-rules")}
          reload={fresh ? board.refetch : read.refetch}
        />
      )}
    </ContentPage>
  );
}
export default function Rules() {
  return (
    <RuleAccess>
      <Board />
    </RuleAccess>
  );
}
export function NewRule() {
  return (
    <RuleAccess>
      <Workspace fresh />
    </RuleAccess>
  );
}
export function RuleWorkspace() {
  return (
    <RuleAccess>
      <Workspace />
    </RuleAccess>
  );
}
