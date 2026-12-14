import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Alert, Button, Card, CardBody, Col, Container, Form, Input, Label, Row } from "reactstrap";
import logoLight from "../../assets/images/logo-light.png";
import { TransportError } from "../../modules/checkupino/api/wire";
import { adminAuthAuthority } from "../../modules/checkupino/auth/authority";
import { useAdminAuth } from "../../modules/checkupino/auth/useAdminAuth";
import ParticlesAuth from "../AuthenticationInner/ParticlesAuth";

export default function PatientAccess() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const token = useLocation().hash.slice(1);
  const auth = useAdminAuth();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const validLink = /^[a-f0-9]{64}$/.test(token);
  const busy = submitting || auth.status === "loading";
  const signedIn = auth.status === "authenticated";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!validLink || busy || signedIn) return;
    const fields = new FormData(event.currentTarget);
    setError("");
    setSubmitting(true);
    try {
      await adminAuthAuthority.loginWithPatientAccess({
        token,
        full_name: String(fields.get("full_name") ?? "").trim(),
        phone: String(fields.get("phone") ?? "").trim(),
      });
      adminAuthAuthority.consumeRedirectIntent();
      navigate("/", { replace: true });
    } catch (failure) {
      setError(
        failure instanceof TransportError && failure.wire.status === 409
          ? "product.auth.patientAccess.signedIn"
          : "product.auth.patientAccess.invalid",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <ParticlesAuth>
      <div className="auth-page-content">
        <Container>
          <div className="text-center mt-sm-5 mb-4">
            <img src={logoLight} alt={t("product.brand")} height="20" />
          </div>
          <Row className="justify-content-center">
            <Col md={8} lg={6} xl={5}>
              <Card className="mt-4">
                <CardBody className="p-4">
                  <h1 className="h5 text-primary mb-4">{t("product.auth.patientAccess.title")}</h1>
                  {!validLink || signedIn || error ? (
                    <Alert color={signedIn ? "info" : "danger"}>
                      {t(
                        signedIn
                          ? "product.auth.patientAccess.signedIn"
                          : error || "product.auth.patientAccess.invalid",
                      )}
                    </Alert>
                  ) : null}
                  {validLink && !signedIn ? (
                    <Form method="post" onSubmit={submit}>
                      <div className="mb-3">
                        <Label htmlFor="patient-access-name">
                          {t("product.auth.patientAccess.fullName")}
                        </Label>
                        <Input
                          id="patient-access-name"
                          name="full_name"
                          autoComplete="name"
                          maxLength={200}
                          required
                        />
                      </div>
                      <div className="mb-4">
                        <Label htmlFor="patient-access-phone">
                          {t("product.auth.patientAccess.phone")}
                        </Label>
                        <Input
                          id="patient-access-phone"
                          name="phone"
                          type="tel"
                          autoComplete="tel"
                          dir="ltr"
                          maxLength={40}
                          required
                        />
                      </div>
                      <Button color="success" type="submit" className="w-100" disabled={busy}>
                        {t(submitting ? "product.auth.submitting" : "product.auth.submit")}
                      </Button>
                    </Form>
                  ) : null}
                  <Link to={signedIn ? "/" : "/login"} className="d-inline-block mt-3">
                    {t(signedIn ? "product.auth.patientAccess.dashboard" : "product.auth.title")}
                  </Link>
                </CardBody>
              </Card>
            </Col>
          </Row>
        </Container>
      </div>
    </ParticlesAuth>
  );
}
