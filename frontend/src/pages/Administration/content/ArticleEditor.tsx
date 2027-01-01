import {
  formatProductNumber,
  normalizeProductLocale,
} from "../../../modules/checkupino/preferences/localization";
import { useState, useCallback } from "react";
import { useTranslation } from "react-i18next";
import {
  Card,
  CardBody,
  CardHeader,
  Col,
  Row,
  TabContent,
  TabPane,
  Accordion,
  AccordionItem,
  AccordionBody,
} from "reactstrap";
import { Link, useHref } from "react-router-dom";
import { useShellAuth } from "../../../Layouts/ShellAuthContext";
import { openPreviewTab } from "../../../modules/checkupino/preview/previewTab";
import { SolarDateTimeInput } from "../../../modules/checkupino/forms";
import { useDirectAction } from "../../../modules/checkupino/content/useDirectAction";
import LanguageTabs from "./LanguageTabs";
import type { ArticlePreviewPayload } from "./PatientDraftPreview";
import {
  articleLanguages,
  legacyArticleLanguages,
  isArticleLanguage,
  articleDirection,
  type ArticleLanguage,
} from "../../../modules/checkupino/content/audience";
import ArticleSeoFields from "./ArticleSeoFields";
import { emptySeo, validSeo, type ArticleSeo } from "../../../modules/checkupino/content/seo";
import {
  publicationTimezone,
  validPublicationInput,
} from "../../../modules/checkupino/content/publication";
import "./ArticleEditor.css";
import ArticleRichTextEditor, { type ArticleImageInserter } from "./ArticleRichTextEditor";
import ArticleFileManager from "./ArticleFileManager";
import {
  imageUrl,
  sourceThumbnail,
  type ArticleImage,
} from "../../../modules/checkupino/content/media";
import { articleImageIds } from "./articleRichHtml";
import { stageArticlePdf } from "../../../modules/checkupino/content/pdfUploads";
import { parseScheduleResult } from "../../../modules/checkupino/content/schedules";
import {
  contentWrite,
  readContent,
  parseDraftContext,
  parseSavedArticle,
  conflict,
  localizedText,
  type ArticleTerm,
  type DraftContext,
} from "../../../modules/checkupino/content/api";
import { ContentState, TaxonomyPicker, useContent } from "./Shared";
import {
  ARTICLE_BODY_LIMITS,
  LEGACY_ARTICLE_WRITE_LIMITS,
  validArticleBody,
  type ArticleBodyLimits,
} from "../../../modules/checkupino/content/bodyPolicy";

type Translation = { title: string; summary: string; body_html: string; seo: ArticleSeo };
export type DraftFields = {
  slug: string;
  translations: Partial<Record<ArticleLanguage, Translation>>;
  audience_language?: ArticleLanguage;
  taxonomy: ArticleTerm[];
  health: string[];
  sources: { url: string; label: string }[];
  publication?: string;
  thumbnail: { asset: ArticleImage; alt: { en: string; fa: string; ar?: string } } | null;
  inline: { asset: ArticleImage; language: ArticleLanguage }[];
};
const emptyTranslation = (): Translation => ({
  title: "",
  summary: "",
  body_html: "",
  seo: emptySeo(),
});
export const draftFields = (context: DraftContext): DraftFields => {
  const current = context.current;
  return {
    slug: current?.slug ?? "",
    audience_language: context.translation_presence_enabled
      ? undefined
      : current?.working.audience_language,
    translations: current
      ? Object.fromEntries(
          Object.entries(current.working.translations).map(([lang, value]) => [
            lang,
            { ...value, body_html: value.body_html ?? "", seo: value.seo ?? emptySeo() },
          ]),
        )
      : context.audience_enabled
        ? {}
        : { en: emptyTranslation(), fa: emptyTranslation() },
    taxonomy: current?.working.taxonomy ?? [],
    health: current?.working.health_references?.map((v) => v.id) ?? [],
    sources: current?.working.source_links ?? [],
    thumbnail: current?.working.presentation?.thumbnail ?? null,
    inline: current?.working.presentation?.inline ?? [],
    publication:
      context.presentation_enabled || current?.working.presentation !== undefined
        ? (current?.working.presentation?.publication?.local_time ?? "")
        : undefined,
  };
};
const characters = (v: string) => Array.from(v).length;
const usedInline = (fields: DraftFields) =>
  fields.inline.filter((ref) =>
    articleImageIds(fields.translations[ref.language]?.body_html ?? "").includes(ref.asset.id),
  );
