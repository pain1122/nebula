import type { AuthIdentity } from "../../../core";

export type RoleName = "admin" | "doctor" | "patient" | "root-admin";

export interface AuthUser extends AuthIdentity {
  readonly doctor_profile: Readonly<Record<string, unknown>> | null;
  readonly email: string;
  readonly id: number;
  readonly name: string;
  readonly phone?: string | null;
  readonly public_id: string;
  readonly roles: readonly RoleName[];
  readonly signed_in_with_patient_link?: true;
}

export interface LoginCredentials {
  readonly email: string;
  readonly password: string;
  readonly remember?: boolean;
}

export interface PatientAccessCredentials {
  readonly token: string;
  readonly full_name: string;
  readonly phone: string;
}

export interface PatientOtpRequestCredentials {
  readonly code: string;
  readonly full_name: string;
  readonly phone: string;
}

export interface PatientOtpVerifyCredentials {
  readonly challenge_id: string;
  readonly otp: string;
}
