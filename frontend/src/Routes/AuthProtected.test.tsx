import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import type { RoleName } from "../types/auth";
import AuthProtected from "./AuthProtected";
import { rootAdminOnly } from "./routeTypes";

const { profile, assessment } = vi.hoisted(() => ({
  profile: {
    id: 1,
    roles: ["admin"] as RoleName[],
    signed_in_with_patient_link: undefined as true | undefined,
  },
  assessment: {
    data: null as
      null | { state: "required"; intake_id: string } | { state: "complete" | "not_configured" },
    error: false,
    refetch: vi.fn<() => void>(),
  },
}));

vi.mock("../Components/Hooks/UserHooks", () => ({
  useProfile: () => ({
    loading: false,
    userProfile: profile,
  }),
}));
vi.mock("../Components/Common/LanguageDropdown", () => ({ default: () => null }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock("../modules/checkupino/profiles/useClinicalWrite", () => ({
  useClinicalRead: () => assessment,
}));
vi.mock("../pages/Questionnaire/PatientIntake", () => ({
  default: ({ intakeId, afterSubmission }: { intakeId: string; afterSubmission: () => void }) => (
    <button type="button" onClick={afterSubmission}>
      {intakeId}
    </button>
  ),
}));

const renderToolboxGuard = (roles: RoleName[]) => {
  profile.roles = roles;

  render(
    <MemoryRouter initialEntries={["/dev/widgets"]}>
      <Routes>
        <Route
          path="/dev/widgets"
          element={
            <AuthProtected allowedRoles={rootAdminOnly}>
              <p>toolbox content</p>
            </AuthProtected>
          }
        />
        <Route path="/" element={<p>product dashboard</p>} />
        <Route path="/login" element={<p>admin login</p>} />
        <Route path="/doctor/reservations" element={<p>doctor panel</p>} />
      </Routes>
    </MemoryRouter>,
  );
};

describe("root toolbox route authority", () => {
  it("allows root administrators", () => {
    renderToolboxGuard(["root-admin"]);
    expect(screen.getByText("toolbox content")).toBeInTheDocument();
  });

  it("redirects ordinary administrators to the product dashboard", () => {
    renderToolboxGuard(["admin"]);
    expect(screen.getByText("product dashboard")).toBeInTheDocument();
  });

  it("redirects doctors to their own panel without granting toolbox access", () => {
    renderToolboxGuard(["doctor"]);
    expect(screen.getByText("product dashboard")).toBeInTheDocument();
    expect(screen.queryByText("toolbox content")).toBeNull();
  });
});

describe("patient panel assessment gate", () => {
  const intake = "01m9j4496cejn5hn5nf421df83";
  const panel = () => (
    <MemoryRouter initialEntries={["/my/articles"]}>
      <Routes>
        <Route
          path="/my/articles"
          element={
            <AuthProtected allowedRoles={["patient"]}>
              <p>Private article library</p>
            </AuthProtected>
          }
        />
      </Routes>
    </MemoryRouter>
  );

  it.each([
    [null, false],
    [{ state: "required", intake_id: intake }, false],
    [{ state: "complete" }, false],
    [null, true],
  ] as const)("opens invitation deep links without assessment status %j", (data, error) => {
    profile.roles = ["patient"];
    profile.signed_in_with_patient_link = true;
    assessment.data = data;
    assessment.error = error;
    assessment.refetch.mockClear();
    render(panel());
    expect(screen.getByText("Private article library")).toBeVisible();
    expect(assessment.refetch).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: intake })).toBeNull();
  });

  it("opens a shared panel article for an ordinary patient sign-in", () => {
    profile.roles = ["patient"];
    profile.signed_in_with_patient_link = undefined;
    assessment.data = { state: "required", intake_id: intake };
    assessment.error = false;
    render(panel());
    expect(screen.getByText("Private article library")).toBeVisible();
    expect(screen.queryByText("intake.requiredForPanel")).toBeNull();
  });

  it("opens the panel for invitation patients when no default assessment is configured", () => {
    profile.roles = ["patient"];
    profile.signed_in_with_patient_link = true;
    assessment.data = { state: "not_configured" };
    assessment.error = false;
    render(panel());
    expect(screen.getByText("Private article library")).toBeVisible();
  });
});

describe("questionnaire preview route exception", () => {
  it.each([
    ["admin", "12345678-1234-4123-8123-123456789abc", true],
    ["root-admin", "12345678-1234-4123-8123-123456789abc", true],
    ["admin", "invalid", false],
    ["doctor", "12345678-1234-4123-8123-123456789abc", false],
  ] as const)("checks %s, nonce and role", (role, nonce, allowed) => {
    profile.roles = [role];
    render(
      <MemoryRouter initialEntries={["/my/questionnaire?preview=" + nonce]}>
        <Routes>
          <Route
            path="/my/questionnaire"
            element={
              <AuthProtected allowedRoles={["patient"]}>
                <p>preview route</p>
              </AuthProtected>
            }
          />
          <Route path="/" element={<p>dashboard</p>} />
          <Route path="*" element={<p>other</p>} />
        </Routes>
      </MemoryRouter>,
    );
    expect(!!screen.queryByText("preview route")).toBe(allowed);
  });
});
