import { beforeEach, describe, expect, it, vi } from "vitest";
import { requestPatientOtp, verifyPatientOtp } from "./gateway";

const transport = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("../api/transport", () => ({ checkupinoTransport: transport }));

const identity = { code: "A7K9Q2MX", full_name: "Sample Patient", phone: "09123456789" };
const verification = { challenge_id: "a".repeat(32), otp: "123456" };
beforeEach(() => {
  transport.request.mockResolvedValueOnce({ status: 204 });
});

describe("patient OTP gateway", () => {
  it("uses bare JSON challenge response, with CSRF first", async () => {
    transport.request.mockResolvedValueOnce({
      status: 202,
      data: { challenge_id: verification.challenge_id },
    });
    await expect(requestPatientOtp(identity)).resolves.toBe(verification.challenge_id);
    expect(transport.request.mock.calls).toEqual([
      [{ method: "GET", path: "/sanctum/csrf-cookie" }],
      [{ body: identity, method: "POST", path: "/api/auth/patient-access/otp/request" }],
    ]);
  });
  it.each([{ data: { challenge_id: verification.challenge_id } }, { challenge_id: 42 }, null])(
    "rejects malformed or enveloped response %#",
    async (data) => {
      transport.request.mockResolvedValueOnce({ status: 202, data });
      await expect(requestPatientOtp(identity)).rejects.toThrow("Unexpected OTP request response.");
    },
  );
  it("loads the current patient only after verification success", async () => {
    const user = { roles: ["patient"], id: 1 };
    transport.request.mockResolvedValueOnce({ status: 200, data: { success: true } });
    transport.request.mockResolvedValueOnce({ status: 200, data: { data: user } });
    await expect(verifyPatientOtp(verification)).resolves.toEqual(user);
    expect(transport.request.mock.calls).toEqual([
      [{ method: "GET", path: "/sanctum/csrf-cookie" }],
      [{ body: verification, method: "POST", path: "/api/auth/patient-access/otp/verify" }],
      [{ method: "GET", path: "/api/auth/me" }],
    ]);
  });
  it("never fetches user if verification response is unsuccessful", async () => {
    transport.request.mockResolvedValueOnce({ status: 200, data: { success: false } });
    await expect(verifyPatientOtp(verification)).rejects.toThrow(
      "Unexpected OTP verification response.",
    );
    expect(transport.request).toHaveBeenCalledTimes(2);
  });
});
