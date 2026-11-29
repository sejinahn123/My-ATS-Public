import { describe, expect, it } from "vitest";
import {
  applyReportReview,
  makeCareerDiagnosis,
  reportLines,
  validateReportReview,
} from "./career-report";
import { suggestResumeFacts } from "./salary-statistics";
import { matchNcs } from "./ncs-competencies";
import { reportReviewPayload } from "./salary-hasa";
import { createRoadmapTasks } from "./career-roadmap";

const sample = [
  "경력 사항",
  "회사명: Sample Private Co.  전략기획 팀장 2018.07~2022.10",
  "기술영업 업무 2022.09~2023.08",
  "",
  "캠퍼스 행사 신청 서비스 개발을 담당했습니다.",
  "신규사업 기획 업무를 수행했습니다.",
  "뛰어난 프로젝트 경험 연락처 010-0000-0000",
  "주민등록 000000-0000000",
].join("\n");

function diagnose(text = sample) {
  const facts = suggestResumeFacts(text);
  const ncs = matchNcs(text, "경영기획", "02010101");
  return {
    diagnosis: makeCareerDiagnosis(text, facts, null, ncs, "2026-11"),
    ncs,
  };
}

describe("career report grounding", () => {
  it("keeps exact positions, states overlap conservatively and rejects personal lines", () => {
    const { diagnosis } = diagnose();
    expect(diagnosis.overlapMonths).toBe(2);
    const overlap = diagnosis.findings.find((item) => item.id === "overlap")!;
    expect(overlap.sources.map((source) => source.line)).toEqual([2, 3]);
    expect(diagnosis.findings.some((item) => item.id === "impact")).toBe(true);
    expect(reportLines(sample).map((line) => line.line)).not.toContain(7);
    expect(reportLines(sample).map((line) => line.line)).not.toContain(8);
    for (const { quote, line, start, end } of diagnosis.findings.flatMap(
      (item) => item.sources,
    )) {
      expect(sample.slice(start, end)).toBe(quote);
      expect(sample.split("\n")[line - 1].trim()).toBe(quote);
    }
    expect(new Set(diagnosis.findings.map((item) => item.id)).size).toBe(
      diagnosis.findings.length,
    );
    expect(diagnose("짧은 이력서").diagnosis).toMatchObject({
      limited: true,
      findings: [],
      strengths: [],
      months: null,
    });
  });

  it("avoids flagging a complete result and identifies a reversed date", () => {
    const result = diagnose(
      "테스트 자동화 업무를 설계했습니다.\n배포 확인 결과를 보고서로 남겼습니다.",
    ).diagnosis;
    expect(result.findings.some((item) => item.id === "impact")).toBe(false);
    const reversed = diagnose(
      "경력 사항\n사업기획 담당 2024.01~2022.01",
    ).diagnosis;
    expect(reversed.findings[0].id).toBe("invalid_dates");
  });

  it("uses distinct confirmed career rows for strategy, presales and project delivery", () => {
    const fixture = [
      "경력 사항",
      "전략기획실 실장 2017.01~2019.12",
      "솔루션 컨설팅 담당 2020.01~2022.12",
      "프로젝트 운영 팀장 2023.01~2025.12",
    ].join("\n");
    const { diagnosis } = diagnose(fixture);
    const issues = diagnosis.findings.filter((issue) =>
      ["planning_scope", "presales_case", "delivery_scope"].includes(issue.id),
    );
    expect(issues.map((issue) => issue.sources[0].line)).toEqual([2, 3, 4]);
    expect(new Set(issues.map((issue) => issue.deliverable)).size).toBe(3);
    expect(diagnosis.findings).toHaveLength(3);
    const ncs = matchNcs(fixture, "IT 사업·전략기획", "20010101");
    expect(
      ncs.units.find((unit) => unit.unit === "정보기술 전략 기획"),
    ).toMatchObject({
      status: "related",
      evidence: { line: 2, direct: false },
    });
    expect(
      ncs.units.find((unit) => unit.unit.includes("R&D"))?.evidence,
    ).toBeNull();
  });

  it("only permits supplied AI options and keeps all provider requests free of private text", () => {
    const { diagnosis, ncs } = diagnose();
    const payload = JSON.stringify(reportReviewPayload(diagnosis, ncs, false));
    expect(payload).not.toMatch(
      /Sample Private|010-1111|2018\.07|캠퍼스 행사|주민등록/u,
    );
    const priorities = diagnosis.findings.map((item) => ({
      id: item.id,
      focus: 1,
    }));
    const review = validateReportReview({ priorities }, diagnosis.findings);
    const reviewed = applyReportReview(diagnosis, review);
    expect(
      reviewed.findings.every((item) => item.focus === 1 && item.reviewed),
    ).toBe(true);
    expect(
      reviewed.findings.find((item) => item.id === "overlap")?.sources,
    ).toEqual(
      diagnosis.findings.find((item) => item.id === "overlap")?.sources,
    );
    for (const raw of [
      { priorities: [{ id: "fake", focus: 1 }] },
      { priorities: [...priorities.slice(1), priorities[1]] },
      {
        priorities: [{ ...priorities[0], salary: 100 }, ...priorities.slice(1)],
      },
      { priorities, quote: "invented" },
    ])
      expect(() => validateReportReview(raw, diagnosis.findings)).toThrow();
    const tasks = createRoadmapTasks(
      {
        targetRole: "전략기획",
        stage: "experienced",
        grade: null,
        relatedMonths: diagnosis.months ?? 0,
        weeklyMinutes: 30,
        goal: "job_change",
      },
      ncs,
      undefined,
      reviewed.findings,
    );
    expect(tasks[0].diagnosis?.id).toBe("overlap");
    expect(tasks[0].activity).toBe(reviewed.findings[0].actions[1]);
    expect(tasks.every((task) => task.plannedMinutes === 30)).toBe(true);
  });
});
