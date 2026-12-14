import type { ApiEnvelope } from "../api/types";
import { checkupinoTransport } from "../api/transport";
import type { AuthUser, LoginCredentials, PatientAccessCredentials } from "./types";

export interface SessionAuthGateway {
  currentUser(): Promise<AuthUser>;
  login(credentials: LoginCredentials): Promise<AuthUser>;
  loginWithPatientAccess(credentials: PatientAccessCredentials): Promise<AuthUser>;
  logout(): Promise<void>;
}

export const getCsrfCookie = async () => {
  await checkupinoTransport.request<void>({
    method: "GET",
    path: "/sanctum/csrf-cookie",
  });
};

export const registerWithSession = async (credentials: {
  name: string;
  email: string;
  password: string;
  password_confirmation: string;
}) => {
  await getCsrfCookie();
  const response = await checkupinoTransport.request<void>({
    body: credentials,
    method: "POST",
    path: "/register",
  });
  if (response.status !== 204) throw new Error("Unexpected registration response.");
};

export const getCurrentUser = async () => {
  const response = await checkupinoTransport.request<ApiEnvelope<AuthUser>>({
    method: "GET",
    path: "/api/auth/me",
  });

  return response.data.data;
};

export const loginWithSession = async (credentials: LoginCredentials) => {
  await getCsrfCookie();
  await checkupinoTransport.request({ body: credentials, method: "POST", path: "/login" });

  return getCurrentUser();
};

const loginWithPatientAccess = async (credentials: PatientAccessCredentials) => {
  await getCsrfCookie();
  await checkupinoTransport.request({
    body: credentials,
    method: "POST",
    path: "/api/auth/patient-access",
  });

  return getCurrentUser();
};

export const logoutSession = async () => {
  await checkupinoTransport.request({ method: "POST", path: "/logout" });
};

export const sessionAuthGateway: SessionAuthGateway = {
  currentUser: getCurrentUser,
  login: loginWithSession,
  loginWithPatientAccess,
  logout: logoutSession,
};
