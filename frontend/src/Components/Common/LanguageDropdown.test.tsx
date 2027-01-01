import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it } from "vitest";
import { changeProductLanguage } from "../../i18n";
import LanguageDropdown from "./LanguageDropdown";

afterEach(async () => {
  await changeProductLanguage("en");
});

it("shows En, Fa and Ar while switching the menu and document language", async () => {
  await changeProductLanguage("en");
  const user = userEvent.setup();
  const { container } = render(<LanguageDropdown />);

  const english = screen.getByRole("button", { name: "Choose language" });
  expect(english).toHaveTextContent("En");
  await user.click(english);
  const farsi = screen.getByRole("menuitem", { name: "فارسی" });
  expect(farsi).toHaveTextContent("Fa");
  expect(screen.getByRole("menuitem", { name: "English" })).toHaveTextContent("En");
  await user.click(farsi);

  const farsiToggle = await screen.findByRole("button", { name: "انتخاب زبان" });
  expect(farsiToggle).toHaveTextContent("Fa");
  await user.click(farsiToggle);
  await user.click(screen.getByRole("menuitem", { name: "العربية" }));
  const arabicToggle = await screen.findByRole("button", { name: "اختيار اللغة" });
  expect(arabicToggle).toHaveTextContent("Ar");
  expect(document.documentElement).toHaveAttribute("dir", "rtl");
  expect(document.documentElement).toHaveAttribute("lang", "ar");
  expect(localStorage.getItem("checkupino.locale.v1")).toBe("ar");
  await user.click(arabicToggle);
  await user.click(screen.getByRole("menuitem", { name: "English" }));
  expect(await screen.findByRole("button", { name: "Choose language" })).toHaveTextContent("En");
  expect(within(container).queryByRole("img", { hidden: true })).toBeNull();
});
