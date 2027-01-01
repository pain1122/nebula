import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import PatientAccess from "./PatientAccess";

const mocks = vi.hoisted(() => ({
  request: vi.fn(),
  verify: vi.fn(),
  legacy: vi.fn(),
  consumeRedirectIntent: vi.fn(),
  auth: vi.fn(),
}));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock("../../modules/checkupino/settings/SiteAppearance", () => ({ SiteLogo: () => null, useSiteBrand: () => ({ text: (value: string) => value, copy: () => "" }) }));
vi.mock("../AuthenticationInner/ParticlesAuth", () => ({
  default: ({ children }: PropsWithChildren) => <>{children}</>,
}));
vi.mock("../../modules/checkupino/auth/useAdminAuth", () => ({ useAdminAuth: mocks.auth }));
vi.mock("../../modules/checkupino/auth/gateway", () => ({ requestPatientOtp: mocks.request }));
vi.mock("../../modules/checkupino/auth/authority", () => ({
  adminAuthAuthority: {
    loginWithPatientOtp: mocks.verify,
    loginWithPatientAccess: mocks.legacy,
    consumeRedirectIntent: mocks.consumeRedirectIntent,
  },
}));
const challenge = "a".repeat(32);
const show = (token: string) =>
  render(
    <MemoryRouter initialEntries={["/patient-access#" + token]}>
      <Routes>
        <Route path="/patient-access" element={<PatientAccess />} />
        <Route path="/" element={<div>Signed in</div>} />
      </Routes>
    </MemoryRouter>,
  );
function identity() {
  fireEvent.change(screen.getByLabelText("product.auth.patientAccess.fullName"), {
    target: { value: "Sample Patient" },
  });
  fireEvent.change(screen.getByLabelText("product.auth.patientAccess.phone"), {
    target: { value: "09123456789" },
  });
}
async function request() {
  identity();
  fireEvent.click(screen.getByRole("button", { name: "product.auth.patientAccess.otpRequest" }));
  return screen.findByLabelText("product.auth.patientAccess.otpCode");
}
beforeEach(() => {
  mocks.auth.mockReturnValue({ status: "guest" });
  mocks.request.mockResolvedValue(challenge);
  mocks.verify.mockResolvedValue(undefined);
  mocks.legacy.mockResolvedValue(undefined);
});
describe("patient access short locator", () => {
  it("requests a challenge before authenticating, supports Persian digits and verifies once", async () => {
    show("A7K9Q2MX");
    expect(screen.getByText("product.auth.patientAccess.welcome")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "product.auth.title" })).not.toBeInTheDocument();
    const input = await request();
    expect(mocks.request).toHaveBeenCalledExactlyOnceWith({
      code: "A7K9Q2MX",
      full_name: "Sample Patient",
      phone: "09123456789",
    });
    expect(mocks.verify).not.toHaveBeenCalled();
    expect(mocks.legacy).not.toHaveBeenCalled();
    expect(screen.getByText("product.auth.patientAccess.otpNotice")).toBeInTheDocument();
    fireEvent.change(input, { target: { value: "۱۲۳۴۵۶" } });
    fireEvent.click(screen.getByRole("button", { name: "product.auth.patientAccess.otpVerify" }));
    await screen.findByText("Signed in");
    expect(mocks.verify).toHaveBeenCalledExactlyOnceWith({
      challenge_id: challenge,
      otp: "123456",
    });
  });
  it("renders six visible slots and handles full-code paste", async () => {
    const view = show("A7K9Q2MX");
    const input = await request();
    expect(view.container.querySelectorAll("[data-otp-slot]")).toHaveLength(6);
    fireEvent.paste(input, { clipboardData: { getData: () => "۱۲۳ ۴۵۶" } });
    expect(input).toHaveValue("123456");
    fireEvent.click(screen.getByRole("button", { name: "product.auth.patientAccess.otpVerify" }));
    await screen.findByText("Signed in");
    expect(mocks.verify).toHaveBeenCalledExactlyOnceWith({
      challenge_id: challenge,
      otp: "123456",
    });
  });

  it("never verifies malformed OTP, shows retry and can restart", async () => {
    show("A7K9Q2MX");
    const input = await request();
    fireEvent.change(input, { target: { value: "123" } });
    fireEvent.click(screen.getByRole("button", { name: "product.auth.patientAccess.otpVerify" }));
    expect(await screen.findByText("product.auth.patientAccess.otpInvalid")).toBeInTheDocument();
    expect(mocks.verify).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "product.auth.patientAccess.otpRestart" }));
    expect(screen.getByLabelText("product.auth.patientAccess.fullName")).toBeInTheDocument();
    expect(screen.queryByLabelText("product.auth.patientAccess.otpCode")).not.toBeInTheDocument();
  });
  it("does not navigate on a rejected OTP", async () => {
    mocks.verify.mockRejectedValueOnce(new Error("invalid"));
    show("A7K9Q2MX");
    const input = await request();
    fireEvent.change(input, { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: "product.auth.patientAccess.otpVerify" }));
    expect(await screen.findByText("product.auth.patientAccess.otpInvalid")).toBeInTheDocument();
    expect(screen.queryByText("Signed in")).not.toBeInTheDocument();
  });
  it("keeps the existing 64-character flow working", async () => {
    show("b".repeat(64));
    identity();
    fireEvent.click(screen.getByRole("button", { name: "product.auth.submit" }));
    await screen.findByText("Signed in");
    expect(mocks.legacy).toHaveBeenCalledExactlyOnceWith({
      token: "b".repeat(64),
      full_name: "Sample Patient",
      phone: "09123456789",
    });
    expect(mocks.request).not.toHaveBeenCalled();
  });
  it("does not offer a request for invalid locators or an authenticated session", async () => {
    const invalid = show("ILOU0000");
    expect(screen.getByText("product.auth.patientAccess.invalid")).toBeInTheDocument();
    expect(screen.queryByLabelText("product.auth.patientAccess.fullName")).not.toBeInTheDocument();
    invalid.unmount();
    mocks.auth.mockReturnValue({ status: "authenticated" });
    show("A7K9Q2MX");
    expect(screen.getByText("product.auth.patientAccess.signedIn")).toBeInTheDocument();
    await waitFor(() => expect(mocks.request).not.toHaveBeenCalled());
  });
});
