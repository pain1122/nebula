import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { isSiteColor, isUploadedSiteLogo, siteLogoSrc, logoUploads, siteLocalizedFields, siteAppearanceLocales, type LogoField, type LogoFiles, type SiteAppearanceSettings } from "./SiteAppearance";

/** One controlled appearance editor for both initial creation and later changes. */
export default function SiteAppearanceFields({settings, logos, onChange, onLogos, onInvalidLogo, idPrefix = "site"}: {
  settings: SiteAppearanceSettings; logos: LogoFiles; onChange: (value: SiteAppearanceSettings) => void; onLogos: (value: LogoFiles) => void; onInvalidLogo: () => void; idPrefix?: string;
}) {
  const { t } = useTranslation();
  const setColor = (field: "accent_color" | "secondary_color", value: string) => onChange({ ...settings, [field]: value.toUpperCase() });
  return (
          <div className="row g-3">
            {siteLocalizedFields.map((field) =>
              siteAppearanceLocales.map((locale) => {
                const id = `${idPrefix}-${field}-${locale}`;
                const props = {
                  id, className: "form-control", dir: locale === "en" ? "ltr" : "rtl",
                  value: settings[field][locale] ?? "",
                  maxLength: field === "name" ? 120 : field === "notice" ? 1200 : 240,
                  onChange: (event: { target: { value: string } }) => {
                    const value = event.target.value;
                    onChange({ ...settings, [field]: { ...settings[field], [locale]: value } });
                  },
                };
                return <div key={id} className="col-md-6">
                  <label htmlFor={id} className="form-label">{t(`siteAppearance.${field}`)} ({locale === "fa" ? "Fa" : locale === "ar" ? "Ar" : "En"})</label>
                  {field === "notice" ? <textarea {...props} rows={3} /> : <input {...props} />}
                </div>;
              }),
            )}
            {(Object.keys(logoUploads) as LogoField[]).map((field) => {
              const url = settings[field];
              const preview = isUploadedSiteLogo(url) || /^https:\/\//i.test(url) ? siteLogoSrc(url) : "";
              const file = logos[field];
              const id = `${idPrefix}-${field}`;
              const changeFile = (value?: File) => onLogos({ ...logos, [field]: value });
              return <div key={field} className="col-md-4">
                <label className="form-label" htmlFor={id}>{t(`siteAppearance.${field}`)}</label>
                <input type="file" id={id} className="form-control" accept="image/png,image/jpeg"
                  aria-describedby={`${id}-help`}
                  onChange={(event) => {
                    const chosen = event.target.files?.[0];
                    event.target.value = "";
                    if (chosen && (!["image/png", "image/jpeg"].includes(chosen.type) || chosen.size > 2 * 1024 * 1024)) {
                      changeFile(undefined); onInvalidLogo(); return;
                    }
                    changeFile(chosen);
                  }} />
                <div id={`${id}-help`} className="form-text">{t("siteAppearance.logoHelp")}</div>
                {(preview || file) && <div className="d-flex align-items-center gap-2 mt-2">
                  <LogoPreview file={file} src={preview} label={t("siteAppearance.logoPreview")} dark={field === "logo_dark_url"} />
                  <button type="button" className="btn btn-sm btn-soft-danger" onClick={() => {
                    if (file) changeFile(undefined);
                    else onChange({ ...settings, [field]: "" });
                  }}>{t("siteAppearance.removeLogo")}</button>
                </div>}
                <input type="url" aria-label={`${t(`siteAppearance.${field}`)} (URL)`} className="form-control mt-2"
                  dir="ltr" maxLength={2048} pattern="https://.+" placeholder="https://"
                  value={isUploadedSiteLogo(url) ? "" : url}
                  onChange={(event) => {
                    changeFile(undefined);
                    onChange({ ...settings, [field]: event.target.value });
                  }} />
              </div>;
            })}
            {([
              ["accent_color", "#695EEF"],
              ["secondary_color", "#5596F7"],
            ] as const).map(([field, defaultColor]) => {
              const label = t(`siteAppearance.${field}`);
              const value = settings[field];
              return <div key={field} className="col-md-6">
                <label className="form-label" htmlFor={`${idPrefix}-${field}`}>{label}</label>
                <div className="d-flex align-items-center gap-2">
                  <input
                    id={`${idPrefix}-${field}`} type="color" className="form-control form-control-color"
                    value={isSiteColor(value) ? value : defaultColor}
                    onChange={(event) => setColor(field, event.target.value)}
                  />
                  <input
                    className="form-control" dir="ltr" aria-label={`${label} (HEX)`}
                    placeholder={defaultColor} pattern="#[0-9a-fA-F]{6}" maxLength={7}
                    value={value}
                    onChange={(event) => setColor(field, event.target.value)}
                  />
                  <button
                    type="button" className="btn btn-light text-nowrap" disabled={!value}
                    aria-label={`${t("siteAppearance.resetColor")} · ${label}`}
                    onClick={() => setColor(field, "")}
                  >{t("siteAppearance.resetColor")}</button>
                </div>
              </div>;
            })}
          </div>
  );
}

function LogoPreview({file, src, label, dark}: {file?: File; src: string; label: string; dark: boolean}) {
  const image = useRef<HTMLImageElement>(null);
  useEffect(() => {
    if (!file || !image.current) return;
    const objectUrl = URL.createObjectURL(file);
    image.current.src = objectUrl;
    return () => URL.revokeObjectURL(objectUrl);
  }, [file]);
  return <img ref={image} src={file ? undefined : src} alt={label} className="img-thumbnail" style={{maxWidth:144,maxHeight:64,backgroundColor:dark?"#142A38":"#f5f8f8"}} referrerPolicy="no-referrer" />;
}
