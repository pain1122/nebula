import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { clinicalRequest, patientAccessLink } from "../../modules/checkupino/profiles/onboarding";

export default function PatientAccessLinkBox({
  patientId,
  savedUrl,
  canIssue,
}: {
  readonly patientId: string;
  readonly savedUrl: string | null;
  readonly canIssue: boolean;
}) {
  const { t } = useTranslation();
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const operation = useRef<AbortController | null>(null);
  const [issuedUrl, setIssuedUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const url = canIssue ? (savedUrl ?? issuedUrl) : null;

  useEffect(() => () => operation.current?.abort(), []);

  const issue = async () => {
    if (operation.current) return;
    const request = new AbortController();
    operation.current = request;
    setBusy(true);
    setMessage("");
    try {
      const link = await clinicalRequest(
        "POST",
        `/api/admin/clinical-accounts/${patientId}/access-link`,
        patientAccessLink.refine((value) => value.patient_id === patientId),
        request.signal,
      );
      setIssuedUrl(link.access_url);
    } catch {
      if (!request.signal.aborted) setMessage("onboarding.accessLinkError");
    } finally {
      operation.current = null;
      if (!request.signal.aborted) setBusy(false);
    }
  };

  const copy = async () => {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setMessage("onboarding.accessLinkCopied");
    } catch {
      input.current?.focus();
      input.current?.select();
      setMessage("onboarding.accessLinkCopyUnavailable");
    }
  };

  return (
    <section className="border rounded p-3 mb-3" aria-label={t("onboarding.patientAccessLink")}>
      {url ? (
        <>
          <label className="form-label fw-semibold" htmlFor={inputId}>
            {t("onboarding.patientAccessLink")}
          </label>
          <div className="d-flex flex-wrap gap-2">
            <input
              id={inputId}
              ref={input}
              dir="ltr"
              className="form-control flex-grow-1 w-auto"
              value={url}
              readOnly
            />
            <button type="button" className="btn btn-soft-primary" onClick={() => void copy()}>
              {t("onboarding.copyAccessLink")}
            </button>
          </div>
        </>
      ) : (
        <>
          <h2 className="h6">{t("onboarding.patientAccessLink")}</h2>
          {canIssue ? (
            <button
              type="button"
              className="btn btn-soft-primary"
              disabled={busy}
              onClick={() => void issue()}
            >
              {t(busy ? "onboarding.loading" : "onboarding.createAccessLink")}
            </button>
          ) : (
            <p className="text-muted mb-0">{t("onboarding.accessLinkUnavailable")}</p>
          )}
        </>
      )}
      {message && (
        <p className="small mb-0 mt-2" role="status">
          {t(message)}
        </p>
      )}
    </section>
  );
}