export const validDraftFields = (
  fields: DraftFields,
  limits: ArticleBodyLimits = ARTICLE_BODY_LIMITS,
) =>
  (fields.publication === undefined || validPublicationInput(fields.publication)) &&
  usedInline(fields).length <= 30 &&
  (!fields.thumbnail ||
    Object.values(fields.thumbnail.alt).every(
      // oxlint-disable-next-line eslint/no-control-regex -- Explicitly reject control characters in alt text.
      (value) => characters(value) <= 255 && !/[\x00-\x1f\x7f]/.test(value),
    )) &&
  /^[a-z0-9][a-z0-9-]{1,158}[a-z0-9]$/.test(fields.slug) &&
  Object.values(fields.translations).every(
    (v) =>
      characters(v.title) <= 200 &&
      characters(v.summary) <= 1000 &&
      validSeo(v.seo) &&
      validArticleBody(v.body_html, limits),
  ) &&
  fields.taxonomy.length <= 30 &&
  fields.taxonomy.every((v) => v.is_active && v.currently_active !== false) &&
  fields.sources.length <= 20 &&
  fields.sources.every((v) => {
    try {
      const u = new URL(v.url);
      return (
        u.protocol === "https:" &&
        !u.username &&
        !u.password &&
        v.label.trim().length > 0 &&
        characters(v.label) <= 200 &&
        characters(v.url) <= 2048
      );
    } catch {
      return false;
    }
  }) &&
  new Set(fields.sources.map((v) => v.url)).size === fields.sources.length;

