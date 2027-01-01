import { useEffect, useState } from "react";

export type PreviewTabKind = "article" | "questionnaire";

const protocol = "checkupino.preview-tab.v1";
const senderLifetime = 90_000;
const receiverLifetime = 30_000;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const isPreviewNonce = (value: string | null): value is string =>
  typeof value === "string" && uuid.test(value);

function isEnvelope(
  value: unknown,
  nonce: string,
  kind: PreviewTabKind,
  owner: string,
  type: "ready" | "snapshot",
): value is { payload?: unknown } {
  if (!value || typeof value !== "object") return false;
  const envelope = value as Record<string, unknown>;
  return (
    envelope.protocol === protocol &&
    envelope.nonce === nonce &&
    envelope.kind === kind &&
    envelope.owner === owner &&
    envelope.type === type
  );
}

/** Open only a same-origin product URL. Retain one immutable snapshot in memory for a single bounded handshake. */
export function openPreviewTab<T>(
  href: string,
  kind: PreviewTabKind,
  payload: T,
  owner?: string,
): boolean {
  if (!owner) return false;
  let url: URL, nonce: string, snapshot: T;
  try {
    url = new URL(href, window.location.origin);
    if (url.origin !== window.location.origin || url.username || url.password) return false;
    nonce = crypto.randomUUID();
    if (!isPreviewNonce(nonce)) return false;
    snapshot = structuredClone(payload);
    url.searchParams.set("preview", nonce);
  } catch {
    return false;
  }
  // Same-origin opener is needed for the one-time handshake; the receiver severs it after delivery.
  let tab: Window | null;
  try {
    tab = window.open(url.href, "_blank");
  } catch {
    return false;
  }
  if (!tab) return false;
  const origin = window.location.origin;
  let timer: ReturnType<typeof setTimeout>;
  const cleanup = () => {
    window.removeEventListener("message", receive);
    window.removeEventListener("pagehide", cleanup);
    clearTimeout(timer);
  };
  const receive = (event: MessageEvent<unknown>) => {
    if (
      event.origin !== origin ||
      event.source !== tab ||
      !isEnvelope(event.data, nonce, kind, owner, "ready")
    )
      return;
    cleanup();
    try {
      tab?.postMessage(
        { protocol, nonce, kind, owner, type: "snapshot", payload: snapshot },
        origin,
      );
    } catch {
      // A navigated or closed tab cannot receive the unsaved snapshot; the receiver times out.
    }
  };
  window.addEventListener("message", receive);
  window.addEventListener("pagehide", cleanup, { once: true });
  timer = setTimeout(cleanup, senderLifetime);
  return true;
}

type PreviewState<T> = { key: string; data: T | null; error: boolean };

/** No storage, backend read, or patient authentication. A direct/reloaded link fails closed. */
export function usePreviewTab<T>(
  nonce: string | null,
  kind: PreviewTabKind,
  enabled: boolean,
  validate: (value: unknown) => value is T,
  owner?: string,
): { data: T | null; error: boolean } {
  const valid = enabled && !!owner && isPreviewNonce(nonce);
  const key = valid ? JSON.stringify([nonce, kind, owner]) : "";
  const [state, setState] = useState<PreviewState<T> | null>(null);
  useEffect(() => {
    if (!enabled || !owner || !isPreviewNonce(nonce)) return;
    const opener = window.opener as Window | null;
    if (!opener || opener === window) return;
    const origin = window.location.origin;
    let timer: ReturnType<typeof setTimeout>;
    const cleanup = () => {
      window.removeEventListener("message", receive);
      clearTimeout(timer);
    };
    const fail = () => {
      cleanup();
      setState({ key, data: null, error: true });
    };
    const receive = (event: MessageEvent<unknown>) => {
      if (
        event.origin !== origin ||
        event.source !== opener ||
        !isEnvelope(event.data, nonce, kind, owner, "snapshot")
      )
        return;
      cleanup();
      try {
        if (!validate(event.data.payload)) {
          setState({ key, data: null, error: true });
          return;
        }
        setState({ key, data: event.data.payload, error: false });
      } catch {
        setState({ key, data: null, error: true });
      } finally {
        // Remove the reverse-tab relationship before the read-only view renders links.
        try {
          window.opener = null;
        } catch {
          /* Browser may forbid changing the opener. */
        }
      }
    };
    window.addEventListener("message", receive);
    timer = setTimeout(fail, receiverLifetime);
    try {
      opener.postMessage({ protocol, nonce, kind, owner, type: "ready" }, origin);
    } catch {
      fail();
    }
    return cleanup;
  }, [enabled, nonce, kind, owner, key, validate]);
  if (!valid) return { data: null, error: true };
  if (state?.key === key) return state;
  return { data: null, error: !window.opener };
}
