import { describe, expect, it } from "vitest";
import {
  countWorkMonths,
  estimateSalary,
  suggestResumeFacts,
  salaryChoices,
  type SalaryTable,
} from "./salary-statistics";
import { buildHasaFacts, validateHasaSelection } from "./salary-hasa";

const asOf = "2026-11";
const table: SalaryTable = {
  year: 2025,
  classification: "KSCO7",
  file: "fixture.csv",
  sha256: "0".repeat(64),
  sourceUrl: "https://example.test",
  rows: [1, 2, 5].map((band) => ({
    code: "3",
    label: "사무 종사자",
    sourceCode: "210514KSCO7_3",
    band,
    bandLabel: "fixture",
    monthlyThousandWon: 3000 + band,
    workerCount: 20,
    row: 3 + band,
  })),
};

describe("salary calculation", () => {
  it("uses entry, middle and highest bands with one annualization and no bonus addition", () => {
    const period = (start: string, end: string) => [{ start, end }];
    for (const [periods, band] of [
      [[], 1],
      [period("2024-01", "2025-12"), 2],
      [period("2001-01", "2020-12"), 5],
    ] as const) {
      const input = {
        occupationCode: "3",
        periods: [...periods],
        entryLevel: periods.length === 0,
      };
      const computed = estimateSalary(input, table, asOf);
      expect(computed).toMatchObject({
        status: "estimated",
        annualWon: (3000 + band) * 12_000,
        cell: { band },
        comparison: [1, 2, 5].map((band) => ({
          band,
          monthlyThousandWon: 3000 + band,
          annualWon: (3000 + band) * 12_000,
          row: band + 3,
        })),
      });
      expect(estimateSalary(input, table, asOf)).toEqual(computed);
    }
  });
  it("previews matching official job groups without treating an inferred choice as confirmed", () => {
    const facts = suggestResumeFacts(
      "경력 사항\n전략기획 담당 2024.01~2025.12\n기술영업",
    );
    const previews = salaryChoices(facts, null, table, asOf);
    expect(previews.proposedCareer).toMatchObject({ months: 24 });
    expect(previews.candidates).toEqual([
      expect.objectContaining({
        code: "3",
        estimate: {
          ...estimateSalary(
            { occupationCode: "3", entryLevel: false, periods: facts.periods },
            table,
            asOf,
          ),
        },
      }),
    ]);
    const confirmed = salaryChoices(
      facts,
      { occupationCode: "3", periods: [], entryLevel: true },
      table,
      asOf,
    );
    expect(confirmed.candidates[0].estimate).toMatchObject({
      status: "estimated",
      months: 0,
      cell: { band: 1 },
    });
    expect(confirmed.proposedCareer?.months).toBe(24);
    expect(salaryChoices(facts, null, null, asOf).candidates).toEqual([]);
  });

  it("omits absent comparison bands and leaves a missing applicable band unavailable", () => {
    const input = {
      occupationCode: "3",
      entryLevel: false,
      periods: [{ start: "2019-01", end: "2022-12" }],
    };
    expect(estimateSalary(input, table, asOf)).toMatchObject({
      status: "unavailable",
      reason: "occupation_unavailable",
    });
  });
  it("unions calendar months, including the specified current month", () => {
    expect(
      countWorkMonths(
        [
          { start: "2025-01", end: "2025-12" },
          { start: "2025-10", end: null },
        ],
        asOf,
      ),
    ).toEqual({ ok: true, months: 23, overlapMonths: 3 });
  });
  it("fails closed when dates, confirmation, data or occupation are unavailable", () => {
    expect(estimateSalary(null, table, asOf)).toMatchObject({
      reason: "confirmation_required",
    });
    expect(estimateSalary(null, null, asOf)).toMatchObject({
      reason: "dataset_unavailable",
    });
    expect(
      estimateSalary(
        { occupationCode: "9", periods: [], entryLevel: true },
        table,
        asOf,
      ),
    ).toMatchObject({ reason: "occupation_unavailable" });
    expect(
      countWorkMonths([{ start: "2027-01", end: null }], asOf),
    ).toMatchObject({ reason: "future_dates" });
    expect(
      countWorkMonths([{ start: "2020-13", end: null }], asOf),
    ).toMatchObject({ reason: "invalid_dates" });
    expect(
      countWorkMonths([{ start: "2020-12", end: "2020-11" }], asOf),
    ).toMatchObject({ reason: "invalid_dates" });
  });
  it("does not count internships or academic dates as employment", () => {
    const result = suggestResumeFacts(
      "경력사항\n전략기획 담당 2010.01~2018.02\n인턴 2009.01~2009.03\n학력 사항\n2000.03~2005.02",
    );
    expect(result.roles).toEqual([
      {
        role: "IT 사업·전략기획",
        codes: ["2", "3"],
        basis: "이력서 직무 표현 일치",
      },
    ]);
    expect(result.periods).toEqual([{ start: "2010-01", end: "2018-02" }]);
    expect(result.uncertainPeriods).toEqual([
      { start: "2000-03", end: "2005-02" },
    ]);
  });
  it("reads two-digit end months and does not accept an invalid month prefix", () => {
    const result = suggestResumeFacts(
      "경력 사항\n기획 업무 2020.01~2021.10\n기술영업 업무 2022.1~2023.12\n기획 업무 2023.1~2024.13",
    );
    expect(result.periods).toEqual([
      { start: "2020-01", end: "2021-10" },
      { start: "2022-01", end: "2023-12" },
    ]);
  });
  it("sends only preset labels, skills and durations and validates the Hasa indexes", () => {
    const facts = suggestResumeFacts(
      "PRIVATE USER foo@example.test\n경력사항\n전략기획 2010.01~2018.02\n학력\n2000.03~2005.02",
    );
    const payload = buildHasaFacts(facts, asOf);
    expect(JSON.stringify(payload)).not.toMatch(/PRIVATE|foo@|2010-01/);
    expect(
      validateHasaSelection({ roleIndex: 0, periodIndexes: [0] }, payload),
    ).toEqual({ roleIndex: 0, periodIndexes: [0] });
    for (const raw of [
      { roleIndex: 99, periodIndexes: [] },
      { roleIndex: 0, periodIndexes: [1] },
      { roleIndex: null, periodIndexes: [0, 0] },
      { roleIndex: null, periodIndexes: [], salary: 1 },
    ]) {
      expect(() => validateHasaSelection(raw, payload)).toThrow();
    }
  });
});
