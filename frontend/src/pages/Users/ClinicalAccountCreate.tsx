import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router-dom";
import { Card, CardBody, CardHeader, Container } from "reactstrap";
import BreadCrumb from "../../Components/Common/BreadCrumb";
import { useShellAuth } from "../../Layouts/ShellAuthContext";
import {
  accountContext,
  accountReceipt,
  clinicalRequest,
  onboardingPatientId,
  patientRegistration,
} from "../../modules/checkupino/profiles/onboarding";
import {
  useClinicalRead,
  useClinicalWrite,
} from "../../modules/checkupino/profiles/useClinicalWrite";
import { Dialog, RecentPasswordDialog } from "../../modules/checkupino/overlays";
import { SolarDateInput, z } from "../../modules/checkupino/forms";
import { normalizeProductLocale } from "../../modules/checkupino/preferences/localization";
import { ArticleAssignmentDialog } from "../../modules/checkupino/patientArticles/ArticleAssignmentDialog";
import type { ArticleAssignmentOption } from "../../modules/checkupino/patientArticles/api";
import {
  intakeReceipt,
  missingIntakeAnswer,
  onboardingIntake,
  visibleIntake,
} from "../../modules/checkupino/questionnaire/intake";
import {
  IntakeRetry,
  OnboardingIntakeResults,
  OnboardingPatientIntake,
  type OnboardingAnswers,
} from "../Questionnaire/PatientIntake";
import PatientAccessLinkBox from "./PatientAccessLinkBox";

const createReceipt = accountReceipt.extend({
  credentials: z
    .object({
      email: z.email(),
      password: z.string().min(15).max(64),
      access_url: z.url({ protocol: /^https?$/ }).nullable(),
    })
    .optional(),
  assessment: intakeReceipt.optional(),
});
type Receipt = z.infer<typeof createReceipt>;
const emptyAssessment: OnboardingAnswers = { answers: {}, consent: false };
const emptyFields = {
  first_name: "",
  last_name: "",
  email: "",
  phone: "",
  birth_date: "",
  NID: "",
  patient_status: "",
  password: "",
  password_confirmation: "",
  specialty_id: "",
  experience_years: "0",
  fee: "0",
  reason: "",
};
const patientStatuses = ["free", "trial", "active", "expired", "suspended"];

