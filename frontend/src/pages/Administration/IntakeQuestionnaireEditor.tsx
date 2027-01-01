import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useHref } from "react-router-dom";
import Select from "react-select";
import { Card, CardBody } from "reactstrap";
import { useShellAuth } from "../../Layouts/ShellAuthContext";
import {
  adaptQuestionnaire,
  type AdminQuestionnaire,
} from "../../modules/checkupino/administration/api";
import { checkupinoTransport } from "../../modules/checkupino/api/transport";
import {
  bilingualSourceLocale,
  normalizeProductLocale,
} from "../../modules/checkupino/preferences/localization";
import { useClinicalRead } from "../../modules/checkupino/profiles/useClinicalWrite";
import {
  intakeTemplate,
  MAX_ASSESSMENT_CHOICE_POINTS,
  type IntakeCondition,
  type IntakeDefinition,
  type IntakeQuestion,
} from "../../modules/checkupino/questionnaire/intake";
import { recommendationRuleOptions } from "../../modules/checkupino/recommendations/api";
import ActionDialog, { type ActionTarget } from "./ActionDialog";
import { velzonSelectTheme } from "./content/Shared";
import { openPreviewTab } from "../../modules/checkupino/preview/previewTab";
import type { QuestionnairePreviewPayload } from "../../modules/checkupino/preview/questionnairePreview";

type Labels = IntakeQuestion["label"];
type RuleScoring = NonNullable<IntakeDefinition["recommendation_scoring"]>[string];
type RuleOption = { value: string; label: string };
const newKey = (prefix: string) => prefix + "_" + crypto.randomUUID().replace(/-/g, "");
const emptyLabel = (): Labels => ({ en: "", fa: "" });

function saveDefinition(definition: IntakeDefinition): IntakeDefinition {
  const { recommendation_scoring, ...form } = definition;
  if (!recommendation_scoring) return form;
  const scoring: Record<string, RuleScoring> = {};
  for (const section of form.sections) {
    for (const question of section.questions) {
      const binding = recommendation_scoring[question.key];
      if (!binding || !question.choices) continue;
      const scores = Object.fromEntries(
        question.choices
          .filter((choice) => binding.scores[choice.key] !== undefined)
          .map((choice) => [choice.key, binding.scores[choice.key]]),
      );
      if (Object.keys(scores).length) {
        const answerRules = Object.fromEntries(
          Object.entries(binding.answer_rules ?? {}).filter(
            ([choice]) => scores[choice] !== undefined,
          ),
        );
        scoring[question.key] = {
          rule_id: binding.rule_id,
          scores,
          ...(Object.keys(answerRules).length ? { answer_rules: answerRules } : {}),
        };
      }
    }
  }
  return Object.keys(scoring).length ? { ...form, recommendation_scoring: scoring } : form;
}

function ScoringRulePicker({
  id,
  label,
  value,
  placeholder,
  options,
  disabled,
  loading,
  onChange,
}: {
  id: string;
  label: string;
  value?: string;
  placeholder: string;
  options: RuleOption[];
  disabled: boolean;
  loading: boolean;
  onChange: (rule?: string) => void;
}) {
  const { t, i18n } = useTranslation();
  return (
    <div className="mb-2">
      <label className="form-label" htmlFor={id}>
        {label}
      </label>
      <Select<RuleOption, false>
        inputId={id}
        instanceId={id}
        classNamePrefix="react-select"
        theme={velzonSelectTheme}
        isRtl={normalizeProductLocale(i18n.resolvedLanguage) !== "en"}
        isClearable
        isDisabled={disabled}
        isLoading={loading}
        options={options}
        placeholder={placeholder}
        noOptionsMessage={() => t("intake.scoringNoOptions")}
        value={
          value
            ? (options.find((option) => option.value === value) ?? { value, label: value })
            : null
        }
        onChange={(option: RuleOption | null) => onChange(option?.value)}
      />
    </div>
  );
}

