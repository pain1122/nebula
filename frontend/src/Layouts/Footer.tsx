import { useTranslation } from "react-i18next";
import { useSiteBrand } from "../modules/checkupino/settings/SiteAppearance";
import { Col, Container, Row } from "reactstrap";

const Footer = () => {
  const { t } = useTranslation();
  const { text, slogan, copy } = useSiteBrand();

  return (
    <footer className="footer">
      <Container fluid>
        <Row>
          <Col sm={6}>{text(t("product.footer.copyright", { year: new Date().getFullYear() }))}</Col>
          <Col sm={6}>
            <div className="text-sm-end d-none d-sm-block">{copy("footer") || slogan || text(t("product.footer.credit"))}</div>
          </Col>
        </Row>
      </Container>
    </footer>
  );
};

export default Footer;
