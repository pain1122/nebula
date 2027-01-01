import React from "react";
import { Navigate, useLocation } from "react-router-dom";

import { useProfile } from "../Components/Hooks/UserHooks";
import { panelLandingFor } from "../modules/checkupino/auth/panel";
import { adminCapabilitiesFor } from "../modules/checkupino/auth/capabilities";
import type { RoleName } from "../types/auth";
import { useSiteAppearance } from "../modules/checkupino/settings/SiteAppearance";
import { isPreviewNonce } from "../modules/checkupino/preview/previewTab";
import { canManageSmsTemplates } from "../modules/checkupino/settings/smsTemplates";

type AuthProtectedProps = {
  children: React.ReactNode;
  allowedRoles?: readonly RoleName[];
  centralSiteOnly?: boolean;
  smsTemplateOwnerOnly?: boolean;
};

const hasAnyRole = (
  userRoles: readonly RoleName[] = [],
  allowedRoles: readonly RoleName[] = [],
) => {
  return userRoles.some((role) => allowedRoles.includes(role));
};

const AuthProtected = ({
  children,
  allowedRoles,
  centralSiteOnly,
  smsTemplateOwnerOnly,
}: AuthProtectedProps) => {
  const location = useLocation();
  const { userProfile, loading } = useProfile();
  const { hospitalSite } = useSiteAppearance();

  if (loading) {
    return null;
  }

  if (!userProfile) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  const staffQuestionnairePreview =
    location.pathname === "/my/questionnaire" &&
    allowedRoles?.length === 1 &&
    allowedRoles[0] === "patient" &&
    adminCapabilitiesFor(userProfile).accessAdminPanel &&
    isPreviewNonce(new URLSearchParams(location.search).get("preview"));
  if (
    (centralSiteOnly && hospitalSite) ||
    (smsTemplateOwnerOnly && !canManageSmsTemplates(userProfile.roles, hospitalSite)) ||
    (allowedRoles?.length &&
      !hasAnyRole(userProfile.roles, allowedRoles) &&
      !staffQuestionnairePreview)
  ) {
    const landing = adminCapabilitiesFor(userProfile).accessAdminPanel
      ? "/"
      : panelLandingFor(userProfile);
    return <Navigate to={landing} replace />;
  }

  return <>{children}</>;
};

export default AuthProtected;
