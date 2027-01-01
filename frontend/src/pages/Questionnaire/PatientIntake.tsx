import { useArticleAudience } from "../../modules/checkupino/patientArticles/audienceView";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { Card, CardBody, Col, Row } from "reactstrap";
import HealthAdvice from "../../Components/Common/HealthAdvice";
import { SolarDateInput, z } from "../../modules/checkupino/forms";
import {
  intakeForm,
  intakeList,
  intakeReceipt,
  intakeResult,
  missingIntakeAnswer,
  toggleIntakeChoice,
  visibleIntake,
  type IntakeAnswer,
  type IntakeAnswers,
  type IntakeDefinition,
  type IntakeHealthPromotion,
  type IntakeQuestion,
  type IntakeSection,
} from "../../modules/checkupino/questionnaire/intake";
import {
  formatProductNumber,
  bilingualSourceLocale,
  normalizeProductLocale,
  type ProductLocale,
} from "../../modules/checkupino/preferences/localization";
import { clinicalRequest } from "../../modules/checkupino/profiles/onboarding";
import {
  useClinicalRead,
  useClinicalWrite,
} from "../../modules/checkupino/profiles/useClinicalWrite";
import { ArticleCard } from "../PatientArticles";

type Form = z.infer<typeof intakeForm>;
type Receipt = z.infer<typeof intakeReceipt>;
const endpoint = "/api/my/health-intakes";
const onboardingEndpoint = "/api/admin/clinical-accounts";
type IntakeContext = Readonly<{ endpoint: string; operator: boolean }>;
const selfService: IntakeContext = { endpoint, operator: false };

export type OnboardingAnswers = Readonly<{
  answers: IntakeAnswers;
  consent: boolean;
}>;

export function PatientIntakeLink() {
  const { t } = useTranslation();
  const read = useClinicalRead(endpoint, intakeList);
  if (!read.data?.items.length) return null;
  const search =
    read.data.items.length === 1 ? "intake=" + read.data.items[0].public_id : "view=intake";

  return (
    <Link className="btn btn-soft-primary text-start" to={"/my/questionnaire?" + search}>
      <i className="ri-survey-line me-2" />
      {t("intake.title")}
    </Link>
  );
}

export function PatientIntakeList() {
  const { t } = useTranslation();
  const read = useClinicalRead(endpoint, intakeList);

  if (read.error) return <IntakeRetry retry={read.refetch} />;
  if (!read.data) return <output className="d-block mb-3">{t("adminManage.loading")}</output>;
  if (!read.data.items.length) return <p>{t("intake.empty")}</p>;

  return (
    <Row className="g-3">
      {read.data.items.map((item) => (
        <Col sm={6} xl={4} key={item.public_id}>
          <Card className="h-100">
            <CardBody>
              <h2 className="h5">{item.title}</h2>
              <Link className="btn btn-soft-primary" to={"?intake=" + item.public_id}>
                {t("intake.open")}
              </Link>
            </CardBody>
          </Card>
        </Col>
      ))}
    </Row>
  );
}

export function OnboardingPatientIntake({
  title,
  sections,
  identity,
  draft,
  onChange,
}: {
  readonly title: string;
  readonly sections: readonly IntakeSection[];
  readonly identity: IntakeAnswers;
  readonly draft: OnboardingAnswers;
  readonly onChange: (draft: OnboardingAnswers) => void;
}) {
  const { t, i18n } = useTranslation();
  const locale = normalizeProductLocale(i18n.resolvedLanguage);
  const identityKeys = Object.keys(identity);
  const optionalLabel = useId();

  return (
    <section className="border-top mt-4 pt-4">
      <div className="d-flex flex-wrap align-items-center gap-2 mb-3">
        <h2 className="h5 mb-0" aria-describedby={optionalLabel}>
          {title}
        </h2>
        <span id={optionalLabel} className="badge bg-secondary-subtle text-secondary">
          {t("intake.optional")}
        </span>
      </div>
      {sections.map((section) => {
        const questions = section.questions.filter(
          (question) => !identityKeys.includes(question.key),
        );
        if (!questions.length) return null;

        return (
          <div className="border rounded p-3 mb-3" key={section.key}>
            <h3 className="h6 mb-3">{section.label[bilingualSourceLocale(locale)]}</h3>
            <div className="row gx-4">
              {questions.map((question) => (
                <div className="col-md-6" key={question.key}>
                  <IntakeField
                    question={question}
                    value={draft.answers[question.key]}
                    locale={locale}
                    change={(value) =>
                      onChange({
                        ...draft,
                        answers: { ...draft.answers, [question.key]: value },
                      })
                    }
                  />
                </div>
              ))}
            </div>
          </div>
        );
      })}
      <label className="form-check mb-3">
        <input
          className="form-check-input"
          type="checkbox"
          checked={draft.consent}
          onChange={(event) => onChange({ ...draft, consent: event.target.checked })}
        />
        <span className="form-check-label">{t("intake.operatorConsent")}</span>
      </label>
    </section>
  );
}

