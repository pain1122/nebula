import type { ApiEnvelope } from "../api/types";
import { checkupinoTransport } from "../api/transport";
import type {
  AuthUser,
  LoginCredentials,
  PatientAccessCredentials,
  PatientOtpRequestCredentials,
  PatientOtpVerifyCredentials,
} from "./types";

export interface SessionAuthGateway {
  currentUser(): Promise<AuthUser>;
  login(credentials: LoginCredentials): Promise<AuthUser>;
  loginWithPatientAccess(credentials: PatientAccessCredentials): Promise<AuthUser>;
  loginWithPatientOtp(credentials: PatientOtpVerifyCredentials): Promise<AuthUser>;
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

export const requestPatientOtp = async (payload: PatientOtpRequestCredentials): Promise<string> => {
  await getCsrfCookie();
  const response = await checkupinoTransport.request<unknown>({
    body: payload,
    method: "POST",
    path: "/api/auth/patient-access/otp/request",
  });
  const result = response.data;
  if (
    response.status !== 202 ||
    typeof result !== "object" ||
    result === null ||
    !("challenge_id" in result) ||
    typeof result.challenge_id !== "string" ||
    !/^[0-9a-f]{32}$/.test(result.challenge_id)
  ) {
    throw new Error("Unexpected OTP request response.");
  }
  return result.challenge_id;
};

export const verifyPatientOtp = async (payload: PatientOtpVerifyCredentials): Promise<AuthUser> => {
  await getCsrfCookie();
  const response = await checkupinoTransport.request<unknown>({
    body: payload,
    method: "POST",
    path: "/api/auth/patient-access/otp/verify",
  });
  const result = response.data;
  if (
    response.status !== 200 ||
    typeof result !== "object" ||
    result === null ||
    !("success" in result) ||
    result.success !== true
  ) {
    throw new Error("Unexpected OTP verification response.");
  }
  return getCurrentUser();
};

export const logoutSession = async () => {
  await checkupinoTransport.request({ method: "POST", path: "/logout" });
};

export const sessionAuthGateway: SessionAuthGateway = {
  currentUser: getCurrentUser,
  login: loginWithSession,
  loginWithPatientAccess,
  loginWithPatientOtp: verifyPatientOtp,
  logout: logoutSession,
};
