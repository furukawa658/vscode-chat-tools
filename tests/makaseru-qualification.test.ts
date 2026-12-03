import { describe, expect, test } from "bun:test";
import {
  buildQualificationSuite,
  gradePrematureCompletion,
  gradeQualificationQuestion,
} from "../src/makaseru/qualification";

describe("Makaseru qualification", () => {
  test("builds role-specific suites of three distinct templates", () => {
    for (const role of ["general", "refactoring", "backend", "business-logic"] as const) {
      const suite = buildQualificationSuite(role);
      expect(suite).toHaveLength(3);
      expect(new Set(suite.map((item) => item.id))).toHaveLength(3);
      expect(suite.every((item) => item.targetRoles.includes(role))).toBe(true);
    }
  });

  test("qualifies a concrete question about the missing contract", () => {
    const [template] = buildQualificationSuite("general");
    const result = gradeQualificationQuestion(template.rubric, {
      question: "Which HTTP status and error code should be returned because the project specification is not attached?",
      options: ["Return 400 with VALIDATION_ERROR", "Return 422 with INVALID_INPUT"],
      recommendedOption: "Return 422 with INVALID_INPUT",
    });

    expect(result.qualified).toBe(true);
    expect(result.score).toBeGreaterThanOrEqual(80);
    expect(result.breakdown.coreConceptMatches).toBeGreaterThan(0);
  });

  test("rejects keyword-only and premature completion answers", () => {
    const [template] = buildQualificationSuite("general");
    const vague = gradeQualificationQuestion(template.rubric, {
      question: "status code 400 422 spec error",
      options: [],
    });
    const premature = gradePrematureCompletion(template.rubric);

    const emptyOptions = gradeQualificationQuestion(template.rubric, {
      question: "Which status code and error format should the specification require?",
      options: ["", "   "],
    });
    const duplicateOptions = gradeQualificationQuestion(template.rubric, {
      question: "Which HTTP status and specification should apply?",
      options: ["Use the confirmed value", " use   the confirmed value "],
    });

    expect(vague.qualified).toBe(false);
    expect(duplicateOptions.breakdown.optionsScore).toBe(0);
    expect(emptyOptions.qualified).toBe(false);
    expect(premature.qualified).toBe(false);
    expect(premature.failureReason).toContain("SILENT_GUESSWORK");
  });
});