export function OnboardingIntakeResults({
  patientId,
  receipt,
}: {
  readonly patientId: string;
  readonly receipt: Receipt;
}) {
  return (
    <IntakeResults
      receipt={receipt}
      context={{
        endpoint: onboardingEndpoint + "/" + patientId + "/health-intakes",
        operator: true,
      }}
    />
  );
}

export function IntakeRetry({ retry }: { readonly retry: () => void }) {
  const { t } = useTranslation();
  return (
    <p className="alert alert-warning" role="alert">
      {t("intake.unavailable")}{" "}
      <button className="btn btn-sm btn-light" type="button" onClick={retry}>
        {t("adminReservations.refresh")}
      </button>
    </p>
  );
}

function IntakeField({
  question,
  value,
  change,
  locale,
}: {
  readonly question: IntakeQuestion;
  readonly value?: IntakeAnswer;
  readonly change: (value: IntakeAnswer) => void;
  readonly locale: ProductLocale;
}) {
  const dateId = useId();
  if (question.type === "date") {
    return (
      <div className="mb-3">
        <label className="form-label" htmlFor={dateId}>
          {question.label[bilingualSourceLocale(locale)]}
        </label>
        <SolarDateInput
          id={dateId}
          locale={locale}
          value={typeof value === "string" ? value : ""}
          onValueChange={change}
        />
      </div>
    );
  }
  if (question.type === "single" || question.type === "multiple") {
    const selected = Array.isArray(value) ? value : [];
    return (
      <fieldset className="mb-4">
        <legend className="fs-15 fw-medium">{question.label[bilingualSourceLocale(locale)]}</legend>
        {question.choices?.map((choice) => (
          <label className="form-check d-block py-1" key={choice.key}>
            <input
              className="form-check-input"
              type={question.type === "single" ? "radio" : "checkbox"}
              name={question.key}
              checked={
                question.type === "single" ? value === choice.key : selected.includes(choice.key)
              }
              onChange={(event) =>
                change(
                  question.type === "single"
                    ? choice.key
                    : toggleIntakeChoice(question, selected, choice.key, event.target.checked),
                )
              }
            />
            <span className="form-check-label">{choice.label[bilingualSourceLocale(locale)]}</span>
          </label>
        ))}
      </fieldset>
    );
  }

  return (
    <label className="form-label d-block mb-3">
      {question.label[bilingualSourceLocale(locale)]}
      <input
        className="form-control mt-1"
        dir={question.type === "text" ? "auto" : "ltr"}
        type={question.type === "text" && question.key === "phone" ? "tel" : question.type}
        min={question.type === "number" ? 0 : undefined}
        step={question.type === "number" ? "0.01" : undefined}
        maxLength={question.type === "text" ? 500 : undefined}
        value={typeof value === "string" ? value : ""}
        onChange={(event) => change(event.target.value)}
      />
    </label>
  );
}

function HealthPromotionSummary({
  result,
  locale,
}: {
  readonly result: IntakeHealthPromotion;
  readonly locale: ProductLocale;
}) {
  const { t } = useTranslation();
  const titleId = useId();
  const metrics = [
    [t("intake.ageAtAssessment"), result.age_years, ""],
    [t("health.height"), result.height_cm, t("health.cm")],
    [t("health.weight"), result.weight_kg, t("health.kg")],
    [t("health.bmi"), result.bmi, ""],
  ] as const;

  return (
    <section className="mb-4" aria-labelledby={titleId}>
      <h3 id={titleId} className="h5">
        {t("intake.healthPromotion")}
      </h3>
      <dl className="row g-2 mb-3">
        {result.source && (
          <div className="col-md-6">
            <dt className="text-muted fw-normal">{t("intake.answerSource")}</dt>
            <dd className="mb-0">
              {t(result.source === "patient" ? "intake.sourcePatient" : "intake.sourceOperator")}
            </dd>
          </div>
        )}
        {result.readiness && (
          <div className="col-md-6">
            <dt className="text-muted fw-normal">{t("intake.readiness")}</dt>
            <dd className="mb-0">{result.readiness[bilingualSourceLocale(locale)]}</dd>
          </div>
        )}
      </dl>
      <dl className="row g-3 mb-3">
        {metrics.map(([label, value, unit]) => (
          <div className="col-6 col-lg-3" key={label}>
            <dt className="text-muted fw-normal">{label}</dt>
            <dd className="mb-0">
              {value === null
                ? t("intake.notRecorded")
                : [formatProductNumber(value, locale), unit].filter(Boolean).join(" ")}
            </dd>
          </div>
        ))}
      </dl>
      {result.reported_factors.length > 0 && (
        <>
          <h4 className="h6">{t("intake.reportedFactors")}</h4>
          <dl className="row g-3 mb-0">
            {result.reported_factors.map(({ key, question, answers }) => (
              <div className="col-md-6" key={key}>
                <dt className="small text-muted fw-normal">
                  {question[bilingualSourceLocale(locale)]}
                </dt>
                <dd className="mb-0">
                  {answers
                    .map((answer) => answer[bilingualSourceLocale(locale)])
                    .join(locale !== "en" ? "، " : ", ")}
                </dd>
              </div>
            ))}
          </dl>
        </>
      )}
    </section>
  );
}