function LabelsEditor({
  value,
  label,
  onChange,
}: {
  readonly value: Labels;
  readonly label: string;
  readonly onChange: (labels: Labels) => void;
}) {
  return (
    <div className="row g-2">
      {(["fa", "en"] as const).map((language) => (
        <label className="col-md-6 form-label" key={language}>
          {label} ({language === "fa" ? "فارسی" : "English"})
          <input
            required
            className="form-control"
            dir={language === "fa" ? "rtl" : "ltr"}
            maxLength={1200}
            value={value[language]}
            onChange={(event) => onChange({ ...value, [language]: event.target.value })}
          />
        </label>
      ))}
    </div>
  );
}

function ConditionEditor({
  value,
  earlier,
  onChange,
}: {
  readonly value?: IntakeCondition;
  readonly earlier: readonly IntakeQuestion[];
  readonly onChange: (condition?: IntakeCondition) => void;
}) {
  const { t, i18n } = useTranslation();
  const locale = normalizeProductLocale(i18n.resolvedLanguage);
  const choices = earlier.filter((question) => question.choices?.length);
  const question = choices.find((item) => item.key === value?.question);
  if (!choices.length && !value) return null;
  return (
    <fieldset className="mb-3">
      <label className="form-label d-block">
        {t("intake.displayWhen")}
        <select
          className="form-select"
          value={value?.question ?? ""}
          onChange={(event) => {
            const trigger = choices.find((item) => item.key === event.target.value);
            onChange(trigger ? { question: trigger.key, choices: [] } : undefined);
          }}
        >
          <option value="">{t("intake.always")}</option>
          {value && !question && (
            <option value={value.question}>{t("intake.missingTrigger")}</option>
          )}
          {choices.map((item) => (
            <option key={item.key} value={item.key}>
              {item.label[bilingualSourceLocale(locale)]}
            </option>
          ))}
        </select>
      </label>
      {value &&
        question?.choices?.map((choice) => (
          <label className="form-check d-block" key={choice.key}>
            <input
              className="form-check-input"
              type="checkbox"
              checked={value.choices.includes(choice.key)}
              onChange={(event) =>
                onChange({
                  ...value,
                  choices: event.target.checked
                    ? [...value.choices, choice.key]
                    : value.choices.filter((key) => key !== choice.key),
                })
              }
            />
            <span className="form-check-label">{choice.label[bilingualSourceLocale(locale)]}</span>
          </label>
        ))}
    </fieldset>
  );
}

