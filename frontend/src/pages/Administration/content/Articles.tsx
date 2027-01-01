import { articleAudienceViewEnabled } from "../../../modules/checkupino/patientArticles/audienceView";
import {
  bilingualSourceLocale,
  normalizeProductLocale,
} from "../../../modules/checkupino/preferences/localization";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { Card, CardBody, CardHeader, Row } from "reactstrap";
import DetailBox from "../DetailBox";
import ArticleEditor from "./ArticleEditor";
import ArticleSchedule from "./ArticleSchedule";
import {
  ContentAccess,
  ContentDate,
  ContentPage,
  ContentState,
  ConfirmContent,
  PageButtons,
  Preview,
  useContent,
} from "./Shared";
import {
  conflict,
  contentId,
  contentWrite,
  editorialActions,
  eventSchema,
  localizedText,
  parseActionContext,
  parseArticle,
  parsePage,
  parseSavedArticle,
  parseVersion,
  readContent,
  validateArticle,
  versionSchema,
  type Article,
  type EditorialAction,
} from "../../../modules/checkupino/content/api";
import { Dialog } from "../../../modules/checkupino/overlays";
import { useDirectAction } from "../../../modules/checkupino/content/useDirectAction";
import { sourceThumbnail } from "../../../modules/checkupino/content/media";
import {
  parseServerTableQuery,
  serializeServerTableQuery,
  ServerDataTable,
  type ServerTableColumnDef,
  type ServerTableEndpointAdapter,
} from "../../../modules/checkupino/table";
import { useSiteAppearance } from "../../../modules/checkupino/settings/SiteAppearance";

function listThumbnail(article: Article, compact = false) {
  const cover = sourceThumbnail(article);
  return cover ? (
    <img
      className={compact ? "rounded flex-shrink-0" : "d-block img-fluid rounded-top"}
      {...cover}
      sizes={cover.srcSet ? (compact ? "48px" : "(min-width: 1200px) 25vw, 50vw") : undefined}
      style={compact ? { maxWidth: 48, maxHeight: 36, width: "auto", height: "auto" } : undefined}
      alt=""
      loading="lazy"
      referrerPolicy="origin"
    />
  ) : null;
}

