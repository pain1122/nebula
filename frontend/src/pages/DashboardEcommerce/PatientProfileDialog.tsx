import { lazy, Suspense, useState } from "react";
import { useTranslation } from "react-i18next";
import { useDispatch } from "react-redux";
import { Dialog } from "../../modules/checkupino/overlays";
import { normalizeProductLocale } from "../../modules/checkupino/preferences/localization";
import { useShellAuth } from "../../Layouts/ShellAuthContext";
import { adminAuthAuthority } from "../../modules/checkupino/auth/authority";
import type { PanelProfile } from "../../modules/checkupino/profiles/contracts";
import { invalidatePersonalSuggestions } from "../../modules/checkupino/recommendations/api";
import ProfileNameForm from "../Users/ProfileNameForm";

const PatientHealth = lazy(() => import("../Users/PatientHealth"));

export default function PatientProfileDialog({
  profile,
  onClose,
  onRefresh,
}: {
  readonly profile: PanelProfile;
  readonly onClose: () => void;
  readonly onRefresh: () => void;
}) {
  const { t, i18n } = useTranslation();
  const dispatch = useDispatch();
  const { userProfile } = useShellAuth();
  const [nameEditing, setNameEditing] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [busy, setBusy] = useState(false);
  if (
    userProfile?.id !== profile.user.id ||
    userProfile.roles.length !== 1 ||
    userProfile.roles[0] !== "patient"
  )
    return null;
  return (
    <>
      <Dialog
        open={!nameEditing}
        onClose={onClose}
        busy={busy}
        size="xl"
        locale={normalizeProductLocale(i18n.resolvedLanguage)}
        title={t("clinicalHome.myInformation")}
      >
        <div>
          <div className="card bg-primary-subtle border-0">
            <div className="card-body d-flex gap-3 align-items-center flex-wrap">
              <span className="avatar-sm">
                <span className="avatar-title rounded-circle bg-primary">
                  <i className="ri-user-line fs-3" />
                </span>
              </span>
              <div className="flex-grow-1">
                <h3 className="h5 mb-1">{profile.user.name}</h3>
                <p className="mb-1">
                  <bdi>{userProfile.email}</bdi>
                </p>
                <p className="mb-0">
                  <bdi>{userProfile.phone ?? ""}</bdi>
                </p>
              </div>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={uncertain || busy}
                onClick={() => setNameEditing(true)}
              >
                {t("profileOverview.editName")}
              </button>
            </div>
          </div>
          {uncertain && <p className="text-warning">{t("profileOverview.refreshRequired")}</p>}
          <Suspense fallback={<output>{t("adminReservations.loading")}</output>}>
            <PatientHealth
              ownerId={profile.user.public_id}
              onBusyChange={setBusy}
              onSaved={() => {
                dispatch(invalidatePersonalSuggestions());
                onRefresh();
              }}
            />
          </Suspense>
        </div>
      </Dialog>
      {nameEditing && (
        <ProfileNameForm
          profile={profile}
          target={null}
          onClose={() => setNameEditing(false)}
          onUncertain={() => setUncertain(true)}
          onSaved={() => {
            setNameEditing(false);
            onRefresh();
            void adminAuthAuthority.bootstrap(true);
          }}
        />
      )}
    </>
  );
}