function Fields({
  definition,
  disabled,
  onChange,
}: {
  readonly definition: IntakeDefinition;
  readonly disabled: boolean;
  readonly onChange: (value: IntakeDefinition) => void;
}) {
  const { t, i18n } = useTranslation();
  const locale = normalizeProductLocale(i18n.resolvedLanguage);
  const { userProfile } = useShellAuth();
  const canScore = userProfile?.roles.includes("root-admin") ?? false;
  const rules = useClinicalRead(
    "/api/admin/recommendation-rules?options=1",
    recommendationRuleOptions,
    canScore,
  );
  const options = (rules.data?.items ?? []).map((rule) => ({
    value: rule.id,
    label:
      (rule.labels[bilingualSourceLocale(locale)] || rule.slug) +
      (rule.enabled ? "" : ` (${t("recommendationRules.disabled")})`),
  }));
  const setScoring = (key: string, value?: RuleScoring) => {
    const scoring = { ...definition.recommendation_scoring };
    if (value) scoring[key] = value;
    else delete scoring[key];
    onChange({ ...definition, recommendation_scoring: scoring });
  };
  const section = (index: number, patch: Partial<IntakeDefinition["sections"][number]>) =>
    onChange({
      ...definition,
      sections: definition.sections.map((item, position) =>
        position === index ? { ...item, ...patch } : item,
      ),
    });

  return (
    <div>
      {canScore && options.length > 0 && (
        <p className="text-muted mb-2">{t("intake.scoringHint")}</p>
      )}
      {canScore && rules.error && (
        <div className="text-muted mb-2">
          <output>{t("intake.scoringRulesUnavailable")}</output>{" "}
          <button type="button" className="btn btn-link btn-sm p-0" onClick={rules.refetch}>
            {t("adminReservations.refresh")}
          </button>
        </div>
      )}
      {definition.sections.map((group, index) => {
        const earlier = definition.sections.slice(0, index).flatMap((item) => item.questions);
        const question = (key: string, patch: Partial<IntakeQuestion>) =>
          section(index, {
            questions: group.questions.map((field) =>
              field.key === key ? { ...field, ...patch } : field,
            ),
          });
        return (
          <details className="border rounded p-3 mb-3" key={group.key}>
            <summary className="fw-semibold">
              {group.label[bilingualSourceLocale(locale)] || t("intake.section")}
            </summary>
            <div className="mt-3">
              <LabelsEditor
                label={t("intake.section")}
                value={group.label}
                onChange={(value) => section(index, { label: value })}
              />
              <ConditionEditor
                value={group.when}
                earlier={earlier}
                onChange={(when) => section(index, { when })}
              />
              {group.questions.map((field, questionIndex) => {
                const binding = definition.recommendation_scoring?.[field.key];
                const pickerId = `intake-score-rule-${field.key}`;
                return (
                  <details className="border rounded p-3 mb-2" key={field.key}>
                    <summary>
                      {field.label[bilingualSourceLocale(locale)] || t("adminManage.question")}
                    </summary>
                    <div className="mt-3">
                      <LabelsEditor
                        label={t("adminManage.question")}
                        value={field.label}
                        onChange={(value) => question(field.key, { label: value })}
                      />
                      <div className="d-flex align-items-center gap-3 flex-wrap mb-2">
                        <label className="form-label">
                          {t("intake.answerType")}
                          <select
                            className="form-select"
                            value={field.type}
                            onChange={(event) => {
                              const type = event.target.value as IntakeQuestion["type"];
                              question(field.key, {
                                type,
                                choices:
                                  type === "single" || type === "multiple"
                                    ? (field.choices ?? [
                                        { key: newKey("option"), label: emptyLabel() },
                                      ])
                                    : undefined,
                              });
                            }}
                          >
                            {(["single", "multiple", "text", "date", "number"] as const).map(
                              (type) => (
                                <option key={type} value={type}>
                                  {t("intake.type." + type)}
                                </option>
                              ),
                            )}
                          </select>
                        </label>
                        <label className="form-check">
                          <input
                            className="form-check-input"
                            type="checkbox"
                            checked={field.required}
                            onChange={(event) =>
                              question(field.key, { required: event.target.checked })
                            }
                          />
                          <span className="form-check-label">{t("intake.required")}</span>
                        </label>
                      </div>
                      <ConditionEditor
                        value={field.when}
                        earlier={[...earlier, ...group.questions.slice(0, questionIndex)]}
                        onChange={(when) => question(field.key, { when })}
                      />
                      {canScore && field.choices && (
                        <ScoringRulePicker
                          id={pickerId}
                          label={t("intake.scoringRule")}
                          value={binding?.rule_id}
                          placeholder={t("intake.scoringNone")}
                          disabled={disabled || !rules.data}
                          loading={!rules.data && !rules.error}
                          options={options}
                          onChange={(rule) => {
                            if (rule !== binding?.rule_id)
                              setScoring(
                                field.key,
                                rule ? { rule_id: rule, scores: {} } : undefined,
                              );
                          }}
                        />
                      )}
                      {field.choices?.map((option) => (
                        <div className="border-start ps-3 mb-2" key={option.key}>
                          <LabelsEditor
                            label={t("intake.choice")}
                            value={option.label}
                            onChange={(value) =>
                              question(field.key, {
                                choices: field.choices?.map((item) =>
                                  item.key === option.key ? { ...item, label: value } : item,
                                ),
                              })
                            }
                          />
                          {canScore && binding && (
                            <>
                              <ScoringRulePicker
                                id={`${pickerId}-${option.key}`}
                                label={t("intake.scoringAnswerRule")}
                                value={binding.answer_rules?.[option.key]}
                                placeholder={t("intake.scoringUseDefault")}
                                disabled={disabled || !rules.data}
                                loading={!rules.data && !rules.error}
                                options={options}
                                onChange={(rule) => {
                                  const answerRules = { ...binding.answer_rules };
                                  if (rule && rule !== binding.rule_id)
                                    answerRules[option.key] = rule;
                                  else delete answerRules[option.key];
                                  setScoring(field.key, { ...binding, answer_rules: answerRules });
                                }}
                              />
                              <label className="form-label">
                                {t("intake.scoringPoints")}
                                <input
                                  className="form-control"
                                  type="number"
                                  min={-MAX_ASSESSMENT_CHOICE_POINTS}
                                  max={MAX_ASSESSMENT_CHOICE_POINTS}
                                  step={1}
                                  value={binding.scores[option.key] ?? ""}
                                  onChange={(event) => {
                                    const scores = { ...binding.scores };
                                    if (event.target.value === "") delete scores[option.key];
                                    else scores[option.key] = event.target.valueAsNumber;
                                    setScoring(field.key, { ...binding, scores });
                                  }}
                                />
                              </label>
                            </>
                          )}
                          {field.type === "multiple" && (
                            <label className="form-check">
                              <input
                                className="form-check-input"
                                type="checkbox"
                                checked={!!option.exclusive}
                                onChange={(event) =>
                                  question(field.key, {
                                    choices: field.choices?.map((item) =>
                                      item.key === option.key
                                        ? { ...item, exclusive: event.target.checked }
                                        : item,
                                    ),
                                  })
                                }
                              />
                              <span className="form-check-label">{t("intake.exclusive")}</span>
                            </label>
                          )}
                          <button
                            className="btn btn-sm btn-soft-danger"
                            type="button"
                            disabled={field.choices?.length === 1}
                            onClick={() =>
                              question(field.key, {
                                choices: field.choices?.filter((item) => item.key !== option.key),
                              })
                            }
                          >
                            {t("intake.removeChoice")}
                          </button>
                        </div>
                      ))}
                      <div className="d-flex flex-wrap gap-2 mt-2">
                        {field.choices && (
                          <button
                            className="btn btn-sm btn-light"
                            type="button"
                            onClick={() =>
                              question(field.key, {
                                choices: [
                                  ...(field.choices ?? []),
                                  { key: newKey("option"), label: emptyLabel() },
                                ],
                              })
                            }
                          >
                            {t("intake.addChoice")}
                          </button>
                        )}
                        <button
                          className="btn btn-sm btn-soft-danger"
                          type="button"
                          disabled={group.questions.length === 1}
                          onClick={() =>
                            section(index, {
                              questions: group.questions.filter((item) => item.key !== field.key),
                            })
                          }
                        >
                          {t("intake.removeQuestion")}
                        </button>
                      </div>
                    </div>
                  </details>
                );
              })}
              <div className="d-flex flex-wrap gap-2 mt-3">
                <button
                  className="btn btn-light"
                  type="button"
                  onClick={() =>
                    section(index, {
                      questions: [
                        ...group.questions,
                        {
                          key: newKey("question"),
                          type: "text",
                          label: emptyLabel(),
                          required: false,
                        },
                      ],
                    })
                  }
                >
                  {t("adminManage.addQuestion")}
                </button>
                <button
                  className="btn btn-soft-danger"
                  type="button"
                  disabled={definition.sections.length === 1}
                  onClick={() =>
                    onChange({
                      ...definition,
                      sections: definition.sections.filter((item) => item.key !== group.key),
                    })
                  }
                >
                  {t("intake.removeSection")}
                </button>
              </div>
            </div>
          </details>
        );
      })}
      <button
        className="btn btn-light"
        type="button"
        onClick={() =>
          onChange({
            ...definition,
            sections: [
              ...definition.sections,
              {
                key: newKey("section"),
                label: emptyLabel(),
                questions: [
                  { key: newKey("question"), type: "text", label: emptyLabel(), required: false },
                ],
              },
            ],
          })
        }
      >
        {t("intake.addSection")}
      </button>
    </div>
  );
}

