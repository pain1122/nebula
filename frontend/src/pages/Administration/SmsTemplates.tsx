import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Card, CardBody, CardHeader, Container } from "reactstrap";
import BreadCrumb from "../../Components/Common/BreadCrumb";
import { useShellAuth } from "../../Layouts/ShellAuthContext";
import { useSiteAppearance } from "../../modules/checkupino/settings/SiteAppearance";
import {
  canManageSmsTemplates, parsePatternDraft, readSmsTemplates, smsTemplatePath, writeSmsTemplates,
  type SmsTemplateSnapshot, type SmsTemplateValue,
} from "../../modules/checkupino/settings/smsTemplates";
import ActionDialog from "./ActionDialog";

function Workspace({ hospitalSite }: { hospitalSite: boolean }) {
  const { t } = useTranslation();
  const [snapshot, setSnapshot] = useState<SmsTemplateSnapshot | null>(null);
  const [draft, setDraft] = useState<string[]>([]);
  const [failed, setFailed] = useState(false);
  const [version, setVersion] = useState(0);
  const [preview, setPreview] = useState<SmsTemplateValue[] | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [uncertain, setUncertain] = useState(false);

  const refresh = () => {
    setPreview(null); setConfirmed(false); setSnapshot(null); setFailed(false);
    setUncertain(false); setVersion(value => value + 1);
  };
  useEffect(() => {
    const controller = new AbortController();
    void readSmsTemplates(hospitalSite, controller.signal).then(result => {
      if (controller.signal.aborted) return;
      setSnapshot(result);
      setDraft(result.patterns.map(row => row.pattern_id === null ? "" : String(row.pattern_id)));
    }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [hospitalSite, version]);

  const parsed = draft.map(parsePatternDraft);
  const numbers = parsed.filter((v): v is number => typeof v === "number");
  const valid = snapshot !== null && parsed.length === snapshot.patterns.length &&
    parsed.every(v => v !== undefined) && new Set(numbers).size === numbers.length;
  const changed = snapshot?.patterns.some((row, index) => row.source !== "site" || parsed[index] !== row.pattern_id);
  const close = () => { setPreview(null); setConfirmed(false); };

  return <Card>
    <CardHeader><h2 className="card-title mb-0">{t("smsTemplates.title")}</h2></CardHeader>
    <CardBody>
      <p>{t("smsTemplates.description")}</p>
      <p className="text-muted">{t("smsTemplates.hint")}</p>
      <button type="button" className="btn btn-light mb-3" disabled={preview !== null} onClick={refresh}>{t("generalSettings.refresh")}</button>
      {uncertain && <p role="alert" className="alert alert-warning">{t("adminManage.uncertain")}</p>}
      {failed ? <p role="alert" className="alert alert-danger">{t("smsTemplates.unavailable")}</p> : !snapshot ? <output>{t("adminManage.loading")}</output> :
        <form onSubmit={event => {
          event.preventDefault();
          if (!valid || !changed || uncertain || preview) return;
          setConfirmed(false);
          setPreview(snapshot.patterns.map((row, index) => ({ purpose: row.purpose, pattern_id: parsed[index] ?? null })));
        }}>
          <fieldset disabled={preview !== null || uncertain}>
            {snapshot.patterns.map((row, index) => <div className="mb-3" key={row.purpose}>
              <label className="form-label" htmlFor={"sms-purpose-" + row.purpose}>{t("smsTemplates." + row.purpose)}</label>
              <input id={"sms-purpose-" + row.purpose} type="text" inputMode="numeric" dir="ltr" className="form-control"
                aria-invalid={parsed[index] === undefined} value={draft[index] ?? ""}
                onChange={event => setDraft(current => current.map((value, i) => i === index ? event.target.value : value))} />
              <small className="text-muted">{t("smsTemplates.source." + row.source)}</small>
              {parsed[index] === undefined && <p role="alert" className="text-danger">{t("smsTemplates.invalid")}</p>}
            </div>)}
            <button type="submit" className="btn btn-primary" disabled={!valid || !changed}>{t("generalSettings.save")}</button>
          </fieldset>
        </form>}
      {snapshot && preview && <ActionDialog
        target={{
          title: t("smsTemplates.confirmTitle"), path: smsTemplatePath, method: "PUT",
          body: { revision: snapshot.revision, patterns: preview, confirmed: true }, reasonRequired: false,
          verify: async signal => {
            const latest = await readSmsTemplates(hospitalSite, signal);
            if (latest.revision !== snapshot.revision) throw new Error("SMS template revision changed.");
          },
          write: writeSmsTemplates(hospitalSite, snapshot, preview),
        }}
        valid={confirmed} onClose={close} onSaved={refresh} onUncertain={() => setUncertain(true)}>
        <p>{t("smsTemplates.hint")}</p>
        {preview.map(row => <p key={row.purpose}>{t("smsTemplates." + row.purpose)}: <bdi>{row.pattern_id ?? t("smsTemplates.source.unset")}</bdi></p>)}
        <label className="form-check mb-3"><input type="checkbox" className="form-check-input" checked={confirmed}
          onChange={event => setConfirmed(event.target.checked)} /><span className="form-check-label">{t("smsTemplates.confirm")}</span></label>
      </ActionDialog>}
    </CardBody>
  </Card>;
}

export default function SmsTemplates() {
  const { t } = useTranslation();
  const { userProfile } = useShellAuth();
  const { hospitalSite } = useSiteAppearance();
  const authorized = userProfile && canManageSmsTemplates(userProfile.roles, hospitalSite);
  useEffect(() => { document.title = t("smsTemplates.title"); }, [t]);
  return <div className="page-content"><Container fluid>
    <BreadCrumb title={t("smsTemplates.title")} pageTitle={t("navigation.settings")} />
    {authorized && userProfile ? <Workspace key={String(userProfile.id) + ":" + hospitalSite} hospitalSite={hospitalSite} /> :
      <p role="alert" className="alert alert-danger">{t("smsTemplates.unavailable")}</p>}
  </Container></div>;
}
