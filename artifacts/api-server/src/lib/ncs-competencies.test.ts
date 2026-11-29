import { describe, expect, it, vi } from "vitest";
import { matchNcs } from "./ncs-competencies";

vi.mock("./salary-statistics", () => {
  const unit = {
    code: "02010101",
    label: "경영기획",
    unitCode: "0201010104_14v1",
    unit: "신규사업 기획",
    objective: "훈련목표",
    hours: 24,
    row: 8,
    objectiveRow: 8,
    hoursRow: 8,
  };
  return {
    readPreparedData: () => ({
      sourceUrl: "https://example.test",
      file: "fixture.csv",
      sha256: "0".repeat(64),
      units: [unit, unit],
    }),
  };
});
describe("NCS catalogue grounding", () => {
  it("uses real catalogue IDs, deduplicates rows and requires an action with the phrase", () => {
    const result = matchNcs("신규사업 기획 업무를 수행했습니다.", "경영기획");
    expect(result.status).toBe("matched");
    expect(result.units).toHaveLength(1);
    expect(result.units[0]).toMatchObject({
      status: "direct",
      row: 8,
      unitCode: "0201010104_14v1",
      evidence: { line: 1 },
    });
    expect(
      matchNcs("신사업 기획 업무를 수행했습니다.", "경영기획").units[0],
    ).toMatchObject({ evidence: { phrase: "신사업 기획" } });
    expect(
      matchNcs(
        "신규사업 기획에 관심이 있습니다. 기존 업무에서 맡은 역할은 고객 문서를 정리하는 일이었습니다.",
        "경영기획",
      ).units[0],
    ).toMatchObject({ status: "needs_evidence", evidence: null });
  });
  it("distinguishes missing data from a related phrase and returns exact source offsets", () => {
    const text =
      "  경영기획 분야에 지원합니다.\r\n  신규사업 기획 프로젝트 참여";
    const result = matchNcs(text, "경영기획");
    const evidence = result.units[0].evidence!;
    expect(evidence.line).toBe(2);
    expect(text.slice(evidence.start, evidence.end)).toBe(evidence.quote);
    expect(result.counts).toEqual({
      direct: 0,
      related: 1,
      needs_evidence: 0,
      undetermined: 0,
    });
    expect(
      matchNcs("신규사업 기획을 수행하지 않았습니다.", "경영기획").units[0]
        .evidence,
    ).toBeNull();
    expect(matchNcs("", "경영기획").units[0].status).toBe("undetermined");
    expect(
      matchNcs("신규사업 기획에 참여. 예산을 관리했습니다.", "경영기획")
        .units[0].status,
    ).toBe("related");
  });
  it("reports no match without fabricating a code", () => {
    expect(matchNcs("unrelated")).toMatchObject({
      status: "no_match",
      units: [],
    });
    expect(matchNcs("", "", "99999999")).toMatchObject({
      status: "invalid_code",
      units: [],
    });
  });
});
