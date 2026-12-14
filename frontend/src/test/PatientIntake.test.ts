import { describe, expect, it } from "vitest";
import {
  toggleIntakeChoice,
  visibleIntake,
  type IntakeDefinition,
} from "../modules/checkupino/questionnaire/intake";

const label = { en: "Test", fa: "آزمایشی" };
const conditions = {
  key: "conditions",
  label,
  type: "multiple" as const,
  required: true,
  choices: [
    { key: "heart", label },
    { key: "lung", label },
    { key: "none", label, exclusive: true },
  ],
};
const definition: IntakeDefinition = {
  version: 1,
  sections: [
    { key: "core", label, questions: [conditions] },
    ...["heart", "lung"].map((key) => ({
      key,
      label,
      when: { question: "conditions", choices: [key] },
      questions: [{ key: key + "_details", label, type: "text" as const, required: true }],
    })),
  ],
};

describe("patient intake branches", () => {
  it("shows both forms for separate selected conditions and submits only the visible answers", () => {
    const both = { conditions: ["heart", "lung"], heart_details: "A", lung_details: "B" };
    expect(visibleIntake(definition, both).sections.map((section) => section.key)).toEqual([
      "core",
      "heart",
      "lung",
    ]);

    const heart = visibleIntake(definition, { ...both, conditions: ["heart"] });
    expect(heart.sections.map((section) => section.key)).toEqual(["core", "heart"]);
    expect(heart.answers).toEqual({ conditions: ["heart"], heart_details: "A" });
    expect(visibleIntake(definition, both).answers.lung_details).toBe("B");
  });

  it("keeps mutually exclusive options separate from positive options", () => {
    expect(toggleIntakeChoice(conditions, ["heart", "lung"], "none", true)).toEqual(["none"]);
    expect(toggleIntakeChoice(conditions, ["none"], "lung", true)).toEqual(["lung"]);
  });
});
