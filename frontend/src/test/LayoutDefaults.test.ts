import { afterEach, describe, expect, it, vi } from "vitest";
import { LAYOUT_SIDEBAR_TYPES } from "../Components/constants/layout";

const key = "nebula.layout.settings";
afterEach(() => {
  localStorage.removeItem(key);
  vi.resetModules();
});

describe("default sidebar appearance", () => {
  it("defaults to dark for a fresh layout", async () => {
    localStorage.removeItem(key);
    const { initialState } = await import("../slices/layouts/reducer");
    expect(initialState.leftSidebarType).toBe("dark");
  });
  it("upgrades an untouched former light default and persists the new version", async () => {
    localStorage.setItem(
      key,
      JSON.stringify({ leftSidebarType: "light", layoutType: "vertical", layoutModeType: "light" }),
    );
    const {
      initialState,
      default: reducer,
      changeSidebarThemeAction,
    } = await import("../slices/layouts/reducer");
    expect(initialState.leftSidebarType).toBe("dark");
    expect(initialState.layoutModeType).toBe("light");
    reducer(initialState, changeSidebarThemeAction(LAYOUT_SIDEBAR_TYPES.LIGHT));
    expect(JSON.parse(localStorage.getItem(key)!).layoutDefaultsVersion).toBe(2);
    expect(JSON.parse(localStorage.getItem(key)!).leftSidebarType).toBe("light");
  });
  it.each([
    { leftSidebarType: "light", layoutDefaultsVersion: 2 },
    { leftSidebarType: "light", layoutType: "horizontal" },
    { leftSidebarType: "gradient-2" },
  ])("retains a customized sidebar %j", async (stored) => {
    localStorage.setItem(key, JSON.stringify(stored));
    const { initialState } = await import("../slices/layouts/reducer");
    expect(initialState.leftSidebarType).toBe(stored.leftSidebarType);
  });
});
