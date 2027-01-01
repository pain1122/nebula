import { useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Card, CardBody, CardHeader } from "reactstrap";
import {
  readSiteSettings,
  saveSiteSettings,
  useSiteAppearance,
  logoUploads,
  type LogoFiles,
} from "../../modules/checkupino/settings/SiteAppearance";
import SiteAppearanceFields from "../../modules/checkupino/settings/SiteAppearanceFields";
import { TransportError } from "../../modules/checkupino/api/wire";

type Snapshot = Awaited<ReturnType<typeof readSiteSettings>>;

export default function SiteAppearanceEditor() {
  const { t } = useTranslation();
  const { updateAppearance } = useSiteAppearance();
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [saving, setSaving] = useState(false);
  const [logos, setLogos] = useState<LogoFiles>({});
  const [message, setMessage] = useState<"saved" | "failed" | "conflict" | "invalidLogo" | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void readSiteSettings(controller.signal).then((value) => {
      if (!controller.signal.aborted) setSnapshot(value);
    }).catch(() => {
      if (!controller.signal.aborted) setMessage("failed");
    });
    return () => controller.abort();
  }, [refresh]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!snapshot || saving) return;
    setSaving(true);
    setMessage(null);
    try {
      const saved = await saveSiteSettings(snapshot.settings, snapshot.revision, logos);
      setSnapshot(saved);
      setLogos({});
      updateAppearance(saved.settings);
      setMessage("saved");
    } catch (error) {
      setMessage(error instanceof TransportError && error.wire.status === 409 ? "conflict"
        : error instanceof TransportError && Object.values(logoUploads).some((field) => error.wire.errors[field]) ? "invalidLogo" : "failed");
    } finally {
      setSaving(false);
    }
  };

  const reload = () => {
    setSnapshot(null);
    setLogos({});
    setMessage(null);
    setRefresh((value) => value + 1);
  };

  return <Card>
    <CardHeader><h2 className="card-title mb-0">{t("siteAppearance.title")}</h2></CardHeader>
    <CardBody>
      {message && <output className={message === "saved" ? "d-block text-success" : "d-block text-danger"}>
        {t(`siteAppearance.${message}`)}
      </output>}
      {(!snapshot && message === "failed" || message === "conflict") &&
        <button type="button" className="btn btn-light mb-3" onClick={reload}>{t("siteAppearance.reload")}</button>}
      {snapshot && <form onSubmit={submit}>
        <fieldset disabled={saving || message === "conflict"}>
          <SiteAppearanceFields settings={snapshot.settings} logos={logos} onChange={settings => { setSnapshot({ ...snapshot, settings }); setMessage(null); }} onLogos={value => { setLogos(value); setMessage(null); }} onInvalidLogo={() => setMessage("invalidLogo")} />
          <button type="submit" className="btn btn-primary mt-3">{t("siteAppearance.save")}</button>
        </fieldset>
      </form>}
    </CardBody>
  </Card>;
}
