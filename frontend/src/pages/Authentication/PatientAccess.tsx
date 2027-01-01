import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Alert, Button, Card, CardBody, Col, Container, Form, Input, Label, Row } from "reactstrap";
import logoLight from "../../assets/images/logo-light.png";
import { SiteLogo, useSiteBrand } from "../../modules/checkupino/settings/SiteAppearance";
import { TransportError } from "../../modules/checkupino/api/wire";
import { adminAuthAuthority } from "../../modules/checkupino/auth/authority";
import { requestPatientOtp } from "../../modules/checkupino/auth/gateway";
import { useAdminAuth } from "../../modules/checkupino/auth/useAdminAuth";
import ParticlesAuth from "../AuthenticationInner/ParticlesAuth";

const normalizeOtp = (value: string) =>
  value.replace(/[\u06F0-\u06F9\u0660-\u0669]/g, (digit) =>
    String(digit.charCodeAt(0) - (digit.charCodeAt(0) >= 0x06f0 ? 0x06f0 : 0x0660)),
  );

export default function PatientAccess() {
  const token = useLocation().hash.slice(1);
  return <PatientAccessForm key={token} token={token} />;
}

function PatientAccessForm({ token }: { readonly token: string }) {
  const { t } = useTranslation();
  const { text, copy } = useSiteBrand();
  const navigate = useNavigate();
  const auth = useAdminAuth();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [otpDigits, setOtpDigits] = useState("");
  const [otpFocused, setOtpFocused] = useState(false);
  const shortLink = /^[0-9A-HJKMNP-TV-Z]{8}$/.test(token);
  const validLink = shortLink || /^[a-f0-9]{64}$/.test(token);
  const busy = submitting || auth.status === "loading";
  const signedIn = auth.status === "authenticated";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!validLink || busy || signedIn) return;
    const fields = new FormData(event.currentTarget);
    setError("");
    setSubmitting(true);
    try {
      if (shortLink && challengeId) {
        const otp = normalizeOtp(String(fields.get("otp") ?? "")).trim();
        if (!/^[0-9]{6}$/.test(otp)) {
          setError("product.auth.patientAccess.otpInvalid");
          return;
        }
        await adminAuthAuthority.loginWithPatientOtp({ challenge_id: challengeId, otp });
      } else {
        const identity = {
          full_name: String(fields.get("full_name") ?? "").trim(),
          phone: String(fields.get("phone") ?? "").trim(),
        };
        if (shortLink) {
          const id = await requestPatientOtp({ code: token, ...identity });
          setChallengeId(id);
          return;
        }
        await adminAuthAuthority.loginWithPatientAccess({ token, ...identity });
      }
      adminAuthAuthority.consumeRedirectIntent();
      navigate("/", { replace: true });
    } catch (failure) {
      setError(
        failure instanceof TransportError && failure.wire.status === 409
          ? "product.auth.patientAccess.signedIn"
          : challengeId
            ? "product.auth.patientAccess.otpInvalid"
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
            <SiteLogo fallback={logoLight} height={54} dark />
          </div>
          <Row className="justify-content-center">
            <Col md={8} lg={6} xl={5}>
              <Card className="mt-4">
                <CardBody className="p-4">
                  <h1 className="h5 text-primary mb-2">{t("product.auth.patientAccess.title")}</h1>
                  <p className="text-muted mb-4">{copy("patient_welcome") || text(t("product.auth.patientAccess.welcome"))}</p>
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
                      {challengeId ? (
                        <>
                          <div className="mb-4">
                            <div className="avatar-lg mx-auto" aria-hidden="true">
                              <div className="avatar-title bg-light text-primary display-5 rounded-circle">
                                <i className="ri-message-2-line" />
                              </div>
                            </div>
                          </div>
                          <p
                            id="patient-access-otp-notice"
                            className="text-muted text-center mb-4 mx-lg-3"
                          >
                            {t("product.auth.patientAccess.otpNotice")}
                          </p>
                          <div className="mb-4">
                            <Label htmlFor="patient-access-otp">
                              {t("product.auth.patientAccess.otpCode")}
                            </Label>
                            <div className="position-relative" dir="ltr">
                              <Row className="g-2" aria-hidden="true">
                                {Array.from({ length: 6 }, (_, index) => (
                                  <Col className="col-2" key={index}>
                                    <div
                                      data-otp-slot={index}
                                      className={
                                        "form-control form-control-lg bg-light text-center px-1 " +
                                        (otpFocused && index === Math.min(otpDigits.length, 5)
                                          ? "border-primary"
                                          : "border-light")
                                      }
                                    >
                                      {otpDigits[index] || "\u00a0"}
                                    </div>
                                  </Col>
                                ))}
                              </Row>
                              {/* Keep a single native field for accessible entry, paste and mobile SMS autofill. */}
                              <Input
                                id="patient-access-otp"
                                name="otp"
                                type="text"
                                autoComplete="one-time-code"
                                inputMode="numeric"
                                dir="ltr"
                                maxLength={6}
                                className="position-absolute top-0 start-0 w-100 h-100 opacity-0"
                                aria-describedby="patient-access-otp-notice"
                                value={otpDigits}
                                onChange={(event) =>
                                  setOtpDigits(
                                    normalizeOtp(event.currentTarget.value)
                                      .replace(/[^0-9]/g, "")
                                      .slice(0, 6),
                                  )
                                }
                                onPaste={(event) => {
                                  event.preventDefault();
                                  setOtpDigits(
                                    normalizeOtp(event.clipboardData.getData("text"))
                                      .replace(/[^0-9]/g, "")
                                      .slice(0, 6),
                                  );
                                }}
                                onFocus={() => setOtpFocused(true)}
                                onBlur={() => setOtpFocused(false)}
                                required
                              />
                            </div>
                          </div>
                        </>
                      ) : (
                        <>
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
                        </>
                      )}
                      <Button color="success" type="submit" className="w-100" disabled={busy}>
                        {t(
                          submitting
                            ? "product.auth.submitting"
                            : challengeId
                              ? "product.auth.patientAccess.otpVerify"
                              : shortLink
                                ? "product.auth.patientAccess.otpRequest"
                                : "product.auth.submit",
                        )}
                      </Button>
                      {challengeId ? (
                        <Button
                          color="link"
                          type="button"
                          className="w-100 mt-2"
                          disabled={busy}
                          onClick={() => {
                            setChallengeId(null);
                            setOtpDigits("");
                            setOtpFocused(false);
                            setError("");
                          }}
                        >
                          {t("product.auth.patientAccess.otpRestart")}
                        </Button>
                      ) : null}
                    </Form>
                  ) : null}
                  {signedIn ? (
                    <Link to="/" className="d-inline-block mt-3">
                      {t("product.auth.patientAccess.dashboard")}
                    </Link>
                  ) : null}
                </CardBody>
              </Card>
            </Col>
          </Row>
        </Container>
      </div>
    </ParticlesAuth>
  );
}
