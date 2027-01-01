import { fireEvent, render, screen, waitFor, cleanup } from "@testing-library/react";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../locales/en.json";
import fa from "../locales/fa.json";
import HospitalProvisioningPage from "../pages/Administration/HospitalProvisioning";
import { HospitalCreate } from "../pages/Administration/Hospitals";

const { request, auth }=vi.hoisted(()=>({request:vi.fn<(r:{method:string;path:string;body?:unknown})=>Promise<unknown>>(),auth:{capabilities:{managePlatformConfiguration:true}}}));
vi.mock("../modules/checkupino/api/transport",async(original)=>({...await original<typeof import("../modules/checkupino/api/transport")>(),checkupinoTransport:{request}}));
vi.mock("../Layouts/ShellAuthContext",()=>({useShellAuth:()=>auth}));
const id="01m4hfgan168p6q5ftp528285f";
const api="/api/admin/hospital-provisioning";
const shape=(status:"queued"|"failed"|"complete")=>({status,attempts:1,started_at:null,finished_at:null,code:null});
const run={id,domain:"synthetic.checkupino.ir",name:{en:"Synthetic",fa:"آزمایشی"},mode:"simulation",status:"failed",stages:{validate:shape("complete"),database:shape("failed")},created_at:"2026-12-25T01:00:00Z",updated_at:"2026-12-25T01:00:00Z"};
const response=(data:unknown,status=200)=>({status,headers:{},data:{data}});
function LocationProbe(){const l=useLocation();return <span data-testid="route">{l.pathname+l.search}</span>;}
async function mount(path="/hospitals/new",lang="en",canonical=false){
  const i18n=Object.assign(createInstance(), {reportNamespaces:{addUsedNamespaces:()=>{},getUsedNamespaces:()=>[]}});
  await i18n.use(initReactI18next).init({lng:lang,fallbackLng:"en",keySeparator:false,interpolation:{escapeValue:false},resources:{en:{translation:en},fa:{translation:fa}}});
  return render(<I18nextProvider i18n={i18n}><MemoryRouter initialEntries={[path]}>{canonical?<HospitalCreate/>:<HospitalProvisioningPage/>}<LocationProbe/></MemoryRouter></I18nextProvider>);
}
beforeEach(()=>{request.mockReset();auth.capabilities.managePlatformConfiguration=true;});
afterEach(cleanup);

