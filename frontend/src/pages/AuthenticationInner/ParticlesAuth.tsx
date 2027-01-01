import LanguageDropdown from "../../Components/Common/LanguageDropdown";
import React from "react";
import { useTranslation } from "react-i18next";
import { useSiteBrand } from "../../modules/checkupino/settings/SiteAppearance";
import withRouter from "../../Components/Common/withRouter";

const ParticlesAuth = ({ children }: any) => {
  const { t } = useTranslation();
  const { text, slogan, copy } = useSiteBrand();

  return (
    <React.Fragment>
      <div className="auth-page-wrapper pt-5">
        <div className="auth-one-bg-position auth-one-bg" id="auth-particles">
          <div className="bg-overlay"></div>

          <div className="shape">
            <svg
              xmlns="http://www.w3.org/2000/svg"
              version="1.1"
              xmlnsXlink="http://www.w3.org/1999/xlink"
              viewBox="0 0 1440 120"
            >
              <path d="M 0,36 C 144,53.6 432,123.2 720,124 C 1008,124.8 1296,56.8 1440,40L1440 140L0 140z"></path>
            </svg>
          </div>
        </div>

        <div className="position-absolute top-0 end-0 m-2 z-3">
          <LanguageDropdown guest />
        </div>
        {children}

        <footer className="footer">
          <div className="container">
            <div className="row">
              <div className="col-lg-12">
                <div className="text-center">
                  <p className="mb-0 text-muted">
                    {text(t("product.auth.footerBeforeHeart", { year: new Date().getFullYear() }))}{" "}
                    <i className="mdi mdi-heart text-danger"></i>{" "}
                    {copy("footer") || slogan || text(t("product.auth.footerAfterHeart"))}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </footer>
      </div>
    </React.Fragment>
  );
};

export default withRouter(ParticlesAuth);