export default function ArticleEditor({
  id,
  onClose,
  onSaved,
  onUncertain,
}: {
  readonly id: string | null;
  readonly onClose: () => void;
  readonly onSaved: (id: string) => void;
  readonly onUncertain: () => void;
}) {
  const { t, i18n } = useTranslation();
  const lang = normalizeProductLocale(i18n.resolvedLanguage);
  const path = `/api/admin/articles${id ? "/" + id : ""}`;
  const contextRead = useContent(path + "/write-context", {}, (wire) =>
    parseDraftContext(wire, id),
  );
  const [fields, setFields] = useState<DraftFields | null>(null);
  const [pdfFile, setPdfFile] = useState<{ file: File; language: ArticleLanguage } | null>(null);
  const [pdfError, setPdfError] = useState(false);
  const [tab, setTab] = useState<ArticleLanguage>(lang);
  const [hiddenTranslations, setHiddenTranslations] = useState<
    Partial<Record<ArticleLanguage, boolean>>
  >({});
  const [ready, setReady] = useState<Record<string, boolean | null>>({});
  const direct = useDirectAction(onUncertain);
  const saving = direct.busy;
  const [previewBlocked, setPreviewBlocked] = useState(false);
  const { userProfile } = useShellAuth();
  const [seoOpen, setSeoOpen] = useState("");
  const [intent, setIntent] = useState<"draft" | "publish" | "schedule">("draft");
  const [importReviewed, setImportReviewed] = useState<{
    fields: typeof fields;
    hidden: typeof hiddenTranslations;
    pdf: typeof pdfFile;
    intent: typeof intent;
    digest: string;
  } | null>(null);
  const [mediaTarget, setMediaTarget] = useState<
    { language: ArticleLanguage; insert: ArticleImageInserter } | "thumbnail" | null
  >(null);
  const closeMedia = useCallback(() => setMediaTarget(null), []);
  const uncertain = direct.uncertain;
  const readyEn = useCallback(
    (value: boolean | null) => setReady((v) => ({ ...v, en: value })),
    [],
  );
  const readyFa = useCallback(
    (value: boolean | null) => setReady((v) => ({ ...v, fa: value })),
    [],
  );
  const readyAr = useCallback(
    (value: boolean | null) => setReady((v) => ({ ...v, ar: value })),
    [],
  );
  const context = contextRead.data;
  const importHold = context?.import_publication_hold;
  const importConfirmed =
    !!importHold?.reconcilable &&
    importReviewed?.fields === fields &&
    importReviewed?.hidden === hiddenTranslations &&
    importReviewed?.pdf === pdfFile &&
    importReviewed?.intent === intent &&
    importReviewed?.digest === importHold.digest;
  const patientRef = context?.patient_article_ref;
  const readerPath = "/my/articles/" + (patientRef ?? "preview");
  const readerHref = useHref(readerPath);
  const previewLanguage = fields?.audience_language ?? tab;
  const savedPreviewAttachment =
    context?.pdf_preview_enabled && context.current
      ? context.pdf_attachments?.find((attachment) => attachment.language === previewLanguage)
      : undefined;
  const privatePdf =
    savedPreviewAttachment && context?.current
      ? {
          articleId: context.current.id,
          versionId: context.current.working.id,
          attachment: savedPreviewAttachment,
        }
      : undefined;
  const hadLocalPdf = pdfFile?.language === previewLanguage;
  const hasPatientVersion = !!(
    patientRef &&
    context?.current?.published &&
    !context.current.archived_at &&
    !privatePdf &&
    !hadLocalPdf
  );
  const languages =
    context?.audience_enabled || (context?.current?.working.schema_version ?? 0) >= 4
      ? articleLanguages
      : legacyArticleLanguages;
  const presenceMode = context?.translation_presence_enabled === true;
  const audienceMode = context?.audience_enabled === true && !presenceMode;
  const editorLanguages: readonly ArticleLanguage[] = presenceMode
    ? [tab]
    : audienceMode
      ? fields?.audience_language
        ? [fields.audience_language]
        : []
      : languages;
  const importedCover = sourceThumbnail(context?.current);
  const editorThumbnail = fields?.thumbnail
    ? {
        src: imageUrl(fields.thumbnail.asset.id),
        width: fields.thumbnail.asset.width,
        height: fields.thumbnail.asset.height,
        srcSet: undefined,
      }
    : importedCover;
  const [loaded, setLoaded] = useState<typeof context>();
  if (context && loaded !== context) {
    setLoaded(context);
    const initial = draftFields(context);
    const initialTab = presenceMode
      ? initial.translations[lang] || !context.current
        ? lang
        : (articleLanguages.find((language) => !!initial.translations[language]) ?? lang)
      : (context.current?.working.audience_language ??
        (lang === "ar" && !context.audience_enabled ? "en" : lang));
    if (presenceMode && !initial.translations[initialTab])
      initial.translations[initialTab] = emptyTranslation();
    setFields(initial);
    setTab(initialTab);
    setHiddenTranslations({});
    setReady({});
    setMediaTarget(null);
    setPdfFile(null);
    setPdfError(false);
    setImportReviewed(null);
  }
  const chooseTab = (next: ArticleLanguage) => {
    setTab(next);
    if (presenceMode)
      setFields((old) =>
        old && !old.translations[next]
          ? { ...old, translations: { ...old.translations, [next]: emptyTranslation() } }
          : old,
      );
  };
  const update = <K extends keyof Translation>(
    language: ArticleLanguage,
    key: K,
    value: Translation[K],
  ) =>
    setFields((old) =>
      old
        ? {
            ...old,
            translations: {
              ...old.translations,
              [language]: { ...(old.translations[language] ?? emptyTranslation()), [key]: value },
            },
          }
        : old,
    );
  const editable =
    !!context &&
    !!fields &&
    !contextRead.busy &&
    !contextRead.error &&
    (id ? context.can_update : context.can_create) &&
    ((context.current?.working.schema_version ?? 0) < 4 || context.audience_enabled === true);
  const valid =
    editable &&
    !!fields &&
    validDraftFields(fields, context?.limits ?? LEGACY_ARTICLE_WRITE_LIMITS) &&
    !pdfError &&
    (!pdfFile ||
      (!!context?.pdf_upload_max_bytes &&
        pdfFile.file.size <= context.pdf_upload_max_bytes &&
        !!fields.translations[pdfFile.language] &&
        !hiddenTranslations[pdfFile.language] &&
        (!audienceMode || fields.audience_language === pdfFile.language))) &&
    (presenceMode
      ? ready[tab] === true
      : audienceMode
        ? !!fields.audience_language && ready[fields.audience_language] === true
        : Object.keys(fields.translations).every((v) => ready[v] === true)) &&
    (!audienceMode || !!fields.audience_language) &&
    (intent === "draft" ||
      (!!context?.composer_enabled &&
        (audienceMode
          ? [fields.audience_language ? fields.translations[fields.audience_language] : undefined]
          : Object.values(fields.translations)
        ).some(
          (value) =>
            value?.title.trim() &&
            value.body_html
              .replace(/<[^>]*>/g, "")
              .replace(/&nbsp;/g, " ")
              .trim(),
        ))) &&
    (intent !== "schedule" || (!!context?.scheduling_available && !!fields.publication)) &&
    (intent === "draft" || !importHold || importConfirmed);
  const actionLabel = intent === "draft" ? "content.saveDraft" : `content.composer.${intent}`;
  const save = async () => {
    if (!valid || !context || !fields || uncertain || saving) return;
    await direct.run(async ({ signal, dispatch }) => {
      const fresh = parseDraftContext(await readContent(path + "/write-context", {}, signal), id);
      if (
        fresh.revision !== context.revision ||
        !!fresh.audience_enabled !== !!context.audience_enabled ||
        !!fresh.translation_presence_enabled !== !!context.translation_presence_enabled ||
        fresh.import_publication_hold?.digest !== importHold?.digest ||
        fresh.import_publication_hold?.reconcilable !== importHold?.reconcilable ||
        !validDraftFields(fields, fresh.limits ?? LEGACY_ARTICLE_WRITE_LIMITS) ||
        !(id ? fresh.can_update : fresh.can_create) ||
        (intent !== "draft" && !fresh.composer_enabled) ||
        (intent === "schedule" && !fresh.scheduling_available)
      )
        throw conflict();
      const pdfUpload = pdfFile
        ? await dispatch(() => stageArticlePdf(pdfFile.file, pdfFile.language, signal))
        : null;
      const body = {
        ...(pdfUpload ? { pdf_upload_id: pdfUpload.id } : {}),
        slug: fields.slug,
        ...(audienceMode ? { audience_language: fields.audience_language } : {}),
        translations: Object.fromEntries(
          languages.flatMap((language) => {
            const value = fields.translations[language];
            if (
              !value ||
              ((presenceMode
                ? pdfFile?.language !== language
                : audienceMode
                  ? language !== fields.audience_language
                  : hiddenTranslations[language]) &&
                !context.current?.working.translations[language] &&
                ![value.title, value.summary, value.body_html, ...Object.values(value.seo)].some(
                  (text) => text.trim(),
                ))
            ) {
              return [];
            }
            return [[language, value]];
          }),
        ),
        taxonomy: fields.taxonomy.map(({ id, kind }) => ({ id, kind })),
        health_references: fields.health,
        source_links: fields.sources,
        expected_revision: context.revision,
        intent,
        ...(intent !== "draft" && importConfirmed ? { import_holds_reconciled: true } : {}),
        ...(context.presentation_enabled || context.current?.working.presentation !== undefined
          ? {
              presentation: {
                publication: fields.publication
                  ? { local_time: fields.publication, timezone: publicationTimezone }
                  : null,
                thumbnail: fields.thumbnail
                  ? { id: fields.thumbnail.asset.id, alt: fields.thumbnail.alt }
                  : null,
                inline: usedInline(fields).map((ref) => ({
                  id: ref.asset.id,
                  language: ref.language,
                })),
              },
            }
          : {}),
      };
      if (
        new TextEncoder().encode(JSON.stringify(body)).length >
        (fresh.limits ?? LEGACY_ARTICLE_WRITE_LIMITS).json_bytes
      )
        throw new Error("Article request exceeds its bound.");
      const response = await dispatch(() => contentWrite(path, id ? "PUT" : "POST", body, signal));
      const row = parseSavedArticle(response.data, id ?? undefined);
      if (
        audienceMode &&
        (row.working.schema_version !== 4 ||
          row.working.audience_language !== fields.audience_language)
      )
        throw new Error("Article audience result requires a fresh read.");
      if (
        presenceMode &&
        (row.working.schema_version !== 5 || row.working.audience_language !== undefined)
      )
        throw new Error("Article language-presence result requires a fresh read.");
      if (
        intent === "publish" &&
        (row.working_state !== "published" ||
          row.published?.content_hash !== row.working.content_hash)
      )
        throw new Error("Publication result requires a fresh read.");
      if (intent === "schedule") {
        const scheduled = parseScheduleResult(response.data, row.id);
        if (scheduled.status !== "armed" || scheduled.content_hash !== row.working.content_hash)
          throw new Error("Schedule result requires a fresh read.");
      }
      if (!signal.aborted) onSaved(row.id);
    });
  };
  if (contextRead.error)
    return (
      <Card data-article-editor>
        <CardBody>
          <h5>{t("content.newArticle")}</h5>
          <output className="text-muted small d-block mb-2">
            {t("content.authoringUnavailable")}
          </output>
          <div className="d-flex flex-wrap gap-2">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                direct.reset();
                contextRead.refresh();
              }}
            >
              {t("adminReservations.refresh")}
            </button>
            <button type="button" className="btn btn-light" onClick={onClose}>
              {t("content.cancel")}
            </button>
          </div>
        </CardBody>
      </Card>
    );
  return (
    <div data-article-editor>
      <ContentState busy={contextRead.busy} error={false} />
      {direct.failure ? (
        <output className="text-muted small">{t(`content.operation.${direct.failure}`)}</output>
      ) : null}

      <Row>
        <Col lg={8} data-article-content-column>
          <fieldset className="border-0 p-0 m-0" disabled={!editable || uncertain || saving}>
            {audienceMode && (
              <Card data-article-audience>
                <CardBody>
                  <label className="form-label" htmlFor="article-audience">
                    {t("content.audience.label")}
                  </label>
                  <select
                    id="article-audience"
                    className="form-select"
                    value={fields?.audience_language ?? ""}
                    onChange={(event) => {
                      const selected = event.target.value;
                      if (!isArticleLanguage(selected)) {
                        setFields((old) => (old ? { ...old, audience_language: undefined } : old));
                        setPdfFile(null);
                        setPdfError(false);
                        const input = document.getElementById("article-pdf-file");
                        if (input instanceof HTMLInputElement) input.value = "";
                        return;
                      }
                      setTab(selected);
                      setPdfFile((old) => (old ? { ...old, language: selected } : old));
                      setFields((old) =>
                        old
                          ? {
                              ...old,
                              audience_language: selected,
                              translations: {
                                ...old.translations,
                                [selected]: old.translations[selected] ?? emptyTranslation(),
                              },
                            }
                          : old,
                      );
                    }}
                  >
                    <option value="">{t("content.audience.choose")}</option>
                    {articleLanguages.map((language) => (
                      <option key={language} value={language}>
                        {t(`content.language.${language}`)}
                      </option>
                    ))}
                  </select>
                  <p className="form-text mb-0">{t("content.audience.hint")}</p>
                  <p className="text-muted small mb-0 mt-1">{t("content.audience.draftHint")}</p>
                </CardBody>
              </Card>
            )}
            {(!audienceMode || !!fields?.audience_language) && (
              <>
                <Card>
                  {!audienceMode && (
                    <CardHeader>
                      <LanguageTabs
                        id="article-content"
                        active={tab}
                        onChange={chooseTab}
                        languages={languages}
                        disabled={!editable || uncertain || saving}
                      />
                    </CardHeader>
                  )}
                  <CardBody>
                    {!audienceMode && (
                      <p className="text-muted">
                        {t(presenceMode ? "content.languagePresence.hint" : "content.draftHint")}
                      </p>
                    )}
                    <TabContent activeTab={tab}>
                      {editorLanguages.map((language) => (
                        <TabPane
                          key={language}
                          tabId={language}
                          id={`article-content-pane-${language}`}
                          role={audienceMode ? undefined : "tabpanel"}
                          aria-labelledby={
                            audienceMode ? undefined : `article-content-tab-${language}`
                          }
                          hidden={tab !== language}
                        >
                          {!audienceMode && !presenceMode && (
                            <label className="form-check mb-3">
                              <input
                                type="checkbox"
                                className="form-check-input"
                                checked={
                                  !!fields?.translations[language] && !hiddenTranslations[language]
                                }
                                onChange={(event) => {
                                  const checked = event.target.checked;
                                  setHiddenTranslations((old) => ({
                                    ...old,
                                    [language]: !checked,
                                  }));
                                  if (!checked || fields?.translations[language]) return;
                                  setFields((old) =>
                                    old
                                      ? {
                                          ...old,
                                          translations: {
                                            ...old.translations,
                                            [language]: emptyTranslation(),
                                          },
                                        }
                                      : old,
                                  );
                                }}
                              />
                              <span className="form-check-label">
                                {t("content.includeTranslation", {
                                  language: t(`content.language.${language}`),
                                })}
                              </span>
                            </label>
                          )}
                          {fields?.translations[language] ? (
                            <div
                              lang={language}
                              dir={articleDirection(language)}
                              hidden={!audienceMode && hiddenTranslations[language]}
                            >
                              <div className="mb-3">
                                <label className="form-label" htmlFor={`article-title-${language}`}>
                                  {t("content.title")}
                                </label>
                                <input
                                  id={`article-title-${language}`}
                                  className="form-control"
                                  maxLength={400}
                                  value={fields.translations[language].title}
                                  onChange={(event) =>
                                    update(language, "title", event.target.value)
                                  }
                                />
                                <small className="text-muted">
                                  <bdi dir="ltr">
                                    {formatProductNumber(
                                      characters(fields.translations[language].title),
                                      lang,
                                    )}{" "}
                                    / {formatProductNumber(200, lang)}
                                  </bdi>
                                </small>
                              </div>
                              {tab === language ? (
                                <div className="mb-3">
                                  <label className="form-label" htmlFor="article-slug">
                                    {t("content.slug")}
                                  </label>
                                  <input
                                    id="article-slug"
                                    dir="ltr"
                                    lang="en"
                                    className="form-control"
                                    maxLength={160}
                                    disabled={!context?.can_edit_slug}
                                    value={fields.slug}
                                    onChange={(event) =>
                                      setFields((value) =>
                                        value ? { ...value, slug: event.target.value } : value,
                                      )
                                    }
                                  />
                                  <small className="text-muted d-block mt-1">
                                    {t("content.slugHint")}
                                  </small>
                                </div>
                              ) : null}
                              <ArticleRichTextEditor
                                key={`${context?.revision}-${language}-${lang}`}
                                id={`article-body-${language}`}
                                label={t("content.body")}
                                value={fields.translations[language].body_html}
                                contentLocale={language}
                                images={fields.inline
                                  .filter((ref) => ref.language === language)
                                  .map((ref) => ref.asset.id)}
                                onBrowse={(insert) => setMediaTarget({ language, insert })}
                                disabled={!editable || uncertain || saving}
                                onChange={(html) =>
                                  setFields((old) =>
                                    old
                                      ? {
                                          ...old,
                                          translations: {
                                            ...old.translations,
                                            [language]: {
                                              ...(old.translations[language] ?? emptyTranslation()),
                                              body_html: html,
                                            },
                                          },
                                        }
                                      : old,
                                  )
                                }
                                onValidityChange={
                                  language === "en"
                                    ? readyEn
                                    : language === "fa"
                                      ? readyFa
                                      : readyAr
                                }
                              />
                            </div>
                          ) : null}
                        </TabPane>
                      ))}
                    </TabContent>
                  </CardBody>
                </Card>
                <Accordion
                  open={seoOpen}
                  toggle={(value: string) => setSeoOpen((old) => (old === value ? "" : value))}
                  className="mb-4"
                  data-article-seo
                >
                  <AccordionItem>
                    <h2 className="accordion-header">
                      <button
                        id="article-seo-toggle"
                        type="button"
                        className={"accordion-button" + (seoOpen ? "" : " collapsed")}
                        aria-expanded={seoOpen === "article-seo"}
                        aria-controls="article-seo-body"
                        onClick={() => setSeoOpen((value) => (value ? "" : "article-seo"))}
                      >
                        {t("content.seo.heading")}
                      </button>
                    </h2>
                    <AccordionBody
                      accordionId="article-seo"
                      id="article-seo-body"
                      aria-labelledby="article-seo-toggle"
                      hidden={!seoOpen}
                    >
                      <p className="text-muted small">{t("content.seo.guidance")}</p>
                      {!audienceMode && !presenceMode && (
                        <>
                          <label className="form-label" htmlFor="article-seo-language">
                            {t("content.contentLanguage")}
                          </label>
                          <select
                            id="article-seo-language"
                            className="form-select mb-3"
                            value={tab}
                            onChange={(event) => {
                              if (
                                isArticleLanguage(event.target.value) &&
                                languages.some((value) => value === event.target.value)
                              )
                                setTab(event.target.value);
                            }}
                          >
                            {languages.map((language) => (
                              <option key={language} value={language}>
                                {t(`content.language.${language}`)}
                              </option>
                            ))}
                          </select>
                        </>
                      )}
                      <div className="mt-3">
                        {editorLanguages.map((language) => (
                          <div
                            key={language}
                            hidden={tab !== language || hiddenTranslations[language]}
                          >
                            {fields?.translations[language] ? (
                              <ArticleSeoFields
                                language={language}
                                value={fields.translations[language].seo}
                                onChange={(value) => update(language, "seo", value)}
                              />
                            ) : (
                              <p>{t("content.noTranslation")}</p>
                            )}
                          </div>
                        ))}
                      </div>
                    </AccordionBody>
                  </AccordionItem>
                </Accordion>
              </>
            )}
          </fieldset>
        </Col>
        <Col lg={4} data-article-sidebar>
          <Card>
            <CardHeader>
              <h5 className="card-title mb-0">{t("content.composer.publication")}</h5>
            </CardHeader>
            <CardBody>
              <span className="badge bg-warning-subtle text-warning mb-3">
                {t(`content.state.${context?.current?.status ?? "draft"}`)}
              </span>
              <label className="form-label d-block" htmlFor="article-publication-action">
                {t("content.composer.action")}
              </label>
              <select
                id="article-publication-action"
                className="form-select mb-3"
                value={intent}
                disabled={!editable || uncertain || saving}
                onChange={(event) => {
                  setIntent(event.target.value as "draft" | "publish" | "schedule");
                  setImportReviewed(null);
                }}
              >
                <option value="draft">{t("content.composer.draft")}</option>
                <option value="publish">{t("content.composer.publish")}</option>
                <option value="schedule">{t("content.composer.schedule")}</option>
              </select>
              <p className="text-muted small">{t(`content.composer.hint.${intent}`)}</p>
              {intent === "schedule" ? (
                <div className="mb-3">
                  <label className="form-label" htmlFor="article-publish-on">
                    {t("content.schedule.publishOn")}
                  </label>
                  <SolarDateTimeInput
                    id="article-publish-on"
                    locale={lang}
                    value={fields?.publication ?? ""}
                    aria-describedby="article-publish-on-hint"
                    disabled={!editable || uncertain || saving}
                    onValueChange={(publication) =>
                      setFields((value) => (value ? { ...value, publication } : value))
                    }
                  />
                  <p id="article-publish-on-hint" className="text-muted small mt-2">
                    {t("content.composer.tehranHint")}
                  </p>
                  {!context?.scheduling_available ? (
                    <output className="text-muted small">
                      {t("content.composer.scheduleUnavailable")}
                    </output>
                  ) : null}
                </div>
              ) : null}
              {intent !== "draft" && importHold && (
                <div className="alert alert-warning">
                  <h6>{t("content.importHold.title")}</h6>
                  <p className="small mb-2">{t("content.importHold.detail")}</p>
                  {importHold.codes.length > 0 && (
                    <ul className="small mb-3">
                      {importHold.codes.map((code) => (
                        <li key={code}>{t(`content.importHold.code.${code}`)}</li>
                      ))}
                    </ul>
                  )}
                  {importHold.reconcilable ? (
                    <label className="form-check d-block">
                      <input
                        className="form-check-input"
                        type="checkbox"
                        checked={importConfirmed}
                        disabled={!editable || uncertain || saving}
                        onChange={(event) =>
                          setImportReviewed(
                            event.target.checked
                              ? {
                                  fields,
                                  hidden: hiddenTranslations,
                                  pdf: pdfFile,
                                  intent,
                                  digest: importHold.digest,
                                }
                              : null,
                          )
                        }
                      />
                      <span className="form-check-label">
                        {t("content.importHold.acknowledge")}
                      </span>
                    </label>
                  ) : (
                    <p className="small mb-0">{t("content.importHold.unavailable")}</p>
                  )}
                </div>
              )}
              {!valid && editable ? <p className="text-muted">{t("content.draftLimits")}</p> : null}
              <div className="d-flex flex-wrap align-items-center gap-2" data-article-actions>
                <button
                  type="button"
                  className="btn btn-success"
                  disabled={!valid || uncertain || saving}
                  onClick={() => void save()}
                >
                  <i className="ri-save-line me-1" aria-hidden="true" />
                  {t(actionLabel)}
                </button>
                <button type="button" className="btn btn-light" disabled={saving} onClick={onClose}>
                  {t("content.cancel")}
                </button>
                {hasPatientVersion ? (
                  <Link
                    className="btn btn-outline-info"
                    to={readerPath}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <i className="ri-eye-line me-1" aria-hidden="true" />
                    {t("content.preview")}
                  </Link>
                ) : (
                  <button
                    type="button"
                    className="btn btn-outline-info"
                    disabled={!fields || saving || (audienceMode && !fields.audience_language)}
                    onClick={() => {
                      if (!fields) return;
                      const language = fields.audience_language ?? tab;
                      const payload: ArticlePreviewPayload = {
                        fields,
                        language,
                        author: context?.current?.author.name ?? userProfile?.name,
                        importedCover,
                        sapibaImported: context?.current?.sapiba_imported,
                        pdf: pdfFile?.language === language ? pdfFile.file : undefined,
                        privatePdf,
                      };
                      setPreviewBlocked(
                        !openPreviewTab(readerHref, "article", payload, userProfile?.public_id),
                      );
                    }}
                  >
                    <i className="ri-eye-line me-1" aria-hidden="true" />
                    {t("content.preview")}
                  </button>
                )}
              </div>
              {previewBlocked && (
                <p role="alert" className="text-warning mt-2">
                  {t("content.previewBlocked")}
                </p>
              )}
            </CardBody>
          </Card>
          <Card data-article-thumbnail>
            <CardHeader>
              <h5 className="card-title mb-0">{t("content.media.thumbnail")}</h5>
            </CardHeader>
            <CardBody>
              <div className="row g-3">
                <div className="col-12">
                  <button
                    type="button"
                    className="card card-body border w-100 text-center align-items-center mb-0"
                    disabled={!editable || uncertain || saving}
                    onClick={() => setMediaTarget("thumbnail")}
                  >
                    {editorThumbnail ? (
                      <img
                        className="img-fluid rounded"
                        style={{ maxHeight: 180, objectFit: "contain" }}
                        {...editorThumbnail}
                        sizes={
                          editorThumbnail.srcSet ? "(min-width: 992px) 240px, 80vw" : undefined
                        }
                        alt={
                          fields?.thumbnail?.alt[
                            fields?.audience_language ?? (presenceMode ? tab : lang)
                          ] ?? ""
                        }
                        referrerPolicy="origin"
                      />
                    ) : (
                      <i className="ri-image-add-line display-4 text-muted" aria-hidden="true" />
                    )}
                    <span className="mt-2">
                      {t(
                        fields?.thumbnail
                          ? "content.media.change"
                          : "content.media.chooseThumbnail",
                      )}
                    </span>
                  </button>
                </div>
                {fields?.thumbnail ? (
                  <>
                    {editorLanguages.map((language) => (
                      <div className="col-12" key={language}>
                        <label htmlFor={`article-thumbnail-alt-${language}`} className="form-label">
                          {t("content.media.alt", { language: t(`content.language.${language}`) })}
                        </label>
                        <input
                          id={`article-thumbnail-alt-${language}`}
                          className="form-control"
                          lang={language}
                          dir={articleDirection(language)}
                          value={fields.thumbnail?.alt[language] ?? ""}
                          maxLength={255}
                          disabled={!editable || uncertain || saving}
                          onChange={(event) =>
                            setFields((old) =>
                              old?.thumbnail
                                ? {
                                    ...old,
                                    thumbnail: {
                                      ...old.thumbnail,
                                      alt: { ...old.thumbnail.alt, [language]: event.target.value },
                                    },
                                  }
                                : old,
                            )
                          }
                        />
                      </div>
                    ))}
                    <div className="col-12">
                      <button
                        type="button"
                        className="btn btn-soft-danger"
                        disabled={!editable || uncertain || saving}
                        onClick={() =>
                          setFields((old) => (old ? { ...old, thumbnail: null } : old))
                        }
                      >
                        {t("content.media.remove")}
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="col-12">
                    <p className="small text-muted mb-0">{t("content.media.thumbnailHint")}</p>
                  </div>
                )}
              </div>
            </CardBody>
          </Card>
          <Card data-article-pdf-attachment>
            <CardHeader>
              <h5 className="card-title mb-0">
                {lang === "fa" ? "فایل PDF" : lang === "ar" ? "ملف PDF" : "PDF attachment"}
              </h5>
            </CardHeader>
            <CardBody>
              {(context?.pdf_attachments ?? []).map((attachment) => (
                <div className="small mb-2 text-break" key={attachment.id}>
                  <i className="ri-file-pdf-line me-1" aria-hidden="true" />
                  <bdi>{attachment.title}</bdi>
                  <span className="text-muted ms-1">
                    ({t(`content.language.${attachment.language}`)})
                  </span>
                </div>
              ))}
              <label className="form-label" htmlFor="article-pdf-file">
                {lang === "fa" ? "انتخاب فایل" : lang === "ar" ? "اختر الملف" : "Choose PDF file"}
              </label>
              <input
                id="article-pdf-file"
                className="form-control"
                type="file"
                accept=".pdf,application/pdf"
                disabled={
                  !editable ||
                  uncertain ||
                  saving ||
                  !context?.pdf_upload_max_bytes ||
                  (audienceMode && !fields?.audience_language)
                }
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  const valid =
                    !!file &&
                    /\.pdf$/i.test(file.name) &&
                    file.size >= 5 &&
                    file.size <= (context?.pdf_upload_max_bytes ?? 0);
                  setPdfError(!!file && !valid);
                  setPdfFile(valid ? { file, language: fields?.audience_language ?? tab } : null);
                }}
              />
              {context?.pdf_upload_max_bytes ? (
                <small className="text-muted d-block mt-2">
                  PDF ·{" "}
                  {formatProductNumber(Math.floor(context.pdf_upload_max_bytes / 1048576), lang)} MB
                </small>
              ) : null}
              {(pdfFile || pdfError) && (
                <div className="d-flex align-items-center gap-2 mt-2">
                  <small className="text-break">
                    {pdfFile && (
                      <>
                        <bdi>{pdfFile.file.name}</bdi> ({t(`content.language.${pdfFile.language}`)})
                      </>
                    )}
                  </small>
                  <button
                    type="button"
                    className="btn btn-sm btn-light"
                    disabled={saving || uncertain}
                    onClick={() => {
                      setPdfFile(null);
                      setPdfError(false);
                      const input = document.getElementById("article-pdf-file");
                      if (input instanceof HTMLInputElement) input.value = "";
                    }}
                  >
                    {t("content.cancel")}
                  </button>
                </div>
              )}
              {pdfError && (
                <p className="text-danger small mb-0 mt-2">
                  {lang === "fa"
                    ? "فایل PDF یا حجم آن نامعتبر است."
                    : lang === "ar"
                      ? "ملف PDF أو حجمه غير صالح."
                      : "Invalid PDF file or size."}
                </p>
              )}
            </CardBody>
          </Card>
          <Card data-article-organization>
            <CardHeader className="d-flex flex-wrap gap-2 align-items-center">
              <h5 className="card-title mb-0 flex-grow-1">{t("content.composer.organization")}</h5>
              <Link
                to="/article-taxonomies"
                target="_blank"
                rel="noopener noreferrer"
                className="link-primary"
              >
                {t("content.manageTerms")}
              </Link>
            </CardHeader>
            <CardBody>
              {(["category", "tag"] as const).map((kind) => (
                <div className="mb-3" key={kind}>
                  <h6>{t(`content.tabs.${kind}`)}</h6>
                  <TaxonomyPicker
                    ajaxPicker
                    disabled={!editable || uncertain || saving}
                    kind={kind}
                    selected={fields?.taxonomy.filter((term) => term.kind === kind) ?? []}
                    max={30 - (fields?.taxonomy.filter((term) => term.kind !== kind).length ?? 0)}
                    onChange={(terms) =>
                      setFields((value) =>
                        value
                          ? {
                              ...value,
                              taxonomy: [
                                ...value.taxonomy.filter((term) => term.kind !== kind),
                                ...terms,
                              ],
                            }
                          : value,
                      )
                    }
                  />
                </div>
              ))}
              <p className="text-muted small mb-0">{t("content.sharedTermsHint")}</p>
            </CardBody>
          </Card>
          <Card data-article-health-links>
            <details>
              <summary className="card-header">{t("content.medicalReferences")}</summary>
              <CardBody>
                <p className="text-muted">{t("content.medicalHint")}</p>
                <fieldset className="border-0 p-0 m-0" disabled={!editable || uncertain || saving}>
                  <div className="row g-2">
                    {context?.health_catalog.terms.map((term) => (
                      <div className="col-12" key={term.id}>
                        <label
                          className="form-check"
                          htmlFor={`article-health-${term.id}`}
                          aria-label={localizedText(term.labels, lang)}
                        >
                          <input
                            id={`article-health-${term.id}`}
                            className="form-check-input"
                            type="checkbox"
                            disabled={!term.active}
                            checked={fields?.health.includes(term.id) ?? false}
                            onChange={(event) =>
                              setFields((value) =>
                                value
                                  ? {
                                      ...value,
                                      health: event.target.checked
                                        ? [...value.health, term.id]
                                        : value.health.filter((id) => id !== term.id),
                                    }
                                  : value,
                              )
                            }
                          />
                          <span className="form-check-label">
                            <bdi>{localizedText(term.labels, lang)}</bdi>
                          </span>
                        </label>
                      </div>
                    ))}
                  </div>
                </fieldset>
              </CardBody>
            </details>
          </Card>
        </Col>
      </Row>
      <div className="d-flex flex-wrap gap-2 mb-4">
        <button
          type="button"
          className="btn btn-light"
          disabled={contextRead.busy || saving}
          onClick={contextRead.refresh}
        >
          {t("content.reloadDraft")}
        </button>
      </div>
      {mediaTarget && editable && !saving && !uncertain ? (
        <ArticleFileManager
          onClose={closeMedia}
          onSelect={(asset) => {
            if (mediaTarget === "thumbnail")
              setFields((old) =>
                old
                  ? {
                      ...old,
                      thumbnail: {
                        asset,
                        alt:
                          old.thumbnail?.alt ??
                          (context?.audience_enabled
                            ? { en: "", fa: "", ar: "" }
                            : { en: "", fa: "" }),
                      },
                    }
                  : old,
              );
            else {
              const { language, insert } = mediaTarget;
              setFields((old) =>
                old
                  ? {
                      ...old,
                      inline: [
                        ...old.inline.filter(
                          (ref) => ref.language !== language || ref.asset.id !== asset.id,
                        ),
                        { asset, language },
                      ],
                    }
                  : old,
              );
              insert(asset);
            }
            setMediaTarget(null);
          }}
        />
      ) : null}
    </div>
  );
}
