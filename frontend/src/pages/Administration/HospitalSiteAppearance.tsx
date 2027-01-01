import { useState } from "react";
import { checkupinoTransport } from "../../modules/checkupino/api/transport";
import { z } from "../../modules/checkupino/forms";
import { useTranslation } from "react-i18next";
import { Container } from "reactstrap";
import { useSiteAppearance } from "../../modules/checkupino/settings/SiteAppearance";
import SiteAppearanceEditor from "./SiteAppearanceEditor";
import { useProfile } from "../../Components/Hooks/UserHooks";

export default function HospitalSiteAppearance() {
  const { t } = useTranslation();
  const { appearance, hospitalSite, sharedCatalogMode, setSharedCatalogMode } = useSiteAppearance();
  const [saving,setSaving]=useState(false);
  const [failed,setFailed]=useState(false);
  const updateMode=async (mode:"separate"|"combined")=>{
    setSaving(true);setFailed(false);try {
      const response=await checkupinoTransport.request<unknown>({method:"PUT",path:"/api/admin/shared-catalog-mode",body:{mode}});
      setSharedCatalogMode(z.object({data:z.object({mode:z.enum(["separate","combined"])})}).parse(response.data).data.mode);
    } catch {setFailed(true);} finally {setSaving(false);}
  };
  const { userProfile } = useProfile();
  const canEdit = userProfile?.roles.includes(hospitalSite ? "admin" : "root-admin");

  return <div className="page-content">
    <Container fluid>
      {appearance && (canEdit ? <SiteAppearanceEditor /> : (
        <p role="alert" className="alert alert-danger">{t("siteAppearance.hospitalOnly")}</p>
      ))}
      {canEdit && sharedCatalogMode && <div className="card"><div className="card-body">
        <label htmlFor="shared-catalog-mode" className="form-label">{t("patientArticles.catalogMode")}</label>
        <select id="shared-catalog-mode" className="form-select" value={sharedCatalogMode} disabled={saving} onChange={event=>void updateMode(event.target.value as "separate"|"combined")}>
          <option value="separate">{t("patientArticles.separateCatalogs")}</option>
          <option value="combined">{t("patientArticles.combinedCatalog")}</option>
        </select>
        {failed && <p role="alert">{t("siteAppearance.failed")}</p>}
      </div></div>}
    </Container>
  </div>;
}