function ClinicalAccountCreate({
  accountRole,
  patientId,
}: {
  readonly accountRole: "doctor" | "patient";
  readonly patientId?: string;
}) {
  const { t, i18n } = useTranslation(),
    { capabilities } = useShellAuth();
  const patient = accountRole === "patient";
  const editing = patientId !== undefined;
  const registrationPath = `/api/admin/clinical-accounts/${patientId}/registration`;
  const write = useClinicalWrite(
    patientId ? `patient-registration-${patientId}` : "account-" + accountRole,
    {
      confirmPassword: !patient || editing,
    },
  );
  const contextRead = useClinicalRead(
    "/api/admin/clinical-accounts/create-context",
    accountContext,
    capabilities.manageMarketplaceUsers && !editing,
  );
  const editRead = useClinicalRead(
    registrationPath,
    patientRegistration,
    capabilities.manageMarketplaceUsers && editing,
  );
  const registration = editRead.data?.patient_id === patientId ? editRead.data : null;
  const context = editing ? registration : contextRead.data;
  const [created, setCreated] = useState<Pick<Receipt, "user" | "assessment"> | null>(null);
  const [saved, setSaved] = useState(false);
  const [credentials, setCredentials] = useState<Receipt["credentials"]>();
  const [intakeDraft, setIntakeDraft] = useState<{ key: string; value: OnboardingAnswers } | null>(
    null,
  );
  const [showAssessmentError, setShowAssessmentError] = useState(false);
  const [choosingArticles, setChoosingArticles] = useState(false);
  const [articles, setArticles] = useState<ArticleAssignmentOption[]>([]);
  const intakeRead = useClinicalRead(
    "/api/admin/clinical-accounts/health-intakes/default",
    onboardingIntake,
    patient && !editing && capabilities.manageMarketplaceUsers,
  );
  const [draftFields, setFields] = useState<Partial<typeof emptyFields>>({});
  const savedFields = registration?.fields;
  const fields = { ...emptyFields, ...savedFields, ...draftFields };
  const [confirmed, setConfirmed] = useState(false),
    [verified, setVerified] = useState(false);
  useEffect(() => {
    if ((patient && created) || saved) window.scrollTo({ top: 0 });
  }, [created, patient, saved]);

  const identity = {
    full_name: (fields.first_name + " " + fields.last_name).trim(),
    phone: fields.phone,
    birth_date: fields.birth_date,
  };
  const template = intakeRead.data?.assessment;
  const intakeKey = template ? `${template.public_id}:${template.version}` : "";
  const draft = intakeDraft?.key === intakeKey ? intakeDraft.value : emptyAssessment;
  const intake = template && visibleIntake(template.definition, { ...identity, ...draft.answers });
  const started =
    draft.consent ||
    Object.keys(intake?.answers ?? {}).some((key) =>
      Object.prototype.hasOwnProperty.call(draft.answers, key),
    );
  const staleDraft = intakeDraft !== null && intakeDraft.key !== intakeKey;
  const incompleteAssessment =
    started &&
    (!draft.consent ||
      intake?.sections.some((section) =>
        section.questions.some((question) =>
          missingIntakeAnswer(question, intake.answers[question.key]),
        ),
      ));
  const needsReason = accountRole === "doctor" && verified;
  const registrationSchema = patientRegistration.refine((value) => value.patient_id === patientId);
  const read = (signal: AbortSignal) =>
    editing
      ? clinicalRequest("GET", registrationPath, registrationSchema, signal)
      : clinicalRequest(
          "GET",
          "/api/admin/clinical-accounts/create-context",
          accountContext,
          signal,
        );
  const field = (key: keyof typeof fields, type = "text", maxLength = 100) => (
    <div className="col-md-6" key={key}>
      <label className="form-label" htmlFor={"clinical-" + key}>
        {t("onboarding.field." + key)}
      </label>
      {type === "date" ? (
        <SolarDateInput
          id={"clinical-" + key}
          locale={locale}
          value={fields[key]}
          required={!editing || !!savedFields?.birth_date}
          onValueChange={(date) => setFields((value) => ({ ...value, [key]: date }))}
        />
      ) : (
        <input
          id={"clinical-" + key}
          className="form-control"
          type={type}
          value={fields[key]}
          required={!editing || key === "email" || !!savedFields?.[key as keyof typeof savedFields]}
          maxLength={maxLength}
          autoComplete={type === "password" ? "new-password" : "off"}
          minLength={type === "password" ? 15 : undefined}
          pattern={key === "NID" ? "[0-9]{10}" : undefined}
          min={type === "number" ? 0 : undefined}
          max={key === "experience_years" ? 80 : key === "fee" ? 2147483647 : undefined}
          onChange={(event) => setFields((value) => ({ ...value, [key]: event.target.value }))}
        />
      )}
    </div>
  );
  const valid =
    context &&
    confirmed &&
    (!needsReason || fields.reason.trim().length > 0) &&
    (patient || (fields.password.length >= 15 && fields.password === fields.password_confirmation));
  const back = accountRole === "doctor" ? "/doctors" : "/patients";
  const locale = normalizeProductLocale(i18n.resolvedLanguage);
  const title = t(
    editing ? "onboarding.editPatient" : patient ? "onboarding.newPatient" : "onboarding.newDoctor",
  );
  return (
    <div className="page-content">
      <Container fluid>
        <BreadCrumb title={title} pageTitle={t("navigation.people")} />
        <Card>
          <CardHeader>
            <h1 className="h5 mb-0">{title}</h1>
          </CardHeader>
          <CardBody>
            {!capabilities.manageMarketplaceUsers ? (
              <p role="alert">{t("adminManage.unavailable")}</p>
            ) : null}
            {saved && <output className="alert alert-success d-block">{t("users.saved")}</output>}
            {capabilities.manageMarketplaceUsers && registration && (
              <PatientAccessLinkBox
                patientId={registration.patient_id}
                savedUrl={registration.access_url}
                canIssue={registration.can_issue_access_link}
              />
            )}
            {capabilities.manageMarketplaceUsers && created && (
              <div className="d-flex flex-wrap gap-2 align-items-center mb-3">
                <output className="alert alert-success mb-0">{t("users.saved")}</output>
                <Link
                  className="btn btn-primary"
                  to={`/users/${created.user.public_id}?directory=${patient ? "patients" : "doctors"}`}
                >
                  {t("onboarding.openProfile")}
                </Link>
              </div>
            )}
            {capabilities.manageMarketplaceUsers && (patient || !created) && (
              <>
                <form
                  key={patient ? created?.user.public_id : undefined}
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (!valid || !context || write.busy || write.uncertain) return;
                    if (editing) {
                      if (!savedFields) return;
                      const changes = Object.fromEntries(
                        Object.entries(draftFields).filter(
                          ([key, value]) =>
                            Object.prototype.hasOwnProperty.call(savedFields, key) &&
                            savedFields[key as keyof typeof savedFields] !== value,
                        ),
                      );
                      setSaved(false);
                      void write.run(
                        read,
                        context.revision,
                        (signal) =>
                          clinicalRequest("PUT", registrationPath, registrationSchema, signal, {
                            ...changes,
                            confirmed: true,
                            expected_revision: context.revision,
                          }),
                        () => {
                          setFields({});
                          setConfirmed(false);
                          setSaved(true);
                          editRead.refetch();
                        },
                      );
                      return;
                    }
                    if (staleDraft || incompleteAssessment) {
                      setShowAssessmentError(true);
                      return;
                    }
                    const assessment =
                      started && template && intake
                        ? {
                            intake_id: template.public_id,
                            version: template.version,
                            consent: true,
                            answers: intake.answers,
                          }
                        : null;
                    const body = {
                      role: accountRole,
                      first_name: fields.first_name,
                      last_name: fields.last_name,
                      email: fields.email,
                      phone: fields.phone,
                      birth_date: fields.birth_date,
                      NID: fields.NID,
                      ...(!patient
                        ? {
                            password: fields.password,
                            password_confirmation: fields.password_confirmation,
                            specialty_id: Number(fields.specialty_id),
                            experience_years: Number(fields.experience_years),
                            fee: Number(fields.fee),
                            verified,
                          }
                        : {}),
                      ...(needsReason ? { reason: fields.reason.trim() } : {}),
                      ...(assessment ? { assessment } : {}),
                      ...(patient && articles.length
                        ? { article_ids: articles.map(({ id }) => id) }
                        : {}),
                      confirmed: true,
                      expected_revision: context.revision,
                    };
                    void write.run(
                      read,
                      context.revision,
                      (signal) =>
                        clinicalRequest(
                          "POST",
                          "/api/admin/clinical-accounts",
                          createReceipt.refine(
                            (receipt) =>
                              receipt.user.role === accountRole &&
                              !!receipt.credentials === patient &&
                              !!receipt.assessment === !!assessment,
                          ),
                          signal,
                          body,
                        ),
                      (receipt) => {
                        if (receipt.user.role !== accountRole) return;
                        setFields({});
                        setConfirmed(false);
                        setCreated({ user: receipt.user, assessment: receipt.assessment });
                        setCredentials(receipt.credentials);
                        setIntakeDraft(null);
                        setShowAssessmentError(false);
                        setArticles([]);
                        if (patient) contextRead.refetch();
                      },
                    );
                  }}
                >
                  {!editing && (
                    <p className="alert alert-info">
                      {t(
                        patient ? "onboarding.patientIdentityNotice" : "onboarding.identityNotice",
                      )}
                    </p>
                  )}
                  {(contextRead.error || editRead.error || (editRead.data && !registration)) && (
                    <p role="alert">{t("adminManage.unavailable")}</p>
                  )}
                  {editing && !editRead.error && !editRead.data && (
                    <p role="status">{t("adminManage.loading")}</p>
                  )}
                  {write.failure && (
                    <div role="alert" className="alert alert-danger">
                      {t(write.failure)}
                      {editing && Object.keys(write.fieldErrors).length > 0 && (
                        <ul className="mb-0">
                          {[...new Set(Object.values(write.fieldErrors).flat())].map((message) => (
                            <li key={message}>{message}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                  {write.uncertain && (
                    <p role="alert" className="alert alert-warning">
                      {t("onboarding.uncertain")}
                    </p>
                  )}
                  <fieldset disabled={write.busy || write.uncertain || !context}>
                    <div className="row g-3">
                      {field("first_name")}
                      {field("last_name")}
                      {field("email", "email", 255)}
                      {field("phone", "tel", 30)}
                      {field("birth_date", "date")}
                      {field("NID", "text", 10)}
                      {editing && (
                        <div className="col-md-6">
                          <label className="form-label" htmlFor="clinical-patient-status">
                            {t("users.patientStatus")}
                          </label>
                          <select
                            id="clinical-patient-status"
                            className="form-select"
                            value={fields.patient_status}
                            onChange={(event) =>
                              setFields((value) => ({
                                ...value,
                                patient_status: event.target.value,
                              }))
                            }
                          >
                            <option value="" disabled>
                              {t("users.notAvailable")}
                            </option>
                            {patientStatuses.map((status) => (
                              <option key={status} value={status}>
                                {t(`users.patient.${status}`)}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                      {!patient && (
                        <>
                          {field("password", "password", 64)}
                          {field("password_confirmation", "password", 64)}
                          <p className="text-muted small mb-0">{t("users.passwordHelp")}</p>
                          <div className="col-md-6">
                            <label className="form-label" htmlFor="clinical-specialty">
                              {t("doctorPractice.primary")}
                            </label>
                            <select
                              id="clinical-specialty"
                              className="form-select"
                              value={fields.specialty_id}
                              required
                              onChange={(event) =>
                                setFields((value) => ({
                                  ...value,
                                  specialty_id: event.target.value,
                                }))
                              }
                            >
                              <option value="">{t("booking.notSelected")}</option>
                              {contextRead.data?.specialties.map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.name}
                                </option>
                              ))}
                            </select>
                          </div>
                          {field("experience_years", "number")}
                          {field("fee", "number")}
                          <div className="col-12">
                            <label className="form-check">
                              <input
                                type="checkbox"
                                className="form-check-input"
                                checked={verified}
                                disabled={!contextRead.data?.verification_on_create}
                                onChange={(event) => setVerified(event.target.checked)}
                              />
                              <span className="form-check-label">
                                {t("onboarding.verifyDoctor")}
                              </span>
                            </label>
                            <p className="text-muted small">{t("onboarding.verificationNotice")}</p>
                          </div>
                        </>
                      )}
                      {needsReason && (
                        <div className="col-12">
                          <label className="form-label" htmlFor="clinical-reason">
                            {t("adminManage.reason")}
                          </label>
                          <textarea
                            id="clinical-reason"
                            className="form-control"
                            required
                            maxLength={1000}
                            value={fields.reason}
                            onChange={(event) =>
                              setFields((value) => ({ ...value, reason: event.target.value }))
                            }
                          />
                        </div>
                      )}
                    </div>
                    {patient &&
                      !editing &&
                      (template && intake ? (
                        <OnboardingPatientIntake
                          title={template.title}
                          sections={intake.sections}
                          identity={identity}
                          draft={draft}
                          onChange={(value) => setIntakeDraft({ key: intakeKey, value })}
                        />
                      ) : intakeRead.error ? (
                        <IntakeRetry retry={intakeRead.refetch} />
                      ) : (
                        <p className="text-muted mt-3" role="status">
                          {t(intakeRead.data ? "intake.publishAssessment" : "adminManage.loading")}
                        </p>
                      ))}
                    {showAssessmentError && (staleDraft || incompleteAssessment) && (
                      <p className="text-danger" role="alert">
                        {t(staleDraft ? "intake.reviewUpdate" : "intake.onboardingIncomplete")}
                      </p>
                    )}
                    {(started || staleDraft) && (
                      <button
                        type="button"
                        className="btn btn-sm btn-light mb-3"
                        onClick={() => {
                          setIntakeDraft(null);
                          setShowAssessmentError(false);
                        }}
                      >
                        {t("intake.clearAnswers")}
                      </button>
                    )}
                    {patient && (!editing || registration?.active) && (
                      <div className="my-3">
                        <button
                          className="btn btn-soft-primary"
                          type="button"
                          onClick={() => setChoosingArticles(true)}
                        >
                          {t("articleAssignments.choose")}
                        </button>
                        {articles.length > 0 && (
                          <ul className="mb-0 mt-2">
                            {articles.map((article) => (
                              <li key={article.id} lang={article.content_language} dir="auto">
                                {article.title}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )}
                    <label className="form-check my-3">
                      <input
                        type="checkbox"
                        className="form-check-input"
                        checked={confirmed}
                        onChange={(event) => setConfirmed(event.target.checked)}
                      />
                      <span className="form-check-label">{t("doctorPractice.confirm")}</span>
                    </label>
                  </fieldset>
                  <div className="d-flex flex-wrap gap-2">
                    <button
                      className="btn btn-primary"
                      type="submit"
                      disabled={!valid || write.busy || write.uncertain}
                    >
                      {t(write.busy ? "users.saving" : editing ? "users.save" : "users.create")}
                    </button>
                    <button
                      className="btn btn-light"
                      type="button"
                      disabled={write.busy}
                      onClick={() => {
                        if (editing) {
                          setFields({});
                          setConfirmed(false);
                          setSaved(false);
                          editRead.refetch();
                        } else {
                          contextRead.refetch();
                          if (patient) intakeRead.refetch();
                        }
                        write.refresh();
                      }}
                    >
                      {t("adminReservations.refresh")}
                    </button>
                  </div>
                </form>
              </>
            )}
            {capabilities.manageMarketplaceUsers && created?.assessment && (
              <div className="mt-4">
                <OnboardingIntakeResults
                  patientId={created.user.public_id}
                  receipt={created.assessment}
                />
              </div>
            )}
            <Link className="btn btn-light mt-3" to={back}>
              {t("onboarding.backToList")}
            </Link>
          </CardBody>
        </Card>
        {capabilities.manageMarketplaceUsers && choosingArticles && (
          <ArticleAssignmentDialog
            target={
              patientId
                ? { kind: "staff", patientId }
                : { kind: "draft", selected: articles, onChange: setArticles }
            }
            patientName={identity.full_name || undefined}
            onClose={() => setChoosingArticles(false)}
          />
        )}
        {capabilities.manageMarketplaceUsers && credentials && (
          <Dialog
            open
            locale={locale}
            onClose={() => setCredentials(undefined)}
            title={t("onboarding.patientAdded")}
            description={t("onboarding.credentialsNotice")}
            footer={
              <button
                className="btn btn-primary"
                type="button"
                onClick={() => setCredentials(undefined)}
              >
                {t("adminManage.close")}
              </button>
            }
          >
            <dl className="mb-0">
              <dt>{t("onboarding.field.email")}</dt>
              <dd dir="ltr" className="text-break">
                {credentials.email}
              </dd>
              <dt>{t("onboarding.generatedPassword")}</dt>
              <dd dir="ltr" className="text-break">
                {credentials.password}
              </dd>
              {credentials.access_url && (
                <>
                  <dt>{t("onboarding.patientAccessLink")}</dt>
                  <dd dir="ltr" className="text-break mb-0">
                    {credentials.access_url}
                  </dd>
                </>
              )}
            </dl>
          </Dialog>
        )}
        {(!patient || editing) && (
          <RecentPasswordDialog
            locale={locale}
            onCancel={write.password.cancel}
            onSubmit={write.password.submit}
            request={write.password.request}
          />
        )}
      </Container>
    </div>
  );
}
export default function DoctorCreate() {
  return <ClinicalAccountCreate accountRole="doctor" />;
}
export function PatientCreate() {
  const { userProfile } = useShellAuth();
  const [params] = useSearchParams();
  const edit = params.get("edit");
  const { t } = useTranslation();
  if (edit !== null && !onboardingPatientId.safeParse(edit).success) {
    return (
      <div className="page-content">
        <Container fluid>
          <p role="alert">{t("adminManage.unavailable")}</p>
          <Link className="btn btn-light" to="/patients">
            {t("onboarding.backToList")}
          </Link>
        </Container>
      </div>
    );
  }
  return (
    <ClinicalAccountCreate
      key={`${userProfile?.id}:${edit ?? "new"}`}
      accountRole="patient"
      patientId={edit ?? undefined}
    />
  );
}