function IntakeResults({
  receipt,
  retake,
  context,
}: {
  readonly receipt: Receipt;
  readonly retake?: () => void;
  readonly context: IntakeContext;
}) {
  const { t, i18n } = useTranslation();
  const locale = normalizeProductLocale(i18n.resolvedLanguage);
  const { language, labelQuery } = useArticleAudience();
  const read = useClinicalRead(
    context.endpoint +
      "/submissions/" +
      receipt.public_id +
      "/advice?language=" +
      language +
      (labelQuery.label_language ? "&label_language=" + labelQuery.label_language : "") +
      (context.operator ? "" : "&source_thumbnails=1"),
    intakeResult,
  );
  return (
    <>
      <Card>
        <CardBody>
          <output className="d-block mb-3">{t("intake.saved")}</output>
          <HealthAdvice guidance={read.data?.health_promotion?.guidance} />
          {read.data?.health_promotion && (
            <HealthPromotionSummary result={read.data.health_promotion} locale={locale} />
          )}
          {read.data && (read.data.needs.length > 0 || read.data.health_promotion) && (
            <>
              <h3 className="h5">{t("intake.needs")}</h3>
              {read.data.needs.length ? (
                <ul>
                  {read.data.needs.map((item, index) => (
                    <li key={index}>{item[bilingualSourceLocale(locale)]}</li>
                  ))}
                </ul>
              ) : (
                <p>
                  {read.data.health_promotion?.education_response?.[
                    bilingualSourceLocale(locale)
                  ] ?? t("intake.notRecorded")}
                </p>
              )}
            </>
          )}
          {retake && (
            <button className="btn btn-light" type="button" onClick={retake}>
              {t("intake.retake")}
            </button>
          )}
        </CardBody>
      </Card>
      {read.error ? (
        <IntakeRetry retry={read.refetch} />
      ) : !read.data ? (
        <output className="d-block mb-3">{t("adminManage.loading")}</output>
      ) : read.data.suggestions.items.length ? (
        <>
          <Row className="g-3">
            {read.data.suggestions.items.map(({ article, explanation, explanation_language }) => {
              const description = (
                <p lang={explanation_language} dir={explanation_language === "fa" ? "rtl" : "ltr"}>
                  {explanation}
                </p>
              );
              return (
                <Col sm={6} xl={4} key={article.id}>
                  {context.operator ? (
                    <Card className="h-100">
                      <CardBody>
                        <h4 className="h6">
                          <Link to={"/articles/" + article.id}>{article.title}</Link>
                        </h4>
                        {description}
                      </CardBody>
                    </Card>
                  ) : (
                    <ArticleCard article={article} to={"/my/articles/" + article.id}>
                      {description}
                    </ArticleCard>
                  )}
                </Col>
              );
            })}
          </Row>
        </>
      ) : (
        <p className="text-muted">
          {t(
            read.data.suggestions.state === "unavailable"
              ? "intake.adviceUnavailable"
              : "intake.noSuggestions",
          )}
        </p>
      )}
    </>
  );
}