const states = [
  "all",
  "draft",
  "in_review",
  "reviewed",
  "published",
  "published_with_draft",
  "archived",
] as const;
export function articleListQuery(parameters: URLSearchParams) {
  const page = Number(parameters.get("page") ?? "1");
  const per_page = Number(parameters.get("per_page") ?? "20");
  const q = parameters.get("q") ?? "";
  const status = parameters.get("status") ?? "all";
  const sort = parameters.get("sort_by") ?? parameters.get("sort") ?? "updated_at";
  const direction = parameters.get("sort_dir") ?? parameters.get("direction") ?? "desc";
  const extra = Object.fromEntries(
    ["author_id", "category_id", "tag_id"].map((key) => [key, parameters.get(key) || undefined]),
  );
  const valid =
    Number.isInteger(page) &&
    page >= 1 &&
    page <= 10000 &&
    Number.isInteger(per_page) &&
    per_page >= 1 &&
    per_page <= 50 &&
    q.length <= 120 &&
    !Array.from(q).some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127) &&
    (states as readonly string[]).includes(status) &&
    ["id", "slug", "created_at", "updated_at", "title"].includes(sort) &&
    ["asc", "desc"].includes(direction) &&
    Object.values(extra).every((value) => !value || contentId.safeParse(value).success);
  return { valid, query: { page, per_page, q, status, sort, direction, ...extra } };
}
const articleTableAdapter: ServerTableEndpointAdapter<Article> = {
  defaultPerPage: 20,
  maxPerPage: 50,
  getRowIdentifier: (row) => row.id,
  getRouteIdentifier: (row) => row.id,
  sortableColumns: {
    title: "title",
    slug: "slug",
    updated_at: "updated_at",
    created_at: "created_at",
    id: "id",
  },
  filters: {
    status: { parameter: "status" },
    author_id: { parameter: "author_id" },
    category_id: { parameter: "category_id" },
    tag_id: { parameter: "tag_id" },
  },
};
function ArticleListSession() {
  const { t, i18n } = useTranslation();
  const { hospitalSite } = useSiteAppearance();
  const lang = normalizeProductLocale(i18n.resolvedLanguage);
  const [parameters, setParameters] = useSearchParams();
  const { valid, query } = articleListQuery(parameters);
  const tableQuery = useMemo(() => {
    const compatible = new URLSearchParams(parameters);
    if (!compatible.has("sort_by") && compatible.has("sort")) {
      compatible.set("sort_by", compatible.get("sort")!);
      compatible.set("sort_dir", compatible.get("direction") ?? "desc");
    }
    return parseServerTableQuery(compatible, articleTableAdapter);
  }, [parameters]);
  const canonical = serializeServerTableQuery(tableQuery, articleTableAdapter).toString();
  useEffect(() => {
    if (valid && parameters.toString() !== canonical) setParameters(canonical, { replace: true });
  }, [parameters, canonical, valid, setParameters]);
  const result = useContent(
    valid ? "/api/admin/articles" : null,
    { ...query, language: articleAudienceViewEnabled() ? lang : bilingualSourceLocale(lang) },
    (wire) => parsePage(wire, (row) => validateArticle(row)),
  );
  const paginated = result.data;
  const columns = useMemo<readonly ServerTableColumnDef<Article>[]>(
    () => [
      {
        id: "title",
        header: t("content.title"),
        accessorFn: (row) =>
          localizedText(
            Object.fromEntries(
              Object.entries(row.working.translations).map(([key, text]) => [key, text.title]),
            ),
            lang,
          ),
        cell: ({ row }) => {
          const article = row.original;
          const title = localizedText(
            Object.fromEntries(
              Object.entries(article.working.translations).map(([key, text]) => [key, text.title]),
            ),
            lang,
          );
          return (
            <Link
              className="d-flex align-items-center gap-2"
              to={"/articles/" + article.id + (article.archived_at ? "" : "?edit=1")}
            >
              {listThumbnail(article, true)}
              <bdi>{title === "-" ? t("content.untitled") : title}</bdi>
            </Link>
          );
        },
      },
      {
        id: "state",
        header: t("content.state"),
        enableSorting: false,
        cell: ({ row }) => t("content.state." + row.original.status),
      },
      {
        id: "actor",
        header: t("content.actor"),
        enableSorting: false,
        cell: ({ row }) => <bdi>{row.original.author.name}</bdi>,
      },
      {
        id: "version",
        header: t("content.version"),
        enableSorting: false,
        cell: ({ row }) => row.original.working.version,
      },
      {
        id: "updated_at",
        accessorKey: "updated_at",
        header: t("content.updated"),
        cell: ({ row }) => <ContentDate value={row.original.updated_at} />,
      },
    ],
    [lang, t],
  );
  return (
    <ContentPage title={t("content.articles")}>
      {hospitalSite && <p className="text-muted">{t("content.hospitalPublicationScope")}</p>}
      <Card>
        <CardHeader>
          <div className="d-flex flex-wrap align-items-center gap-2">
            <h5 className="card-title flex-grow-1 mb-0">{t("content.articles")}</h5>
            <Link className="btn btn-primary" to="/articles/new">
              {t("content.newArticle")}
            </Link>
            <button
              type="button"
              className="btn btn-light"
              disabled={!valid || result.busy}
              onClick={result.refresh}
            >
              {t("adminReservations.refresh")}
            </button>
            <button
              type="button"
              className="btn btn-light"
              onClick={() => setParameters({ page: "1", per_page: "20" })}
            >
              {t("adminReservations.reset")}
            </button>
          </div>
          <div className="d-flex flex-wrap gap-2 mt-2">
            {["draft", "in_review", "published", "archived"].map((status) => (
              <button
                key={status}
                type="button"
                className="btn btn-sm btn-outline-primary"
                aria-pressed={query.status === status}
                onClick={() =>
                  setParameters(
                    serializeServerTableQuery(
                      { ...tableQuery, page: 1, filters: { ...tableQuery.filters, status } },
                      articleTableAdapter,
                    ),
                  )
                }
              >
                {t("content.state." + status)}
              </button>
            ))}
          </div>
        </CardHeader>
        <CardBody>
          {!valid && (
            <p role="alert" className="alert alert-warning">
              {t("content.invalidQuery")}
            </p>
          )}
          {result.error ? (
            <ContentState busy={false} error />
          ) : (
            <ServerDataTable
              adapter={articleTableAdapter}
              columns={columns}
              locale={lang}
              query={tableQuery}
              onQueryChange={(next) =>
                setParameters(serializeServerTableQuery(next, articleTableAdapter))
              }
              loading={result.busy}
              onRetry={result.refresh}
              pageSizeOptions={[10, 20, 50]}
              result={
                paginated
                  ? {
                      items: paginated.data,
                      page: {
                        currentPage: paginated.pagination.current_page,
                        lastPage: paginated.pagination.last_page,
                        perPage: paginated.pagination.per_page,
                        total: paginated.pagination.total,
                      },
                    }
                  : undefined
              }
              filterControls={({ filters, setFilter }) => (
                <>
                  <div>
                    <label className="form-label mb-0" htmlFor="article-state">
                      {t("content.state")}
                    </label>
                    <select
                      id="article-state"
                      className="form-select"
                      value={String(filters.status ?? "all")}
                      onChange={(e) =>
                        setFilter("status", e.target.value === "all" ? undefined : e.target.value)
                      }
                    >
                      {states.map((state) => (
                        <option key={state} value={state}>
                          {t("content.state." + state)}
                        </option>
                      ))}
                    </select>
                  </div>
                  {["author_id", "category_id", "tag_id"].map((key) => (
                    <div key={key}>
                      <label className="form-label mb-0" htmlFor={"article-filter-" + key}>
                        {t("content.filter." + key)}
                      </label>
                      <input
                        id={"article-filter-" + key}
                        dir="ltr"
                        className="form-control"
                        maxLength={26}
                        value={String(filters[key] ?? "")}
                        onChange={(e) => setFilter(key, e.target.value || undefined)}
                      />
                    </div>
                  ))}
                </>
              )}
            />
          )}
        </CardBody>
      </Card>
    </ContentPage>
  );
}
export default function Articles() {
  return (
    <ContentAccess>
      <ArticleListSession />
    </ContentAccess>
  );
}

