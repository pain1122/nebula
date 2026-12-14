import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { Card, CardBody, CardHeader, Container } from "reactstrap";
import BreadCrumb from "../../Components/Common/BreadCrumb";
import { useShellAuth } from "../../Layouts/ShellAuthContext";
import {
  accountContext,
  accountReceipt,
  clinicalRequest,
} from "../../modules/checkupino/profiles/onboarding";
import {
  useClinicalRead,
  useClinicalWrite,
} from "../../modules/checkupino/profiles/useClinicalWrite";
import { Dialog, RecentPasswordDialog } from "../../modules/checkupino/overlays";
import { SolarDateInput, z } from "../../modules/checkupino/forms";
import { normalizeProductLocale } from "../../modules/checkupino/preferences/localization";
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

function ClinicalAccountCreate({ accountRole }: { readonly accountRole: "doctor" | "patient" }) {
  const { t, i18n } = useTranslation(),
    { capabilities } = useShellAuth();
  const patient = accountRole === "patient";
  const write = useClinicalWrite("account-" + accountRole, { confirmPassword: !patient });
  const contextRead = useClinicalRead(
    "/api/admin/clinical-accounts/create-context",
    accountContext,
    capabilities.manageMarketplaceUsers,
  );
  const context = contextRead.data;
  const [created, setCreated] = useState<Pick<Receipt, "user" | "assessment"> | null>(null);
  const [credentials, setCredentials] = useState<Receipt["credentials"]>();
  const [intakeDraft, setIntakeDraft] = useState<{ key: string; value: OnboardingAnswers } | null>(
    null,
  );
  const [showAssessmentError, setShowAssessmentError] = useState(false);
  const intakeRead = useClinicalRead(
    "/api/admin/clinical-accounts/health-intakes/default",
    onboardingIntake,
    patient && capabilities.manageMarketplaceUsers && !created,
  );
  const [fields, setFields] = useState({
    first_name: "",
    last_name: "",
    email: "",
    phone: "",
    birth_date: "",
    NID: "",
    password: "",
    password_confirmation: "",
    specialty_id: "",
    experience_years: "0",
    fee: "0",
    reason: "",
  });
  const [confirmed, setConfirmed] = useState(false),
    [verified, setVerified] = useState(false);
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
  const read = (signal: AbortSignal) =>
    clinicalRequest("GET", "/api/admin/clinical-accounts/create-context", accountContext, signal);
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
          required
          onValueChange={(date) => setFields((value) => ({ ...value, [key]: date }))}
        />
      ) : (
        <input
          id={"clinical-" + key}
          className="form-control"
          type={type}
          value={fields[key]}
          required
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
  return (
    <div className="page-content">
      <Container fluid>
        <BreadCrumb
          title={t(accountRole === "doctor" ? "onboarding.newDoctor" : "onboarding.newPatient")}
          pageTitle={t("navigation.people")}
        />
        <Card>
          <CardHeader>
            <h1 className="h5 mb-0">
              {t(accountRole === "doctor" ? "onboarding.newDoctor" : "onboarding.newPatient")}
            </h1>
          </CardHeader>
          <CardBody>
            {!capabilities.manageMarketplaceUsers ? (
              <p role="alert">{t("adminManage.unavailable")}</p>
            ) : created ? (
              <div>
                <output className="alert alert-success">{t("users.saved")}</output>
                <Link
                  className="btn btn-primary me-2"
                  to={
                    "/users/" +
                    created.user.public_id +
                    "?directory=" +
                    (accountRole === "doctor" ? "doctors" : "patients")
                  }
                >
                  {t("onboarding.openProfile")}
                </Link>
                {created.assessment && (
                  <div className="mt-4">
                    <OnboardingIntakeResults
                      patientId={created.user.public_id}
                      receipt={created.assessment}
                    />
                  </div>
                )}
              </div>
            ) : (
              <>
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (!valid || !context || write.busy || write.uncertain) return;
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
                        setFields(
                          (value) =>
                            Object.fromEntries(
                              Object.keys(value).map((key) => [key, ""]),
                            ) as typeof value,
                        );
                        setCreated({ user: receipt.user, assessment: receipt.assessment });
                        setCredentials(receipt.credentials);
                        setIntakeDraft(null);
                      },
                    );
                  }}
                >
                  <p className="alert alert-info">
                    {t(patient ? "onboarding.patientIdentityNotice" : "onboarding.identityNotice")}
                  </p>
                  {contextRead.error && <p role="alert">{t("adminManage.unavailable")}</p>}
                  {write.failure && (
                    <p role="alert" className="alert alert-danger">
                      {t(write.failure)}
                    </p>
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
                              {context?.specialties.map((s) => (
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
                                disabled={!context?.verification_on_create}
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
                      {t(write.busy ? "users.saving" : "users.create")}
                    </button>
                    <button
                      className="btn btn-light"
                      type="button"
                      disabled={write.busy}
                      onClick={() => {
                        contextRead.refetch();
                        if (patient) intakeRead.refetch();
                        write.refresh();
                      }}
                    >
                      {t("adminReservations.refresh")}
                    </button>
                  </div>
                </form>
              </>
            )}
            <Link className="btn btn-light mt-3" to={back}>
              {t("onboarding.backToList")}
            </Link>
          </CardBody>
        </Card>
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
        {!patient && (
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
  return <ClinicalAccountCreate key={userProfile?.id} accountRole="patient" />;
}