function Editor({
  row,
  initial,
  onSaved,
}: {
  readonly row?: AdminQuestionnaire;
  readonly initial: { title: string; slug: string; intake_definition: IntakeDefinition };
  readonly onSaved: () => void;
}) {
  const { t } = useTranslation();
  const { userProfile } = useShellAuth();
  const previewHref = useHref("/my/questionnaire");
  const [previewFailed, setPreviewFailed] = useState(false);
  const [values, setValues] = useState(initial);
  const [status, setStatus] = useState<"draft" | "published">(row?.status ?? "draft");
  const [target, setTarget] = useState<ActionTarget | null>(null);
  const [uncertain, setUncertain] = useState(false);
  const verify = async (signal: AbortSignal) => {
    if (!row) return;
    const response = await checkupinoTransport.request({
      path: "/api/admin/questionnaires/" + row.id,
      method: "GET",
      signal,
    });
    if (adaptQuestionnaire(response.data, row.id).version !== row.version)
      throw new Error("Intake changed.");
  };
  const action = (archive = false) =>
    setTarget({
      title: t(archive ? "adminManage.archive" : "adminManage.save"),
      path: "/api/admin/questionnaires" + (row ? "/" + row.id : ""),
      method: archive ? "DELETE" : row ? "PUT" : "POST",
      body: {
        ...(archive
          ? {}
          : { ...values, intake_definition: saveDefinition(values.intake_definition), status }),
        ...(row ? { expected_version: row.version } : {}),
      },
      reasonRequired: archive,
      verify,
    });

  return (
    <>
      <Card>
        <CardBody>
          {previewFailed && (
            <p className="alert alert-warning" role="alert">
              {t("content.previewBlocked")}
            </p>
          )}
          <div className="d-flex align-items-center justify-content-between flex-wrap gap-2 mb-3">
            <h2 className="h5 mb-0">{t("intake.setup")}</h2>
            <button
              className="btn btn-soft-primary"
              type="button"
              onClick={() => {
                const payload: QuestionnairePreviewPayload = {
                  type: "intake",
                  title: values.title,
                  definition: { version: 1, sections: values.intake_definition.sections },
                };
                setPreviewFailed(
                  !openPreviewTab(previewHref, "questionnaire", payload, userProfile?.public_id),
                );
              }}
              disabled={!!target || uncertain}
            >
              <i className="ri-eye-line me-1" aria-hidden="true" />
              {t("content.patientView")}
            </button>
          </div>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              action();
            }}
          >
            <fieldset disabled={!!target || uncertain}>
              <div className="row g-3">
                {(["title", "slug"] as const).map((key) => (
                  <label className="col-md-4 form-label" key={key}>
                    {t("adminManage." + key)}
                    <input
                      required
                      className="form-control"
                      dir={key === "slug" ? "ltr" : "auto"}
                      maxLength={255}
                      value={values[key]}
                      onChange={(event) => setValues({ ...values, [key]: event.target.value })}
                    />
                  </label>
                ))}
                <label className="col-md-4 form-label">
                  {t("adminManage.status")}
                  <select
                    className="form-select"
                    value={status}
                    onChange={(event) =>
                      setStatus(event.target.value === "published" ? "published" : "draft")
                    }
                  >
                    <option value="draft">{t("adminManage.state.draft")}</option>
                    <option value="published">{t("adminManage.state.published")}</option>
                  </select>
                </label>
              </div>
              <Fields
                definition={values.intake_definition}
                disabled={!!target || uncertain}
                onChange={(intake_definition) => setValues({ ...values, intake_definition })}
              />
              <div className="d-flex flex-wrap gap-2 mt-3">
                <button className="btn btn-primary" type="submit">
                  {t("adminManage.save")}
                </button>
                {row && (
                  <button className="btn btn-danger" type="button" onClick={() => action(true)}>
                    {t("adminManage.archive")}
                  </button>
                )}
              </div>
            </fieldset>
          </form>
          {uncertain && (
            <p className="alert alert-warning mt-3" role="alert">
              {t("adminManage.uncertain")}
            </p>
          )}
        </CardBody>
      </Card>
      {target && (
        <ActionDialog
          target={target}
          onClose={() => setTarget(null)}
          onSaved={onSaved}
          onUncertain={() => setUncertain(true)}
        />
      )}
    </>
  );
}

export default function IntakeQuestionnaireEditor({
  row,
  onSaved,
}: {
  readonly row?: AdminQuestionnaire;
  readonly onSaved: () => void;
}) {
  const { t } = useTranslation();
  const template = useClinicalRead(
    "/api/admin/questionnaires/intake-template",
    intakeTemplate,
    !row,
  );
  const initial = row?.intake_definition
    ? { title: row.title, slug: row.slug, intake_definition: row.intake_definition }
    : template.data;

  if (initial) return <Editor row={row} initial={initial} onSaved={onSaved} />;
  if (template.error || row) return <p role="alert">{t("intake.unavailable")}</p>;
  return <output className="d-block">{t("adminManage.loading")}</output>;
}