describe("hosted hospital local provisioning",()=>{
  it("does not fetch or expose setup for a non-root admin",async()=>{
    auth.capabilities.managePlatformConfiguration=false;
    await mount();
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(request).not.toHaveBeenCalled();
  });
  it("submits a real multipart creation request with appearance and idempotency key",async()=>{
    request.mockImplementation(async (r)=>{
      if(r.method==="POST")return response({...run,status:"queued"},202);
      if(r.path===api)return response({mode:"simulation",base_domain:"checkupino.ir",runs:[]});
      return response({...run,status:"queued"});
    });
    await mount("/hospitals/new","en",true);
    expect(await screen.findByLabelText("Subdomain")).toBeInTheDocument();
    expect(screen.queryByLabelText(en["onboarding.field.timezone"])).toBeNull();
    expect(screen.queryByLabelText(en["onboarding.field.country_code"])).toBeNull();
    fireEvent.change(screen.getByLabelText(en["onboarding.field.city"]),{target:{value:"Tehran"}});
    fireEvent.change(await screen.findByLabelText("Subdomain"),{target:{value:"synthetic"}});
    fireEvent.change(screen.getByLabelText(en["siteAppearance.name"]+" (En)"),{target:{value:"Synthetic"}});
    fireEvent.change(screen.getByLabelText(en["siteAppearance.name"]+" (Ar)"),{target:{value:"Arabic name"}});
    fireEvent.click(screen.getByRole("button",{name:en["provisioning.review"]}));
    expect(request.mock.calls.some(([r])=>r.method==="POST")).toBe(false);
    expect(screen.getByText(en["provisioning.reviewTitle"])).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button",{name:"Start local simulation"}));
    await waitFor(()=>expect(request.mock.calls.some(([r])=>r.method==="POST")).toBe(true));
    const form=request.mock.calls.find(([r])=>r.method==="POST")?.[0].body as FormData;
    expect(form.get("subdomain")).toBe("synthetic");
    expect(form.get("appearance[name][en]")).toBe("Synthetic");
    expect(form.get("appearance[name][ar]")).toBe("Arabic name");
    expect(form.get("hospital_details[city]")).toBe("Tehran");
    expect(form.has("hospital_details[timezone]")).toBe(false);
    expect(form.get("idempotency_key")).toMatch(/^[a-f0-9-]{36}$/);
    expect(await screen.findByRole("heading",{name:run.domain})).toBeInTheDocument();
    expect(screen.getByTestId("route")).toHaveTextContent("/hospitals/new?run="+id);
    expect(screen.getByTestId("route")).not.toHaveTextContent("provision=1");
  });
  it("shows actual local installation state and keeps shared content deferred",async()=>{
    const ready={...run,mode:"local",status:"local_ready",local_url:"http://synthetic.checkupino.localhost:38400",stages:{validate:shape("complete"), shared_content:{...shape("queued"),status:"deferred"}}};
    request.mockImplementation(async(r)=>r.path===api?response({mode:"local",base_domain:"checkupino.ir",runs:[ready]}):response(ready));
    await mount("/hospitals/new","en",true);
    expect(await screen.findByRole("button",{name:en["provisioning.review"]})).toBeInTheDocument();
    expect(screen.queryByLabelText("Test failure (simulation only)")).toBeNull();
    fireEvent.click(screen.getByRole("button",{name:/synthetic.checkupino.ir/}));
    expect(await screen.findByText("Deferred to Phase 3")).toBeInTheDocument();
    expect(screen.getByRole("link",{name:"Open local hospital website"})).toHaveAttribute("href",ready.local_url+"/panel/login");
  });
  it("reserves a disabled plan only after reviewing the operator and host",async()=>{
    const plan={...run,mode:"plan",status:"planned",plan_sha256:"a".repeat(64)};
    request.mockImplementation(async r=>r.method==="POST"?response(plan,202):r.path===api?response({mode:"plan",base_domain:"checkupino.ir",runs:[]}):response(plan));
    await mount("/hospitals/new","en",true);
    fireEvent.change(await screen.findByLabelText("Subdomain"),{target:{value:"synthetic"}});
    fireEvent.change(screen.getByLabelText(en["siteAppearance.name"]+" (En)"),{target:{value:"Synthetic"}});
    fireEvent.change(screen.getByLabelText(en["onboarding.field.first_name"]),{target:{value:"Test"}});
    fireEvent.change(screen.getByLabelText(en["onboarding.field.last_name"]),{target:{value:"Operator"}});
    fireEvent.change(screen.getByLabelText(en["onboarding.field.email"]),{target:{value:"admin@example.test"}});
    fireEvent.click(screen.getByRole("button",{name:en["provisioning.review"]}));
    expect(request.mock.calls.some(([r])=>r.method==="POST")).toBe(false);
    fireEvent.click(screen.getByRole("button",{name:en["provisioning.reservePlan"]}));
    await waitFor(()=>expect(request.mock.calls.some(([r])=>r.method==="POST")).toBe(true));
    const payload=request.mock.calls.find(([r])=>r.method==="POST")?.[0].body as FormData;
    expect(payload.get("operator[email]")).toBe("admin@example.test");
    expect(payload.has("operator[password]")).toBe(false);
    expect(await screen.findByText("a".repeat(64))).toBeInTheDocument();
    expect(screen.queryByRole("link",{name:"Open local hospital website"})).toBeNull();
  });
  it("reserves only the admitted production host through the real production route after operator confirmation",async()=>{
    const prod={...run,mode:"production_plan",status:"reserved",plan_sha256:"b".repeat(64),stages:{validate:shape("complete")}};
    request.mockImplementation(async r=>r.method==="POST"?response({id,domain:prod.domain,status:"reserved",plan_sha256:prod.plan_sha256},201):r.path===api?response({mode:"production_plan",base_domain:"checkupino.ir",target_subdomain:"synthetic",runs:[]}):response(prod));
    await mount("/hospitals/new","en",true);
    const label=await screen.findByLabelText("Subdomain");expect(label).toHaveValue("synthetic");expect(label).toHaveAttribute("readonly");
    fireEvent.change(screen.getByLabelText(en["siteAppearance.name"]+" (En)"),{target:{value:"Synthetic"}});
    fireEvent.change(screen.getByLabelText(en["onboarding.field.first_name"]),{target:{value:"Test"}});
    fireEvent.change(screen.getByLabelText(en["onboarding.field.last_name"]),{target:{value:"Operator"}});
    fireEvent.change(screen.getByLabelText(en["onboarding.field.email"]),{target:{value:"admin@example.test"}});
    fireEvent.click(screen.getByRole("button",{name:en["provisioning.review"]}));
    const reserve=screen.getByRole("button",{name:en["provisioning.reserveProduction"]});expect(reserve).toBeDisabled();
    expect(request.mock.calls.some(([r])=>r.method==="POST")).toBe(false);
    fireEvent.click(screen.getByRole("checkbox",{name:/I confirm this is the intended hospital administrator/}));expect(reserve).toBeEnabled();
    fireEvent.click(reserve);
    await waitFor(()=>expect(request.mock.calls.some(([r])=>r.method==="POST")).toBe(true));
    const sent=request.mock.calls.find(([r])=>r.method==="POST")?.[0];expect(sent?.path).toBe(api+"/production-plans");
    const body=sent?.body as FormData;expect(body.get("subdomain")).toBe("synthetic");expect(body.get("operator_confirmed")).toBe("1");
    expect(body.get("operator[email]")).toBe("admin@example.test");expect(body.has("operator[password]")).toBe(false);
    expect(await screen.findByText(prod.plan_sha256)).toBeInTheDocument();
    expect(screen.queryByRole("link",{name:"Open local hospital website"})).toBeNull();
    expect(screen.queryByRole("button",{name:"Retry failed stage"})).toBeNull();
  });
  it("shows failed stage, fetches diagnostics on demand, retries using run id",async()=>{
    request.mockImplementation(async(r)=>{
      if(r.path===api)return response({mode:"simulation",base_domain:"checkupino.ir",runs:[run]});
      if(r.path.endsWith("/logs"))return response({events:[{stage:"database",code:"simulated_failure",at:"2026-12-25T01:00:00Z"}]});
      if(r.method==="POST")return response({...run,status:"queued"},202);
      return response(run);
    });
    await mount("/hospitals/new?provision=1&run="+id,"en",true);
    await waitFor(()=>expect(screen.getByTestId("route")).toHaveTextContent("/hospitals/new?run="+id));
    expect(await screen.findByRole("button",{name:"Retry failed stage"})).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button",{name:"View stage logs"}));
    expect(await screen.findByText(/Injected test failure/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button",{name:"Retry failed stage"}));
    await waitFor(()=>expect(request.mock.calls.some(([r])=>r.method==="POST"&&r.path===api+"/"+id+"/retry")).toBe(true));
  });
});
