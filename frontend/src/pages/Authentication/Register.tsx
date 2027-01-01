import { useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Link, Navigate } from "react-router-dom";
import {
  Alert,
  Button,
  Card,
  CardBody,
  Col,
  Container,
  Form,
  FormFeedback,
  Input,
  Label,
  Row,
} from "reactstrap";

import { useProfile } from "../../Components/Hooks/UserHooks";
import logoLight from "../../assets/images/logo-light.png";
import { SiteLogo, SiteSlogan, useSiteBrand } from "../../modules/checkupino/settings/SiteAppearance";
import { adminAuthAuthority } from "../../modules/checkupino/auth/authority";
import { registerWithSession } from "../../modules/checkupino/auth/gateway";
import { mapServerValidation } from "../../modules/checkupino/forms";
import ParticlesAuth from "../AuthenticationInner/ParticlesAuth";

const fields = [
  {
    name: "name",
    label: "product.auth.patientAccess.fullName",
    type: "text",
    autoComplete: "name",
  },
  { name: "email", label: "product.auth.email", type: "email", autoComplete: "email" },
  {
    name: "password",
    label: "product.auth.password",
    type: "password",
    autoComplete: "new-password",
  },
  {
    name: "password_confirmation",
    label: "product.register.confirmPassword",
    type: "password",
    autoComplete: "new-password",
  },
] as const;

const fieldNames = fields.map(({ name }) => name);
type FieldName = (typeof fieldNames)[number];

export default function Register() {
  const { t } = useTranslation();
  const { brand, text } = useSiteBrand();
  const { loading, userProfile } = useProfile();
  const [submitting, setSubmitting] = useState(false);
  const [created, setCreated] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<FieldName, readonly string[]>>>({});
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const previousTitle = document.title;
    document.title = text(t("product.register.pageTitle"));
    return () => {
      document.title = previousTitle;
    };
  }, [t, brand]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading || submitting || created) return;
    const values = new FormData(event.currentTarget);
    const credentials = {
      name: String(values.get("name") ?? "").trim(),
      email: String(values.get("email") ?? "")
        .trim()
        .toLowerCase(),
      password: String(values.get("password") ?? ""),
      password_confirmation: String(values.get("password_confirmation") ?? ""),
    };

    setFailed(false);
    setFieldErrors({});
    if (credentials.password !== credentials.password_confirmation) {
      setFieldErrors({ password_confirmation: [t("product.register.passwordMismatch")] });
      return;
    }

    setSubmitting(true);
    try {
      await registerWithSession(credentials);
      setCreated(true);
      adminAuthAuthority.consumeRedirectIntent();
      await adminAuthAuthority.bootstrap(true);
    } catch (error) {
      const validation = mapServerValidation(error, fieldNames);
      setFieldErrors(validation?.fieldErrors ?? {});
      setFailed(!validation || !Object.keys(validation.fieldErrors).length);
    } finally {
      setSubmitting(false);
    }
  }

  if (userProfile) return <Navigate to="/" replace />;

  return (
    <ParticlesAuth>
      <div className="auth-page-content">
        <Container>
          <div className="text-center mt-sm-5 mb-4 text-white-50">
            <Link to="/" className="d-inline-block auth-logo">
              <SiteLogo fallback={logoLight} height={54} dark />
            </Link>
            <p className="mt-3 fs-15 fw-medium"><SiteSlogan /></p>
          </div>
          <Row className="justify-content-center">
            <Col md={8} lg={6} xl={5}>
              <Card className="mt-4">
                <CardBody className="p-4">
                  <div className="text-center mt-2">
                    <h1 className="h5 text-primary">{t("product.register.title")}</h1>
                    <p className="text-muted">{text(t("product.register.intro"))}</p>
                  </div>
                  <div className="p-2 mt-4">
                    {failed && <Alert color="danger">{t("product.register.failed")}</Alert>}
                    {created ? (
                      <Alert color="success">{t("product.register.success")}</Alert>
                    ) : (
                      <Form method="post" onSubmit={submit}>
                        {fields.map(({ name, label, type, autoComplete }) => {
                          const id = "register-" + name;
                          const messages = fieldErrors[name];
                          return (
                            <div className="mb-3" key={name}>
                              <Label htmlFor={id} className="form-label">
                                {t(label)}
                              </Label>
                              <Input
                                id={id}
                                name={name}
                                type={type}
                                autoComplete={autoComplete}
                                required
                                invalid={!!messages?.length}
                                aria-describedby={messages?.length ? id + "-error" : undefined}
                              />
                              {messages?.length ? (
                                <FormFeedback id={id + "-error"}>{messages.join(" ")}</FormFeedback>
                              ) : null}
                            </div>
                          );
                        })}
                        <Button
                          color="success"
                          className="w-100 mt-2"
                          type="submit"
                          disabled={loading || submitting}
                        >
                          {t(submitting ? "product.auth.submitting" : "product.register.submit")}
                        </Button>
                      </Form>
                    )}
                  </div>
                </CardBody>
              </Card>
              <p className="mb-0 mt-4 text-center">
                {t("product.register.haveAccount")}{" "}
                <Link to="/login" className="fw-semibold text-primary text-decoration-underline">
                  {t("product.register.signIn")}
                </Link>
              </p>
            </Col>
          </Row>
        </Container>
      </div>
    </ParticlesAuth>
  );
}
