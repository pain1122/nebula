import React from "react";
import { Navigate, useLocation } from "react-router-dom";

import { useProfile } from "../Components/Hooks/UserHooks";
import { panelLandingFor } from "../modules/checkupino/auth/panel";
import { adminCapabilitiesFor } from "../modules/checkupino/auth/capabilities";
import type { RoleName } from "../types/auth";
import PatientAssessmentGate from "./PatientAssessmentGate";

type AuthProtectedProps = {
  children: React.ReactNode;
  allowedRoles?: readonly RoleName[];
};

const hasAnyRole = (
  userRoles: readonly RoleName[] = [],
  allowedRoles: readonly RoleName[] = [],
) => {
  return userRoles.some((role) => allowedRoles.includes(role));
};

const AuthProtected = ({ children, allowedRoles }: AuthProtectedProps) => {
  const location = useLocation();
  const { userProfile, loading } = useProfile();

  if (loading) {
    return null;
  }

  if (!userProfile) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (allowedRoles?.length && !hasAnyRole(userProfile.roles, allowedRoles)) {
    const landing = adminCapabilitiesFor(userProfile).accessAdminPanel
      ? "/"
      : panelLandingFor(userProfile);
    return <Navigate to={landing} replace />;
  }

  if (
    userProfile.signed_in_with_patient_link === true &&
    userProfile.roles.length === 1 &&
    userProfile.roles[0] === "patient"
  ) {
    return <PatientAssessmentGate key={userProfile.id}>{children}</PatientAssessmentGate>;
  }

  return <>{children}</>;
};

export default AuthProtected;
