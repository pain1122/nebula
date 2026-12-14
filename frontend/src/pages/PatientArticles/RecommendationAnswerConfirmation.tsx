import { useId, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { normalizeProductLocale } from "../../modules/checkupino/preferences/localization";
import {
  healthProfile,
  readHealth,
  recommendationAnswerFields,
} from "../../modules/checkupino/profiles/health";
import { clinicalRequest } from "../../modules/checkupino/profiles/onboarding";
import {
  useClinicalRead,
  useClinicalWrite,
} from "../../modules/checkupino/profiles/useClinicalWrite";

export default function RecommendationAnswerConfirmation({
  onConfirmed,
}: {
  readonly onConfirmed: () => void;
}) {
  const { t, i18n } = useTranslation();
  const locale = normalizeProductLocale(i18n.resolvedLanguage);
  const reviewId = useId();
  const reviewButton = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const read = useClinicalRead("/api/my/health-profile", healthProfile, open);
  const write = useClinicalWrite("recommendation-answers", { confirmPassword: false });
  const profile = read.data;
  const alreadyConfirmed = profile?.recommendation_answers_confirmed === true;
  const close = () => {
    setOpen(false);
    reviewButton.current?.focus();
  };
  const refresh = () => {
    read.refetch();
    write.refresh();
  };
  const complete = () => {
    close();
    onConfirmed();
  };
  const confirm = () => {
    if (!profile) return;
    if (alreadyConfirmed) {
      complete();
      return;
    }
    void write.run(
      async (signal) => {
        const fresh = await readHealth(signal);
        if (fresh.owner_id !== profile.owner_id) throw new Error("Owner changed");
        return fresh;
      },
      profile.revision,
      (signal) =>
        clinicalRequest(
          "PUT",
          "/api/my/health-profile/recommendation-confirmation",
          healthProfile,
          signal,
          {
            expected_revision: profile.revision,
            catalog_version: profile.catalog.version,
            confirmed: true,
          },
        ),
      (receipt) => {
        if (receipt.owner_id === profile.owner_id && receipt.recommendation_answers_confirmed) {
          complete();
        } else {
          refresh();
        }
      },
    );
  };

  return (
    <>
      <button
        type="button"
        aria-controls={reviewId}
        aria-expanded={open}
        className="btn btn-soft-primary btn-sm mb-3"
        disabled={write.busy}
        ref={reviewButton}
        onClick={() => {
          if (!open) read.refetch();
          setOpen(!open);
        }}
      >
        {t("recommendationRules.reviewAnswers")}
      </button>
      <section
        aria-label={t("recommendationRules.reviewAnswers")}
        className="border rounded p-3 mb-3"
        hidden={!open}
        id={reviewId}
      >
        {open && (
          <>
            <p>{t("recommendationRules.reviewAnswersDescription")}</p>
            {(read.error || write.failure || write.uncertain) && (
              <div role="alert" className="alert alert-warning">
                {t(write.uncertain ? "health.uncertain" : (write.failure ?? "health.unavailable"))}{" "}
                <button type="button" className="btn btn-light btn-sm" onClick={refresh}>
                  {t("adminReservations.refresh")}
                </button>
              </div>
            )}
            {alreadyConfirmed && <p>{t("recommendationRules.answersAlreadyConfirmed")}</p>}
            {profile && !alreadyConfirmed && (
              <dl className="mb-0">
                {recommendationAnswerFields
                  .filter((field) => field !== "pregnancy" || profile.facts.gender === "female")
                  .map((field) => {
                    const condition = field === "conditions" ? profile.facts.conditions : null;
                    const status =
                      field === "conditions" ? condition?.status : profile.facts[field];
                    return (
                      <div key={field} className="mb-2">
                        <dt>{t(`health.${field}`)}</dt>
                        <dd>
                          {t(`health.${status ?? "unanswered"}`)}
                          {condition?.status === "yes" && condition.codes.length > 0 && (
                            <ul className="mb-0">
                              {condition.codes.map((id) => (
                                <li key={id}>
                                  {profile.catalog.terms.find((term) => term.id === id)?.labels[
                                    locale
                                  ] ?? t("health.retiredTerm")}
                                </li>
                              ))}
                            </ul>
                          )}
                        </dd>
                      </div>
                    );
                  })}
              </dl>
            )}
            {!profile && !read.error && <output>{t("adminReservations.loading")}</output>}
            <div className="d-flex flex-wrap gap-2 mt-3">
              {!write.busy && (
                <Link className="btn btn-light" to="/profile#patient-health">
                  {t("recommendationRules.editAnswers")}
                </Link>
              )}
              <button type="button" className="btn btn-light" disabled={write.busy} onClick={close}>
                {t("recommendationRules.skipAnswerReview")}
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={!profile || write.busy || write.uncertain || !!write.failure}
                onClick={confirm}
              >
                {t(
                  alreadyConfirmed
                    ? "recommendationRules.continueSuggestions"
                    : "recommendationRules.answersUnchanged",
                )}
              </button>
            </div>
          </>
        )}
      </section>
    </>
  );
}
