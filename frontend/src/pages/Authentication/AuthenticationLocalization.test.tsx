import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { changeProductLanguage } from "../../i18n";
import { classifyWireFailure, TransportError } from "../../modules/checkupino/api/wire";
import { store } from "../../store";
import ForgetPasswordPage from "./ForgetPassword";
import Register from "./Register";
import UserProfile from "./user-profile";

const { auth, registerWithSession } = vi.hoisted(() => ({
  auth: { signedIn: true },
  registerWithSession: vi.fn(),
}));

vi.mock("../../modules/checkupino/auth/gateway", async (original) => ({
  ...(await original<typeof import("../../modules/checkupino/auth/gateway")>()),
  registerWithSession,
}));

vi.mock("../../Components/Hooks/UserHooks", () => ({
  useProfile: () => ({
    loading: false,
    userProfile: auth.signedIn
      ? {
          email: "admin@example.test",
          id: 7,
          name: "Velzon Admin",
          roles: ["admin"],
        }
      : null,
  }),
}));

const renderRoute = (component: React.ReactNode) =>
  render(
    <Provider store={store}>
      <MemoryRouter>{component}</MemoryRouter>
    </Provider>,
  );

afterEach(async () => {
  auth.signedIn = true;
  registerWithSession.mockReset();
  await changeProductLanguage("en");
});

describe("restored authentication localization", () => {
  it("translates the existing forgot-password surface in place", async () => {
    await changeProductLanguage("en");
    renderRoute(<ForgetPasswordPage />);

    expect(screen.getByRole("heading", { name: "Forgot Password?" })).toBeInTheDocument();
    expect(screen.getByPlaceholderText("Enter email")).toBeInTheDocument();

    await changeProductLanguage("fa");

    expect(
      await screen.findByRole("heading", { name: "رمز عبور را فراموش کرده‌اید؟" }),
    ).toBeInTheDocument();
    expect(screen.getByPlaceholderText("ایمیل را وارد کنید")).toBeInTheDocument();
  });

  it("translates registration and lets a visitor correct a rejected email", async () => {
    const user = userEvent.setup();
    auth.signedIn = false;
    const duplicateEmail = "این ایمیل قبلاً ثبت شده است. از ایمیل دیگری استفاده کنید.";
    registerWithSession.mockRejectedValueOnce(
      new TransportError(
        classifyWireFailure({ status: 422, data: { errors: { email: [duplicateEmail] } } }),
      ),
    );
    await changeProductLanguage("fa");
    const { container } = renderRoute(<Register />);

    expect(screen.getByRole("heading", { name: "ایجاد حساب جدید" })).toBeInTheDocument();

    await user.type(container.querySelector<HTMLInputElement>('input[name="email"]')!, "a@b.test");
    await user.type(
      container.querySelector<HTMLInputElement>('input[name="name"]')!,
      "Test Patient",
    );
    await user.type(
      container.querySelector<HTMLInputElement>('input[name="password"]')!,
      "secret-value",
    );
    await user.type(
      container.querySelector<HTMLInputElement>('input[name="password_confirmation"]')!,
      "secret-value",
    );
    await user.click(screen.getByRole("button", { name: "ثبت‌نام" }));

    expect(await screen.findByText(duplicateEmail)).toBeInTheDocument();
    expect(registerWithSession).toHaveBeenCalledWith({
      name: "Test Patient",
      email: "a@b.test",
      password: "secret-value",
      password_confirmation: "secret-value",
    });
    expect(screen.getByRole("button", { name: "ثبت‌نام" })).toBeEnabled();
  });

  it("translates the restored profile labels while preserving session identity", async () => {
    await changeProductLanguage("en");
    renderRoute(<UserProfile />);

    expect(screen.getByText("Velzon Admin")).toBeInTheDocument();
    expect(screen.getByText("Email Id: admin@example.test")).toBeInTheDocument();
    expect(screen.getByText("Change User Name")).toBeInTheDocument();

    await changeProductLanguage("fa");

    expect(await screen.findByText("ایمیل: admin@example.test")).toBeInTheDocument();
    expect(screen.getByText("تغییر نام کاربری")).toBeInTheDocument();
    expect(screen.getByText("Velzon Admin")).toBeInTheDocument();
  });
});
