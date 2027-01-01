import { useArticleAudience } from "../../modules/checkupino/patientArticles/audienceView";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { Card, CardBody, CardHeader, Col, Container, Row } from "reactstrap";
import HealthAdvice from "../../Components/Common/HealthAdvice";
import { SiteNotice } from "../../modules/checkupino/settings/SiteAppearance";
import { useShellAuth } from "../../Layouts/ShellAuthContext";
import { usePanelProfileQuery } from "../../modules/checkupino/profiles/api";
import { ErrorState, LoadingState } from "../../modules/checkupino/feedback";
import {
  formatProductTimestamp,
  normalizeProductLocale,
} from "../../modules/checkupino/preferences/localization";
import PatientArticleSliders from "./PatientArticleSliders";
import PatientProfileDialog from "./PatientProfileDialog";
import { PatientIntakeLink } from "../Questionnaire/PatientIntake";
import {
  useIntakePanelAccess,
  useLatestAssessmentAdvice,
} from "../../modules/checkupino/questionnaire/intake";

function PatientHome() {
  const { userProfile } = useShellAuth();
  const { t, i18n } = useTranslation();
  const locale = normalizeProductLocale(i18n.resolvedLanguage);
  useEffect(() => {
    document.title = t("clinicalHome.patient");
  }, [t]);
  const [editing, setEditing] = useState(false);
  const query = usePanelProfileQuery(null, { refetchOnMountOrArgChange: true });
  const profile =
    !query.isError &&
    !query.isFetching &&
    query.currentData &&
    query.currentData.user.id === userProfile?.id &&
    query.currentData.mode === "self"
      ? query.currentData
      : undefined;
  const { language, labelQuery } = useArticleAudience();
  const advice = useLatestAssessmentAdvice(!!profile, language, labelQuery.label_language);
  const access = useIntakePanelAccess(!!profile);
  const pendingIntake = access.data?.state === "required" ? access.data.intake_id : null;
  return (
    <div className="page-content">
      <Container fluid>
        <SiteNotice />
        <Card className="bg-primary-subtle overflow-hidden">
          <CardBody className="p-4 d-flex gap-3 align-items-center flex-wrap">
            <span className="avatar-lg flex-shrink-0">
              <span className="avatar-title bg-primary text-white rounded-circle fs-1">
                <i className="ri-heart-pulse-line" />
              </span>
            </span>
            <div className="flex-grow-1">
              <p className="text-primary fw-semibold mb-1">{t("clinicalHome.patient")}</p>
              <h1 className="h3 mb-2">
                {t("clinicalHome.welcome", { name: userProfile?.name ?? "" })}
              </h1>
              <p className="text-muted mb-0">{t("clinicalHome.patientIntro")}</p>
            </div>
            <button
              type="button"
              className="btn btn-soft-primary"
              disabled={!profile}
              onClick={() => setEditing(true)}
            >
              <i className="ri-user-settings-line me-1" />
              {t("clinicalHome.myInformation")}
            </button>
            <Link className="btn btn-primary" to="/book">
              {t("booking.title")}
            </Link>
            <button
              type="button"
              className="btn btn-light"
              disabled={query.isFetching}
              onClick={() => void query.refetch()}
            >
              {t("adminReservations.refresh")}
            </button>
          </CardBody>
        </Card>
        {query.isFetching ? (
          <LoadingState locale={locale} />
        ) : query.error ? (
          <ErrorState error={query.error} locale={locale} onRetry={() => void query.refetch()} />
        ) : !profile ? (
          <p role="alert">{t("profileOverview.unavailable")}</p>
        ) : (
          <>
            {pendingIntake && (
              <div className="alert alert-info d-flex align-items-center justify-content-between flex-wrap gap-2">
                <p className="mb-0">{t("intake.personalizedReadingPrompt")}</p>
                <Link
                  className="btn btn-soft-primary"
                  to={`/my/questionnaire?intake=${pendingIntake}`}
                >
                  {t("intake.open")}
                </Link>
              </div>
            )}
            <Row>
              <Col xl={8}>
                <PatientArticleSliders
                  advice={advice}
                  showPersonalReading={pendingIntake === null && (!!access.data || !!access.error)}
                />
              </Col>
              <Col xl={4}>
                <HealthAdvice
                  className="card card-body"
                  guidance={advice.data?.assessment?.guidance}
                />
                <Card>
                  <CardBody>
                    <h2 className="h5 mb-3">{t("clinicalHome.quickAccess")}</h2>
                    <div className="d-grid gap-2">
                      <PatientIntakeLink />
                      <Link className="btn btn-soft-primary text-start" to="/my/reservations">
                        <i className="ri-calendar-line me-2" />
                        {t("booking.myReservations")}
                      </Link>
                      <Link className="btn btn-soft-info text-start" to="/my/questionnaire">
                        <i className="ri-survey-line me-2" />
                        {t("questionnaire.catalog")}
                      </Link>
                      <Link className="btn btn-light text-start" to="/my/articles">
                        <i className="ri-book-open-line me-2" />
                        {t("patientArticles.title")}
                      </Link>
                    </div>
                  </CardBody>
                </Card>
                <Card>
                  <CardHeader className="d-flex gap-2 align-items-center flex-wrap">
                    <h2 className="h5 card-title mb-0 flex-grow-1">
                      {t("clinicalHome.appointments")}
                    </h2>
                    <Link to="/my/reservations">{t("dashboard.viewAll")}</Link>
                  </CardHeader>
                  <CardBody>
                    {profile.reservations.length ? (
                      <div className="table-responsive">
                        <table className="table table-hover align-middle">
                          <thead>
                            <tr>
                              <th>{t("dashboard.appointment")}</th>
                              <th>{t("booking.status")}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {profile.reservations.map((row) => (
                              <tr key={row.public_id}>
                                <td>
                                  <Link
                                    className="fw-medium"
                                    to={`/my/reservations?reservation=${row.public_id}`}
                                  >
                                    {row.starts_at
                                      ? formatProductTimestamp(row.starts_at, locale)
                                      : t("clinicalHome.appointments")}
                                  </Link>
                                  <small className="d-block text-muted">
                                    <bdi>{row.timezone}</bdi>
                                  </small>
                                </td>
                                <td>
                                  <span className="badge bg-primary-subtle text-primary">
                                    {t("booking.state." + row.status)}
                                  </span>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <p className="text-muted">{t("profileOverview.empty")}</p>
                    )}
                    <p className="text-muted small mb-0">{t("profileOverview.previewBound")}</p>
                  </CardBody>
                </Card>
              </Col>
            </Row>
            {editing && (
              <PatientProfileDialog
                profile={profile}
                onClose={() => {
                  setEditing(false);
                }}
                onRefresh={() => void query.refetch()}
              />
            )}
          </>
        )}
      </Container>
    </div>
  );
}

export default function PatientDashboard() {
  const { userProfile } = useShellAuth();
  const { t } = useTranslation();
  if (userProfile?.roles.length !== 1 || userProfile.roles[0] !== "patient")
    return <p role="alert">{t("patientArticles.denied")}</p>;
  return <PatientHome key={String(userProfile.id)} />;
}
