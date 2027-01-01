import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { openPreviewTab, usePreviewTab } from "./previewTab";

const owner = "staff-owner";
const nonce = "12345678-1234-4123-8123-123456789abc";
const origin = window.location.origin;
const envelope = (type: "ready" | "snapshot", patch: Record<string, unknown> = {}) => ({
  protocol: "checkupino.preview-tab.v1",
  nonce,
  kind: "questionnaire",
  owner,
  type,
  ...patch,
});
const message = (source: object, data: unknown, messageOrigin = origin) => {
  const event = new MessageEvent("message", { data, origin: messageOrigin });
  Object.defineProperty(event, "source", { value: source });
  void act(() => window.dispatchEvent(event));
};
const popup = () => {
  const tab = { postMessage: vi.fn<(message: unknown, targetOrigin: string) => void>() };
  vi.spyOn(window, "open").mockReturnValue(tab as unknown as Window);
  return tab;
};
const opener = () => {
  const tab = { postMessage: vi.fn<(message: unknown, targetOrigin: string) => void>() };
  Object.defineProperty(window, "opener", { value: tab, configurable: true, writable: true });
  return tab;
};
const valid = (value: unknown): value is { title: string } =>
  !!value && typeof value === "object" && typeof (value as { title?: unknown }).title === "string";

afterEach(() => {
  void act(() => window.dispatchEvent(new Event("pagehide")));
  window.opener = null;
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("transient staff preview tab", () => {
  it("opens only an opaque same-origin URL, snapshots once, and rejects foreign readiness", () => {
    const tab = popup();
    vi.spyOn(crypto, "randomUUID").mockReturnValue(nonce);
    const store = vi.spyOn(Storage.prototype, "setItem");
    const payload = { title: "unsaved private title" };
    expect(openPreviewTab("/panel/my/questionnaire", "questionnaire", payload, owner)).toBe(true);
    const href = String(vi.mocked(window.open).mock.calls[0][0]);
    expect(href).toBe(origin + "/panel/my/questionnaire?preview=" + nonce);
    payload.title = "edited after opening";
    message({}, envelope("ready"));
    message(tab, envelope("ready"), "https://foreign.invalid");
    message(tab, envelope("ready", { owner: "another-owner" }));
    message(tab, envelope("ready", { kind: "article" }));
    message(tab, envelope("ready", { nonce: "wrong" }));
    expect(tab.postMessage).not.toHaveBeenCalled();
    message(tab, envelope("ready"));
    expect(tab.postMessage).toHaveBeenCalledExactlyOnceWith(
      envelope("snapshot", { payload: { title: "unsaved private title" } }),
      origin,
    );
    message(tab, envelope("ready"));
    expect(tab.postMessage).toHaveBeenCalledTimes(1);
    expect(store).not.toHaveBeenCalled();
  });

  it("refuses external destinations, missing owner, and blocked popups", () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    expect(
      openPreviewTab("https://foreign.invalid/my/questionnaire", "questionnaire", {}, owner),
    ).toBe(false);
    expect(openPreviewTab("/panel/my/questionnaire", "questionnaire", {})).toBe(false);
    expect(open).not.toHaveBeenCalled();
    expect(openPreviewTab("/panel/my/questionnaire", "questionnaire", {}, owner)).toBe(false);
    expect(open).toHaveBeenCalledTimes(1);
  });

  it("expires the opener's memory handoff and never responds afterwards", () => {
    vi.useFakeTimers();
    const tab = popup();
    vi.spyOn(crypto, "randomUUID").mockReturnValue(nonce);
    expect(
      openPreviewTab("/panel/my/questionnaire", "questionnaire", { title: "draft" }, owner),
    ).toBe(true);
    vi.advanceTimersByTime(90_001);
    message(tab, envelope("ready"));
    expect(tab.postMessage).not.toHaveBeenCalled();
  });

  it("requires the exact opener and owner, ignores forged data, then detaches from the opener", () => {
    const source = opener();
    const result = renderHook(() => usePreviewTab(nonce, "questionnaire", true, valid, owner));
    expect(source.postMessage).toHaveBeenCalledWith(envelope("ready"), origin);
    message({}, envelope("snapshot", { payload: { title: "wrong source" } }));
    message(
      source,
      envelope("snapshot", { payload: { title: "wrong origin" } }),
      "https://foreign.invalid",
    );
    message(source, envelope("snapshot", { owner: "wrong", payload: { title: "wrong owner" } }));
    message(source, envelope("snapshot", { kind: "article", payload: { title: "wrong kind" } }));
    message(source, envelope("snapshot", { nonce: "wrong", payload: { title: "wrong nonce" } }));
    expect(result.result.current).toMatchObject({ data: null, error: false });
    message(source, envelope("snapshot", { payload: { title: "real preview" } }));
    expect(result.result.current).toMatchObject({ data: { title: "real preview" }, error: false });
    expect(window.opener).toBeNull();
    message(source, envelope("snapshot", { payload: { title: "replay" } }));
    expect(result.result.current.data?.title).toBe("real preview");
  });

  it("fails closed without staff authorization, nonce, opener, or a valid snapshot", () => {
    const source = opener();
    const disabled = renderHook(() => usePreviewTab(nonce, "questionnaire", false, valid, owner));
    expect(disabled.result.current).toMatchObject({ data: null, error: true });
    expect(source.postMessage).not.toHaveBeenCalled();
    disabled.unmount();
    const malformed = renderHook(() =>
      usePreviewTab("not-a-nonce", "questionnaire", true, valid, owner),
    );
    expect(malformed.result.current).toMatchObject({ data: null, error: true });
    expect(source.postMessage).not.toHaveBeenCalled();
    malformed.unmount();
    const result = renderHook(() => usePreviewTab(nonce, "questionnaire", true, valid, owner));
    message(source, envelope("snapshot", { payload: { title: 9 } }));
    expect(result.result.current).toMatchObject({ data: null, error: true });
    result.unmount();
    expect(window.opener).toBeNull();
    const reload = renderHook(() => usePreviewTab(nonce, "questionnaire", true, valid, owner));
    expect(reload.result.current).toMatchObject({ data: null, error: true });
  });

  it("times out a preview tab without receiving a snapshot", () => {
    vi.useFakeTimers();
    opener();
    const result = renderHook(() => usePreviewTab(nonce, "questionnaire", true, valid, owner));
    void act(() => vi.advanceTimersByTime(30_001));
    expect(result.result.current).toMatchObject({ data: null, error: true });
  });
});
