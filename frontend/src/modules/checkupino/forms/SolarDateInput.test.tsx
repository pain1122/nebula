import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { SolarDateInput } from "./SolarDateInput";

describe("Solar Hijri date picker", () => {
  it("displays Persian digits and submits the canonical Gregorian day", () => {
    const changed = vi.fn<(date: string) => void>();
    render(
      <form aria-label="Health assessment">
        <label htmlFor="exam">تاریخ معاینه</label>
        <SolarDateInput id="exam" name="exam" defaultValue="2025-03-20" onValueChange={changed} />
      </form>,
    );
    const input = screen.getByLabelText("تاریخ معاینه");
    expect(input).toHaveValue("۱۴۰۳/۱۲/۳۰");
    fireEvent.change(input, { target: { value: "۱۴۰۴/۰۱/۰۱" } });
    expect(changed).toHaveBeenLastCalledWith("2025-03-21");
    const form = screen.getByRole<HTMLFormElement>("form", { name: "Health assessment" });
    expect(new FormData(form).get("exam")).toBe("2025-03-21");
    fireEvent.change(input, { target: { value: "۱۴۰۴/۱۲/۳۰" } });
    expect(input).toBeInvalid();
    expect(changed).toHaveBeenLastCalledWith("");
  });

  it("opens the month grid, advances with the keyboard, and keeps date bounds", async () => {
    const user = userEvent.setup();
    const changed = vi.fn<(date: string) => void>();
    render(
      <SolarDateInput
        aria-label="Date"
        locale="en"
        defaultValue="2025-03-21"
        min="2025-03-21"
        max="2025-03-22"
        onValueChange={changed}
      />,
    );

    const picker = screen.getByRole("button", { name: "Open Solar Hijri calendar" });
    await user.click(picker);
    const dialog = await screen.findByRole("dialog", { name: "Solar Hijri calendar" });
    expect(within(dialog).getByRole("button", { name: "Previous month" })).toBeDisabled();
    expect(within(dialog).getByRole("button", { name: "Next month" })).toBeDisabled();
    expect(within(dialog).getByRole("button", { pressed: true })).toHaveFocus();
    await user.keyboard("{ArrowRight}{Enter}");
    expect(changed).toHaveBeenLastCalledWith("2025-03-22");
    expect(screen.getByRole("textbox", { name: "Date" })).toHaveValue("1404/01/02");
    expect(picker).toHaveFocus();
  });
});
