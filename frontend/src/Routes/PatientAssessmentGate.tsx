import { lazy, Suspense, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import LanguageDropdown from "../Components/Common/LanguageDropdown";
import { adminAuthAuthority } from "../modules/checkupino/auth/authority";
import { useIntakePanelAccess } from "../modules/checkupino/questionnaire/intake";

const PatientIntake = lazy(() => import("../pages/Questionnaire/PatientIntake"));

export default function PatientAssessmentGate({ children }: { readonly children: ReactNode }) {
  const { t } = useTranslation();
  const access = useIntakePanelAccess();
  if (access.data?.state === "complete" || access.data?.state === "not_configured") return children;

  const unavailable = access.error || access.data?.state === "unavailable";
  const loading = <output className="d-block">{t("adminManage.loading")}</output>;

  return (
    <main className="container py-4">
      <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3">
        <h1 className="h4 mb-0">{t("intake.title")}</h1>
        <div className="d-flex align-items-center gap-2">
          <LanguageDropdown />
          <button
            type="button"
            className="btn btn-soft-secondary"
            onClick={() => void adminAuthAuthority.logout().catch(() => undefined)}
          >
            {t("product.profile.logout")}
          </button>
        </div>
      </div>
      {unavailable ? (
        <div className="alert alert-warning">
          <p role="alert">{t("intake.unavailable")}</p>
          <button type="button" className="btn btn-light" onClick={access.refetch}>
            {t("adminReservations.refresh")}
          </button>
        </div>
      ) : access.data?.state === "required" ? (
        <>
          <p className="mb-3">{t("intake.requiredForPanel")}</p>
          <Suspense fallback={loading}>
            <PatientIntake intakeId={access.data.intake_id} afterSubmission={access.refetch} />
          </Suspense>
        </>
      ) : (
        loading
      )}
    </main>
  );
}
