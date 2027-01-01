import { useEffect, useRef, useState, type FormEvent, type ChangeEvent } from "react";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router-dom";
import { Card, CardBody, CardHeader, Container } from "reactstrap";
import { z } from "../../modules/checkupino/forms";
import { checkupinoTransport } from "../../modules/checkupino/api/transport";
import { TransportError } from "../../modules/checkupino/api/wire";
import { recentPasswordCoordinator, isRecentPasswordCancellation } from "../../modules/checkupino/auth/recentPassword";
import { RecentPasswordDialog, useRecentPasswordDialogPrompt } from "../../modules/checkupino/overlays";
import { normalizeProductLocale } from "../../modules/checkupino/preferences/localization";
import { logoUploads, siteLocalizedFields, siteAppearanceLocales, type LogoField, type LogoFiles, type SiteAppearanceSettings } from "../../modules/checkupino/settings/SiteAppearance";
import SiteAppearanceFields from "../../modules/checkupino/settings/SiteAppearanceFields";
import { useShellAuth } from "../../Layouts/ShellAuthContext";

const BASE = "/api/admin/hospital-provisioning"; const PRODUCTION_RESERVE=BASE+"/production-plans";
const localized = z.object({ en: z.string(), fa: z.string(), ar: z.string().optional() });
const stage = z.object({ status: z.enum(["queued","running","complete","failed","deferred"]), attempts: z.number(), started_at: z.string().nullable(), finished_at: z.string().nullable(), code: z.string().nullable() });
const runSchema = z.object({ id: z.string(), domain: z.string(), name: localized, mode: z.enum(["simulation","local","plan","production_plan"]), local_url:z.string().nullable().optional(), plan_sha256:z.string().regex(/^[a-f0-9]{64}$/).nullable().optional(), status: z.enum(["queued","running","failed","simulated_complete","local_ready","planned","execution_queued","execution_running","execution_failed","infra_ready","cleanup_running","reserved","protected_active","production_live"]), stages: z.record(z.string(),stage), created_at:z.string(), updated_at:z.string() });
export const provisioningIndexSchema = z.object({ mode:z.enum(["simulation","local","plan","production_plan"]), base_domain:z.string(), target_subdomain:z.string().optional(), runs:z.array(runSchema) });
const productionReservationSchema=z.object({id:z.string(),domain:z.string(),status:z.literal("reserved"),plan_sha256:z.string().regex(/^[a-f0-9]{64}$/)}); const eventsSchema = z.object({ events:z.array(z.object({ stage:z.string(), code:z.string(), at:z.string() })) });
type Run = z.infer<typeof runSchema>;
type Index = z.infer<typeof provisioningIndexSchema>;
type Events = z.infer<typeof eventsSchema>["events"];
const fields = siteLocalizedFields;
const logos = Object.keys(logoUploads) as LogoField[];
const details = ["province","city","address","contact_phone","contact_email","website_url","profile"] as const;
const emptyDetails = () => Object.fromEntries(details.map(field=>[field,""])) as Record<typeof details[number],string>;
const stages = ["validate","database","storage","application","defaults","shared_content","routing","verify"];
const empty = (): SiteAppearanceSettings => ({
  name:{en:"",fa:""}, slogan:{en:"",fa:""}, login_intro:{en:"",fa:""}, patient_welcome:{en:"",fa:""}, footer:{en:"",fa:""}, notice:{en:"",fa:""},
  logo_url:"",logo_dark_url:"",icon_url:"",accent_color:"",secondary_color:"",
});
async function fetchData<T>(path:string, schema:z.ZodType<T>, signal:AbortSignal, body?:unknown):Promise<T> {
  const response = await checkupinoTransport.request({ method:body===undefined?"GET":"POST",path,body,signal });
  return schema.parse((response.data as {data:unknown}).data);
}
export function useProvisioningAvailable(allowed:boolean) {
  const [status,setStatus] = useState<"loading"|"available"|"unavailable"|"error">("loading");
  useEffect(()=>{
    const c=new AbortController();
    if (allowed) queueMicrotask(()=>{ if(!c.signal.aborted) setStatus("loading"); });
    if(allowed) void fetchData(BASE,provisioningIndexSchema,c.signal)
      .then(()=>{if(!c.signal.aborted)setStatus("available");})
      .catch(e=>{if(!c.signal.aborted)setStatus(e instanceof TransportError&&e.wire.status===404?"unavailable":"error");});
    return ()=>c.abort();
  },[allowed]);
  return allowed ? status : "unavailable";
}
export default function HospitalProvisioningPage() {
  const { t,i18n } = useTranslation();
  const { capabilities } = useShellAuth();
  const allowed=capabilities.managePlatformConfiguration;
  const [params,setParams]=useSearchParams();
  const selected=params.get("run");
  useEffect(()=>{
    if(params.has("provision")){
      const canonical=new URLSearchParams(params);
      canonical.delete("provision");
      setParams(canonical,{replace:true});
    }
  },[params,setParams]);
  const [index,setIndex]=useState<Index|null>(null);
  const [run,setRun]=useState<Run|null>(null);
  const [events,setEvents]=useState<Events|null>(null);
  const [showLogs,setShowLogs]=useState(false);
  const [loadError,setLoadError]=useState(false);
  const [error,setError]=useState("");
  const [fieldErrors,setFieldErrors]=useState<string[]>([]);
  const [busy,setBusy]=useState(false);
  const [review,setReview]=useState(false); const [operatorConfirmed,setOperatorConfirmed]=useState(false);
  const [label,setLabel]=useState("");
  const [appearance,setAppearance]=useState<SiteAppearanceSettings>(empty);
  const [hospitalDetails,setHospitalDetails]=useState(emptyDetails);
  const [operator,setOperator]=useState({first_name:"",last_name:"",email:""});
  const [files,setFiles]=useState<LogoFiles>({});
  const [failStage,setFailStage]=useState("");
  const [key,setKey]=useState(()=>crypto.randomUUID());
  const password=useRecentPasswordDialogPrompt();
  const pending=useRef<AbortController|null>(null);
  const mounted=useRef(true);
  const cancel=useRef(password.cancel);
  useEffect(()=>{cancel.current=password.cancel;},[password.cancel]);
  useEffect(()=>{mounted.current=true; return ()=>{mounted.current=false;pending.current?.abort();cancel.current();};},[]);
  const validSelected=selected && /^[0-9a-hjkmnp-tv-z]{26}$/i.test(selected);
  useEffect(()=>{
    const controller=new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    queueMicrotask(()=>{if(!controller.signal.aborted){setEvents(null);setLoadError(false);}});
    async function refresh() {
      try {
        const rows=await fetchData(BASE,provisioningIndexSchema,controller.signal);
        const item=validSelected?await fetchData(BASE+"/"+selected,runSchema,controller.signal):null;
        const log=validSelected&&showLogs?await fetchData(BASE+"/"+selected+"/logs",eventsSchema,controller.signal):null;
        if(!controller.signal.aborted){setIndex(rows);setRun(item);setEvents(log?.events??null);setLoadError(false);}
      } catch { if(!controller.signal.aborted)setLoadError(true); }
      finally {if(!controller.signal.aborted)timer=setTimeout(refresh,2000);}
    }
    if(allowed)void refresh();
    return ()=>{controller.abort();clearTimeout(timer);};
  },[allowed,selected,validSelected,showLogs]);
  const select=(id:string)=>{setReview(false);setShowLogs(false);setError("");setFieldErrors([]);setParams({run:id});};
  const action=async (path:string, body:unknown)=>{
    if(!allowed||pending.current)return;
    const c=new AbortController();pending.current=c;setBusy(true);setError("");setFieldErrors([]);
    try {
      const result=path===PRODUCTION_RESERVE?await recentPasswordCoordinator.run(()=>fetchData(path,productionReservationSchema,c.signal,body),password.prompt,{signal:c.signal}):await recentPasswordCoordinator.run(()=>fetchData(path,runSchema,c.signal,body),password.prompt,{signal:c.signal});
      if(!c.signal.aborted){select(result.id);setRun("stages" in result?result:null);if(path===BASE||path===PRODUCTION_RESERVE){setKey(crypto.randomUUID());setLabel("");setAppearance(empty());setHospitalDetails(emptyDetails());setOperator({first_name:"",last_name:"",email:""});setFiles({});setFailStage("");setOperatorConfirmed(false);}}
    } catch(e) {
      if(!c.signal.aborted&&!isRecentPasswordCancellation(e)){
        setError(e instanceof TransportError&&e.wire.status===409?"conflict":"rejected");
        if(e instanceof TransportError&&e.wire.errors)setFieldErrors(Object.keys(e.wire.errors));
      }
    } finally {pending.current=null;if(mounted.current)setBusy(false);}
  };
  const submit=(e:FormEvent<HTMLFormElement>)=>{
    e.preventDefault();
    if (!appearance.name.en.trim() && !appearance.name.fa.trim()) { setError("nameRequired"); return; }
    if (!review) { setOperatorConfirmed(false);setReview(true); return; } if(index?.mode==="production_plan"&&!operatorConfirmed){setError("productionConfirmRequired"); return;}
    const body=new FormData();
    body.append("subdomain",index?.mode==="production_plan"?index.target_subdomain??"":label);body.append("idempotency_key",key);
    if(failStage&&index?.mode==="simulation")body.append("fail_stage",failStage);
    if(index?.mode==="production_plan")body.append("operator_confirmed","1"); if(index?.mode==="plan"||index?.mode==="production_plan") for(const field of ["first_name","last_name","email"] as const)body.append("operator["+field+"]",operator[field]);
    for(const field of details)body.append("hospital_details["+field+"]",hospitalDetails[field]);
    for(const field of fields)for(const lang of siteAppearanceLocales)body.append("appearance["+field+"]["+lang+"]",appearance[field][lang] ?? "");
    for(const field of [...logos,"accent_color","secondary_color"] as const)body.append("appearance["+field+"]",appearance[field]);
    for(const field of logos){const file=files[field];if(file)body.append(logoUploads[field],file);}
    void action(index?.mode==="production_plan"?PRODUCTION_RESERVE:BASE,body);
  };
  const badge=(status:string)=>"badge "+({queued:"bg-secondary",running:"bg-info",complete:"bg-success",failed:"bg-danger",simulated_complete:"bg-success",local_ready:"bg-success",planned:"bg-info",execution_queued:"bg-secondary",execution_running:"bg-info",execution_failed:"bg-danger",infra_ready:"bg-warning text-dark",cleanup_running:"bg-warning text-dark",reserved:"bg-warning text-dark",protected_active:"bg-info",production_live:"bg-success",deferred:"bg-warning text-dark"}[status]??"bg-secondary");
  const time=(value:string|null)=>value?new Date(value).toLocaleString(i18n.resolvedLanguage):"–";
  return <div className="page-content"><Container fluid>
    <div className="d-flex justify-content-between align-items-center mb-3"><h1 className="h4 mb-0">{t("provisioning.title")}</h1><Link className="btn btn-light" to="/hospitals">{t("onboarding.backToList")}</Link></div>
    {!allowed?<p role="alert">{t("adminManage.unavailable")}</p>:<>
      <div className="alert alert-warning" aria-live="polite">{t(index?.mode==="production_plan"?"provisioning.productionNotice":index?.mode==="plan"?"provisioning.planNotice":index?.mode==="local"?"provisioning.localNotice":"provisioning.simulation")}</div>
      {loadError&&<p className="alert alert-danger" role="alert">{t("provisioning.loadError")}</p>}
      {error&&<p className="alert alert-danger" role="alert">{t("provisioning."+error)} {fieldErrors.join(", ")}</p>}
      {index&&<div className="row g-3">
        <div className="col-xl-4"><Card><CardHeader className="d-flex justify-content-between align-items-center"><h2 className="h6 mb-0">{t("provisioning.runs")}</h2><button className="btn btn-sm btn-primary" onClick={()=>{setShowLogs(false);setReview(false);setParams({});}}>{t("provisioning.new")}</button></CardHeader><CardBody>
          {!index.runs.length&&<p className="text-muted">{t("provisioning.empty")}</p>}
          <div className="list-group">{index.runs.map(item=><button type="button" key={item.id} className={"list-group-item list-group-item-action "+(selected===item.id?"active":"")} onClick={()=>select(item.id)}>
            <span className="d-block fw-semibold" dir="auto">{item.name[normalizeProductLocale(i18n.resolvedLanguage)]||item.name.en||item.name.fa}</span><small dir="ltr">{item.domain}</small><span className={"ms-2 "+badge(item.status)}>{t("provisioning.status."+item.status)}</span>
          </button>)}</div>
        </CardBody></Card></div>
        <div className="col-xl-8">
          {selected?run&&run.id===selected?<Card><CardHeader><div className="d-flex align-items-center justify-content-between gap-2"><h2 className="h5 mb-0" dir="ltr">{run.domain}</h2><span className={badge(run.status)}>{t("provisioning.status."+run.status)}</span></div><small>{t("provisioning.updated")} {time(run.updated_at)}</small></CardHeader><CardBody>
            <div className="table-responsive"><table className="table align-middle"><thead><tr>{["stage","state","attempts","started","finished"].map(k=><th key={k}>{t("provisioning."+k)}</th>)}</tr></thead><tbody>
              {stages.map(k=>{const s=run.stages[k];return s?<tr key={k}><th scope="row">{t("provisioning.stages."+k)}</th><td><span className={badge(s.status)}>{t(s.status==="complete"&&run.mode==="local"?"provisioning.status.local_complete":"provisioning.status."+s.status)}</span></td><td>{s.attempts}</td><td>{time(s.started_at)}</td><td>{time(s.finished_at)}</td></tr>:null;})}
            </tbody></table></div>
            {run.mode==="local"&&run.status==="local_ready"&&run.local_url&&/^http:\/\/[a-z0-9-]+\.checkupino\.localhost:38[45][0-9]{2}$/.test(run.local_url)&&<div className="alert alert-success"><a href={run.local_url+"/panel/login"} target="_blank" rel="noopener noreferrer">{t("provisioning.openLocal")}</a><div className="small">{t("provisioning.phase3Pending")}</div></div>}
            {run.mode==="production_plan"&&run.status==="production_live"&&run.domain===index.target_subdomain+"."+index.base_domain&&/^[a-z0-9.-]+$/.test(run.domain)&&<div className="alert alert-success"><a href={"https://"+run.domain+"/panel/login"} target="_blank" rel="noopener noreferrer">{t("provisioning.openProduction")}</a></div>}{(run.mode==="plan"||run.mode==="production_plan")&&run.plan_sha256&&<div className="alert alert-info"><p>{t(run.mode==="production_plan"?"provisioning.productionNotice":"provisioning.planNotice")}</p><code dir="ltr">{run.plan_sha256}</code></div>}
            {run.mode!=="production_plan"&&(run.status==="failed"||run.status==="execution_failed")&&<button type="button" disabled={busy} className="btn btn-warning me-2" onClick={()=>void action(BASE+"/"+run.id+"/retry",{})}>{t("provisioning.retry")}</button>}
            <button type="button" className="btn btn-light" onClick={()=>setShowLogs(v=>!v)}>{t(showLogs?"provisioning.hideLogs":"provisioning.logs")}</button>
            {showLogs&&<div className="mt-3"><h3 className="h6">{t("provisioning.logs")}</h3>{events?<ol className="list-group list-group-numbered">{events.map((event,i)=><li className="list-group-item" key={i}><small>{time(event.at)}</small> · {t("provisioning.stages."+event.stage)} · {t("provisioning.events."+event.code)}</li>)}</ol>:<p>{t("onboarding.loading")}</p>}</div>}
          </CardBody></Card>:<p>{t("onboarding.loading")}</p>:<Card><CardHeader><h2 className="h5 mb-0">{t("provisioning.new")}</h2></CardHeader><CardBody><form onSubmit={submit}><fieldset disabled={busy||review}><div className="row g-3">
            <div className="col-12"><label htmlFor="provision-label" className="form-label">{t("provisioning.subdomain")}</label><div className="input-group" dir="ltr"><input id="provision-label" className="form-control" value={index.mode==="production_plan"?index.target_subdomain??"":label} readOnly={index.mode==="production_plan"} onChange={e=>setLabel(e.target.value)} required maxLength={63} pattern="[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?" placeholder="hospital-name"/><span className="input-group-text">.{index.base_domain}</span></div></div>
            <div className="col-12"><h3 className="h6 mb-0">{t("provisioning.hospitalDetails")}</h3></div>
            {details.map(field=>{
              const id="provision-"+field;
              const common={id,className:"form-control",value:hospitalDetails[field],onChange:(e:ChangeEvent<HTMLInputElement|HTMLTextAreaElement>)=>setHospitalDetails(v=>({...v,[field]:e.target.value}))};
              return <div className={field==="profile"||field==="address"?"col-12":"col-md-6"} key={field}>
                <label htmlFor={id} className="form-label">{t("onboarding.field."+field)}</label>
                {field==="profile"||field==="address"?<textarea {...common} rows={3} maxLength={field==="profile"?5000:2000}/>:<input {...common} type={field==="contact_email"?"email":field==="website_url"?"url":"text"} maxLength={field==="website_url"?2048:field==="contact_phone"?30:field==="contact_email"?255:120}/>}
              </div>;
            })}
            <div className="col-12"><h3 className="h6 mb-3">{t("siteAppearance.title")}</h3><SiteAppearanceFields settings={appearance} logos={files} onChange={value=>{setAppearance(value);setError("");}} onLogos={value=>{setFiles(value);setError("");}} onInvalidLogo={()=>setError("invalidLogo")} idPrefix="provision" /></div>
            {(index.mode==="plan"||index.mode==="production_plan")&&<><div className="col-12"><h3 className="h6 mb-0">{t("provisioning.operator")}</h3></div>{(["first_name","last_name","email"] as const).map(field=><div className="col-md-4" key={field}><label className="form-label" htmlFor={"operator-"+field}>{t("onboarding.field."+field)}</label><input id={"operator-"+field} className="form-control" required maxLength={field==="email"?255:120} type={field==="email"?"email":"text"} value={operator[field]} onChange={e=>setOperator(v=>({...v,[field]:e.target.value}))}/></div>)}</>}
            {index.mode==="simulation"&&<div className="col-12"><label className="form-label" htmlFor="simulate-fail">{t("provisioning.failStage")}</label><select className="form-select" id="simulate-fail" value={failStage} onChange={e=>setFailStage(e.target.value)}><option value="">{t("provisioning.noFailure")}</option>{stages.map(k=><option key={k} value={k}>{t("provisioning.stages."+k)}</option>)}</select></div>}
          </div></fieldset>{review&&<div className="alert alert-info mt-3" aria-live="polite"><strong>{t("provisioning.reviewTitle")}</strong><p className="mb-0" dir="ltr">{index.mode==="production_plan"?index.target_subdomain:label}.{index.base_domain}</p><p className="mb-0" dir="auto">{appearance.name.fa||appearance.name.en}</p><p className="mb-0">{t("provisioning.reviewHint")}</p><p className="mb-0">{t(index.mode==="production_plan"?"provisioning.productionNotice":index.mode==="plan"?"provisioning.planNotice":index.mode==="local"?"provisioning.localNotice":"provisioning.simulation")}</p>{index.mode==="production_plan"&&<div className="form-check mt-2"><input id="production-operator-confirm" type="checkbox" className="form-check-input" checked={operatorConfirmed} onChange={e=>{setOperatorConfirmed(e.target.checked);setError("");}} required/><label htmlFor="production-operator-confirm" className="form-check-label">{t("provisioning.productionConfirm")} <span dir="ltr">{operator.email}</span></label></div>}</div>}<div className="d-flex gap-2 mt-3">{review&&<button type="button" className="btn btn-light" disabled={busy} onClick={()=>{setReview(false);setOperatorConfirmed(false);}}>{t("provisioning.editReview")}</button>}<button type="submit" className="btn btn-primary" disabled={busy||(review&&index.mode==="production_plan"&&!operatorConfirmed)}>{busy?t("users.saving"):t(review?(index.mode==="production_plan"?"provisioning.reserveProduction":index.mode==="plan"?"provisioning.reservePlan":index.mode==="local"?"provisioning.startLocal":"provisioning.start"):"provisioning.review")}</button></div></form></CardBody></Card>}
        </div></div>}
      {!index&&!loadError&&<output>{t("onboarding.loading")}</output>}
      <RecentPasswordDialog locale={normalizeProductLocale(i18n.resolvedLanguage)} onCancel={password.cancel} onSubmit={password.submit} request={password.request}/>
    </>}
  </Container></div>;
}
