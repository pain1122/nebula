import { normalizeProductLocale } from "../../modules/checkupino/preferences/localization";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useShellAuth } from "../../Layouts/ShellAuthContext";
import { RecentPasswordDialog } from "../../modules/checkupino/overlays";
import { useClinicalWrite } from "../../modules/checkupino/profiles/useClinicalWrite";

export function RuleAccess({ children }: { readonly children: ReactNode }) {
  const { userProfile } = useShellAuth();
  const { t } = useTranslation();
  const roles = userProfile?.roles ?? [];
  if (!roles.includes("root-admin")) return <p role="alert">{t("adminReservations.denied")}</p>;
  return <div key={`${userProfile?.id}:${[...roles].sort().join("|")}`}>{children}</div>;
}
export function WriteStatus({
  write,
  refresh,
}: {
  readonly write: ReturnType<typeof useClinicalWrite>;
  readonly refresh: () => void;
}) {
  const { t, i18n } = useTranslation();
  return (
    <>
      {write.failure && <p role="alert">{t(write.failure)}</p>}
      {write.uncertain && (
        <div className="alert alert-warning">
          <p>{t("recommendationRules.uncertain")}</p>
          <button
            type="button"
            className="btn btn-light"
            onClick={() => {
              write.refresh();
              refresh();
            }}
          >
            {t("recommendationRules.reload")}
          </button>
        </div>
      )}
      <RecentPasswordDialog
        locale={normalizeProductLocale(i18n.resolvedLanguage)}
        request={write.password.request}
        onSubmit={write.password.submit}
        onCancel={write.password.cancel}
      />
    </>
  );
}