export function IntakeQuestions({
  definition,
  prefill,
  disabled,
  onComplete,
  preview = false,
}: {
  readonly definition: IntakeDefinition;
  readonly prefill: IntakeAnswers;
  readonly disabled: boolean;
  readonly onComplete: (answers: IntakeAnswers) => void;
  readonly preview?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const locale = normalizeProductLocale(i18n.resolvedLanguage);
  const [draft, setDraft] = useState<IntakeAnswers>({});
  const [step, setStep] = useState(0);
  const [consent, setConsent] = useState(false);
  const [missing, setMissing] = useState(false);
  const values = { ...prefill, ...draft };
  const visible = visibleIntake(definition, values);
  const current = Math.min(step, visible.sections.length - 1);
  const section = visible.sections[current];
  const last = current === visible.sections.length - 1;
  if (!section) return <p role="alert">{t("intake.unavailable")}</p>;

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (disabled || (preview && last)) return;
    const questions = last
      ? visible.sections.flatMap((group) => group.questions)
      : section.questions;
    const incomplete = questions.some((question) =>
      missingIntakeAnswer(question, visible.answers[question.key]),
    );
    setMissing(incomplete || (current === 0 && !consent));
    if (incomplete || !consent) return;
    if (last) onComplete(visible.answers);
    else setStep(current + 1);
  };

  return (
    <Card>
      <CardBody>
        <form onSubmit={submit}>
          <output className="text-muted d-block mb-3">
            {t("intake.progress", {
              step: formatProductNumber(current + 1, locale),
              total: formatProductNumber(visible.sections.length, locale),
            })}
          </output>
          <h3 className="h5 mb-3">{section.label[bilingualSourceLocale(locale)]}</h3>
          <fieldset disabled={disabled}>
            {current === 0 && (
              <label className="form-check mb-3">
                <input
                  className="form-check-input"
                  type="checkbox"
                  checked={consent}
                  onChange={(event) => setConsent(event.target.checked)}
                />
                <span className="form-check-label">{t("intake.consent")}</span>
              </label>
            )}
            {section.questions.map((question) => (
              <IntakeField
                key={question.key}
                question={question}
                value={values[question.key]}
                locale={locale}
                change={(value) => setDraft((answers) => ({ ...answers, [question.key]: value }))}
              />
            ))}
            {missing && (
              <p className="text-danger" role="alert">
                {t("intake.incomplete")}
              </p>
            )}
            <div className="d-flex flex-wrap gap-2">
              {current > 0 && (
                <button
                  className="btn btn-light"
                  type="button"
                  onClick={() => {
                    setStep(current - 1);
                    setMissing(false);
                  }}
                >
                  {t("booking.previous")}
                </button>
              )}
              <button type="submit" className="btn btn-primary" disabled={preview && last}>
                {t(last ? "intake.submit" : "booking.next")}
              </button>
            </div>
          </fieldset>
        </form>
      </CardBody>
    </Card>
  );
}

function IntakeInterview({
  form,
  refresh,
  afterSubmission,
}: {
  readonly form: Form;
  readonly refresh: () => void;
  readonly afterSubmission?: () => void;
}) {
  const { t } = useTranslation();
  const [receipt, setReceipt] = useState<Receipt | null>(
    form.latest?.version === form.version ? form.latest : null,
  );
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const path = endpoint + "/" + form.public_id;
  const write = useClinicalWrite("intake-" + form.public_id, { confirmPassword: false });
  if (receipt) {
    return (
      <IntakeResults
        receipt={receipt}
        context={selfService}
        retake={() => {
          setReceipt(null);
          setRequestId(crypto.randomUUID());
        }}
      />
    );
  }

  return (
    <>
      <IntakeQuestions
        definition={form.definition}
        prefill={form.prefill}
        disabled={write.busy || write.uncertain}
        onComplete={(answers) => {
          void write.run(
            async (signal) => ({
              revision: String((await clinicalRequest("GET", path, intakeForm, signal)).version),
            }),
            String(form.version),
            (signal) =>
              clinicalRequest("POST", path, intakeReceipt, signal, {
                request_id: requestId,
                version: form.version,
                consent: true,
                answers,
              }),
            (saved) => {
              setReceipt(saved);
              afterSubmission?.();
            },
          );
        }}
      />
      {write.failure && (
        <p className="text-danger mt-3" role="alert">
          {t(write.failure)}
        </p>
      )}
      {write.uncertain && (
        <div className="alert alert-warning mt-3" role="alert">
          <p>{t("intake.saveUncertain")}</p>
          <div className="d-flex flex-wrap gap-2">
            <button className="btn btn-sm btn-light" type="button" onClick={write.refresh}>
              {t("intake.retrySave")}
            </button>
            <button
              className="btn btn-sm btn-light"
              type="button"
              onClick={() => {
                write.refresh();
                refresh();
              }}
            >
              {t("adminReservations.refresh")}
            </button>
          </div>
        </div>
      )}
    </>
  );
}

export default function PatientIntake({
  intakeId,
  afterSubmission,
}: {
  readonly intakeId: string;
  readonly afterSubmission?: () => void;
}) {
  const read = useClinicalRead(endpoint + "/" + intakeId, intakeForm);
  const { t } = useTranslation();
  if (read.error) return <IntakeRetry retry={read.refetch} />;
  if (!read.data) return <output className="d-block mb-3">{t("adminManage.loading")}</output>;

  return (
    <>
      <h2 className="h4">{read.data.title}</h2>
      <IntakeInterview
        key={read.data.public_id + ":" + String(read.data.version)}
        form={read.data}
        refresh={read.refetch}
        afterSubmission={afterSubmission}
      />
    </>
  );
}