function EditorialModal({
  id,
  action,
  source,
  sapibaImported,
  onClose,
  onSaved,
  onUncertain,
}: {
  readonly id: string;
  readonly action: EditorialAction;
  readonly source?: string;
  readonly sapibaImported?: boolean;
  readonly onClose: () => void;
  readonly onSaved: () => void;
  readonly onUncertain: () => void;
}) {
  const { t } = useTranslation();
  const path = `/api/admin/articles/${id}`;
  const query = { action, source_version_id: source };
  const result = useContent(path + "/action-context", query, (wire) =>
    parseActionContext(wire, id, action, source),
  );
  const context = result.data;
  return (
    <ConfirmContent
      target={{
        title: t(`content.action.${action}`),
        path: path + "/actions",
        method: "POST",
        body: {
          action,
          expected_revision: context?.revision ?? "",
          expected_version: context?.current.working.version ?? 0,
          expected_hash: context?.current.working.content_hash ?? "",
          ...(source
            ? { source_version_id: source, source_hash: context?.source?.content_hash ?? "" }
            : {}),
        },
        verify: async (signal) => {
          if (!context) throw conflict();
          const fresh = parseActionContext(
            await readContent(path + "/action-context", query, signal),
            id,
            action,
            source,
          );
          if (!fresh.eligible || fresh.revision !== context.revision) throw conflict();
        },
        write: async (target, method, body, signal) => {
          const response = await contentWrite(target, method, body, signal);
          parseSavedArticle(response.data, id);
          return response;
        },
      }}
      valid={!!context?.eligible && !result.busy && !result.error}
      onClose={onClose}
      onSaved={onSaved}
      onUncertain={onUncertain}
    >
      <ContentState busy={result.busy} error={result.error} />
      {context ? (
        <>
          <p>{t("content.editorialNotice")}</p>
          <p>{t("content.versionNumber", { version: context.current.working.version })}</p>
          {action === "archive" ? (
            <p className="alert alert-warning">{t("content.archiveNotice")}</p>
          ) : null}
          {action === "copy_version" ? (
            <p className="alert alert-info">{t("content.recoveryNotice")}</p>
          ) : null}
          {context.blockers.map((blocker) => (
            <p role="alert" key={blocker} className="alert alert-warning">
              {t(
                blocker === "incomplete_translation" && context.current.working.schema_version === 4
                  ? "content.audience.incomplete"
                  : `content.blocker.${blocker}`,
              )}
            </p>
          ))}
          <Preview
            key={(context.source ?? context.current.working).id}
            version={context.source ?? context.current.working}
            sapibaImported={sapibaImported}
          />
        </>
      ) : null}
    </ConfirmContent>
  );
}
function VersionPreview({
  id,
  version,
  sapibaImported,
  onClose,
  onRecover,
  recoverable,
}: {
  readonly id: string;
  readonly version: string;
  readonly sapibaImported?: boolean;
  readonly onClose: () => void;
  readonly onRecover: () => void;
  readonly recoverable: boolean;
}) {
  const { t, i18n } = useTranslation();
  const result = useContent(`/api/admin/articles/${id}/versions/${version}`, {}, (wire) =>
    parseVersion(wire, version),
  );
  return (
    <Dialog
      open
      title={t("content.versionPreview")}
      locale={normalizeProductLocale(i18n.resolvedLanguage)}
      onClose={onClose}
    >
      <ContentState busy={result.busy} error={result.error} />
      {result.data ? (
        <>
          <p>{t("content.versionNumber", { version: result.data.version })}</p>
          <ContentDate value={result.data.recorded_at} />
          <Preview version={result.data} sapibaImported={sapibaImported} />
        </>
      ) : null}
      <div className="d-flex flex-wrap gap-2 mt-3">
        <button
          type="button"
          className="btn btn-primary"
          disabled={!result.data || !recoverable || result.error || result.busy}
          onClick={onRecover}
        >
          {t("content.action.copy_version")}
        </button>
        <button type="button" className="btn btn-light" onClick={onClose}>
          {t("content.close")}
        </button>
      </div>
    </Dialog>
  );
}
function ArticleHistory({
  id,
  workingVersion,
  sapibaImported,
  archived,
  uncertain,
  onAction,
}: {
  readonly id: string;
  readonly workingVersion: number;
  readonly sapibaImported?: boolean;
  readonly archived: boolean;
  readonly uncertain: boolean;
  readonly onAction: (source: string) => void;
}) {
  const { t } = useTranslation();
  const [tab, setTab] = useState<"versions" | "events">("versions");
  const [page, setPage] = useState(1);
  const [preview, setPreview] = useState<{ id: string; version: number } | null>(null);
  const versions = useContent(
    tab === "versions" ? `/api/admin/articles/${id}/versions` : null,
    { page, per_page: 10 },
    (wire) => parsePage(wire, (v) => versionSchema.parse(v)),
  );
  const events = useContent(
    tab === "events" ? `/api/admin/articles/${id}/events` : null,
    { page, per_page: 10 },
    (wire) => parsePage(wire, (v) => eventSchema.parse(v)),
  );
  const result = tab === "versions" ? versions : events;
  return (
    <Card data-article-history>
      <CardHeader>
        <h5 className="card-title">{t("content.history")}</h5>
        <div className="d-flex gap-2">
          <button
            className={tab === "versions" ? "btn btn-primary" : "btn btn-light"}
            type="button"
            aria-pressed={tab === "versions"}
            onClick={() => {
              setTab("versions");
              setPage(1);
            }}
          >
            {t("content.versions")}
          </button>
          <button
            className={tab === "events" ? "btn btn-primary" : "btn btn-light"}
            type="button"
            aria-pressed={tab === "events"}
            onClick={() => {
              setTab("events");
              setPage(1);
            }}
          >
            {t("content.events")}
          </button>
          <button
            className="btn btn-light"
            type="button"
            disabled={result.busy}
            onClick={result.refresh}
          >
            {t("adminReservations.refresh")}
          </button>
        </div>
      </CardHeader>
      <CardBody>
        <ContentState busy={result.busy} error={result.error} />
        <div className="table-responsive">
          <table className="table align-middle">
            <thead>
              <tr>
                {[tab === "versions" ? "version" : "action", "actor", "recorded", "actions"].map(
                  (key) => (
                    <th key={key}>{t(`content.${key}`)}</th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {tab === "versions"
                ? versions.data?.data.map((version) => (
                    <tr key={version.id}>
                      <td>{t("content.versionNumber", { version: version.version })}</td>
                      <td>
                        <bdi>{version.actor.name}</bdi>
                      </td>
                      <td>
                        <ContentDate value={version.recorded_at} />
                      </td>
                      <td>
                        <button
                          type="button"
                          className="btn btn-sm btn-soft-primary"
                          onClick={() => setPreview({ id: version.id, version: version.version })}
                        >
                          {t("content.preview")}
                        </button>
                      </td>
                    </tr>
                  ))
                : events.data?.data.map((event) => (
                    <tr key={event.id}>
                      <td>
                        {t(`content.event.${event.action.split(".").at(-1)}`)}
                        <div className="text-muted small">
                          {t("content.versionNumber", { version: event.after.version })}
                        </div>
                      </td>
                      <td>
                        <bdi>{event.actor.name}</bdi>
                      </td>
                      <td>
                        <ContentDate value={event.recorded_at} />
                      </td>
                      <td>
                        {event.after.source_version_id ? (
                          <button
                            type="button"
                            className="btn btn-sm btn-light"
                            onClick={() =>
                              setPreview({ id: event.after.source_version_id!, version: 0 })
                            }
                          >
                            {t("content.viewSource")}
                          </button>
                        ) : (
                          "—"
                        )}
                      </td>
                    </tr>
                  ))}
            </tbody>
          </table>
        </div>
        {result.data?.data.length === 0 ? <p>{t("content.emptyHistory")}</p> : null}
        <PageButtons page={result.data?.pagination} onPage={setPage} disabled={result.busy} />
        {preview ? (
          <VersionPreview
            id={id}
            version={preview.id}
            sapibaImported={sapibaImported}
            recoverable={
              !archived && !uncertain && (preview.version === 0 || preview.version < workingVersion)
            }
            onClose={() => setPreview(null)}
            onRecover={() => {
              onAction(preview.id);
              setPreview(null);
            }}
          />
        ) : null}
      </CardBody>
    </Card>
  );
}
function WorkspaceSession({ id }: { readonly id: string }) {
  const { t } = useTranslation();
  const direct = useDirectAction();
  const [parameters] = useSearchParams();
  const [editing, setEditing] = useState(() => parameters.get("edit") === "1");
  const [uncertain, setUncertain] = useState(false);
  const [epoch, setEpoch] = useState(0);
  const [showPublished, setShowPublished] = useState(false);
  const [action, setAction] = useState<{ action: EditorialAction; source?: string } | null>(null);
  const valid = contentId.safeParse(id).success;
  const result = useContent(valid ? `/api/admin/articles/${id}` : null, {}, (wire) =>
    parseArticle(wire, id),
  );
  const row = result.data;
  const [observed, setObserved] = useState<typeof result.data>();
  if (result.data && observed !== result.data) {
    setObserved(result.data);
    setUncertain(false);
  }
  const saved = () => {
    setAction(null);
    setEditing(false);
    setEpoch((v) => v + 1);
    result.refresh();
  };
  const publish = () =>
    direct.run(async ({ signal, dispatch }) => {
      if (!row) return;
      const context = parseActionContext(
        await readContent(
          `/api/admin/articles/${id}/action-context`,
          { action: "publish" },
          signal,
        ),
        id,
        "publish",
      );
      if (
        !context.eligible ||
        context.current.working.version !== row.working.version ||
        context.current.working.content_hash !== row.working.content_hash
      )
        throw conflict();
      const response = await dispatch(() =>
        contentWrite(
          `/api/admin/articles/${id}/actions`,
          "POST",
          {
            action: "publish",
            expected_revision: context.revision,
            expected_version: row.working.version,
            expected_hash: row.working.content_hash,
          },
          signal,
        ),
      );
      const updated = parseSavedArticle(response.data, id);
      if (
        updated.working_state !== "published" ||
        updated.published?.content_hash !== row.working.content_hash
      )
        throw new Error("Publication requires a fresh read.");
      if (!signal.aborted) saved();
    });
  return (
    <ContentPage title={t("content.workspace")}>
      <Card>
        <CardBody>
          <div className="d-flex flex-wrap gap-2 align-items-center">
            <Link className="btn btn-light" to="/articles">
              {t("content.backArticles")}
            </Link>
            <button
              type="button"
              className="btn btn-primary"
              disabled={
                !row || !!row.archived_at || uncertain || editing || direct.busy || direct.uncertain
              }
              onClick={() => setEditing(true)}
            >
              {t("content.editDraft")}
            </button>
            {editorialActions
              .filter((v) => v !== "copy_version")
              .map((value) => (
                <button
                  key={value}
                  type="button"
                  className={value === "archive" ? "btn btn-soft-danger" : "btn btn-soft-primary"}
                  disabled={
                    !row ||
                    !!row.archived_at ||
                    uncertain ||
                    editing ||
                    direct.busy ||
                    direct.uncertain ||
                    !!action ||
                    (value !== "archive" &&
                      row.working_state !==
                        (
                          { submit: "draft", review: "in_review", publish: "reviewed" } as Record<
                            string,
                            string
                          >
                        )[value])
                  }
                  onClick={() =>
                    value === "publish" ? void publish() : setAction({ action: value })
                  }
                >
                  {t(`content.action.${value}`)}
                </button>
              ))}
            <button
              type="button"
              className="btn btn-light"
              disabled={!valid || result.busy || editing || direct.busy}
              onClick={() => {
                direct.reset();
                result.refresh();
              }}
            >
              {t("adminReservations.refresh")}
            </button>
          </div>
          {uncertain || direct.failure ? (
            <output className="text-muted small">
              {t(`content.operation.${uncertain ? "uncertain" : direct.failure}`)}
            </output>
          ) : null}
          {!valid ? (
            <p role="alert" className="alert alert-warning">
              {t("content.invalidId")}
            </p>
          ) : null}
          <ContentState busy={result.busy} error={result.error} />
        </CardBody>
      </Card>
      {editing ? (
        <ArticleEditor
          key={id + ":" + epoch}
          id={id}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEpoch((value) => value + 1);
            result.refresh();
          }}
          onUncertain={() => setUncertain(true)}
        />
      ) : row ? (
        <>
          <Row data-article-boxes>
            <DetailBox
              id="article-identity"
              title={t("content.record")}
              icon="ri-article-line"
              fields={[
                [t("content.slug"), row.slug],
                [t("content.state"), t(`content.state.${row.status}`)],
                [t("content.actor"), row.author.name],
                [t("content.updated"), <ContentDate key="updated" value={row.updated_at} />],
              ]}
            />
            <DetailBox
              id="article-publication"
              title={t("content.publication")}
              icon="ri-shield-check-line"
              fields={[
                [t("content.workingVersion"), row.working.version],
                [t("content.publishedVersion"), row.published?.version ?? "—"],
                [t("content.reviewer"), row.review?.actor.name ?? "—"],
                [
                  t("content.reviewedAt"),
                  <ContentDate key="reviewed" value={row.review?.recorded_at ?? null} />,
                ],
              ]}
            >
              <p className="text-muted small">{t("content.editorialNotice")}</p>
            </DetailBox>
          </Row>
          {row.scheduling_enabled ? (
            <ArticleSchedule
              key={`${id}:${epoch}`}
              id={id}
              disabled={uncertain || !!action}
              onSaved={saved}
              onUncertain={() => setUncertain(true)}
            />
          ) : null}
          <Card>
            <CardHeader className="d-flex gap-2 flex-wrap align-items-center">
              <h5 className="card-title mb-0 flex-grow-1">{t("content.preview")}</h5>
              <button
                type="button"
                className={!showPublished ? "btn btn-primary" : "btn btn-light"}
                aria-pressed={!showPublished}
                onClick={() => setShowPublished(false)}
              >
                {t("content.workingCopy")}
              </button>
              <button
                type="button"
                className={showPublished ? "btn btn-primary" : "btn btn-light"}
                aria-pressed={showPublished}
                disabled={!row.published}
                onClick={() => setShowPublished(true)}
              >
                {t("content.publishedCopy")}
              </button>
            </CardHeader>
            <CardBody>
              <Preview
                key={(showPublished && row.published ? row.published : row.working).id}
                version={showPublished && row.published ? row.published : row.working}
                sourceThumbnail={sourceThumbnail(row)}
                sapibaImported={row.sapiba_imported}
              />
            </CardBody>
          </Card>
          <ArticleHistory
            key={id + ":" + epoch}
            id={id}
            workingVersion={row.working.version}
            sapibaImported={row.sapiba_imported}
            archived={!!row.archived_at}
            uncertain={uncertain || direct.busy || direct.uncertain}
            onAction={(source) => setAction({ action: "copy_version", source })}
          />
        </>
      ) : null}
      {action ? (
        <EditorialModal
          id={id}
          action={action.action}
          source={action.source}
          sapibaImported={row?.sapiba_imported}
          onClose={() => setAction(null)}
          onSaved={saved}
          onUncertain={() => setUncertain(true)}
        />
      ) : null}
    </ContentPage>
  );
}
export function ArticleWorkspace() {
  const { articleId = "" } = useParams();
  return (
    <ContentAccess>
      <WorkspaceSession key={articleId} id={articleId} />
    </ContentAccess>
  );
}
function NewArticleSession() {
  const { hospitalSite } = useSiteAppearance();
  const { t } = useTranslation();
  const navigate = useNavigate();
  return (
    <ContentPage title={t("content.newArticle")}>
      {hospitalSite && <p className="text-muted">{t("content.hospitalPublicationScope")}</p>}
      <ArticleEditor
        id={null}
        onClose={() => navigate("/articles")}
        onSaved={(id) => navigate(`/articles/${id}?edit=1`)}
        onUncertain={() => {
          /* editor retains delivery guard until explicit refresh */
        }}
      />
    </ContentPage>
  );
}
export function NewArticle() {
  return (
    <ContentAccess>
      <NewArticleSession />
    </ContentAccess>
  );
}
