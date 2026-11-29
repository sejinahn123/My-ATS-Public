import { z } from "zod";
import type { CareerFinding } from "./career-report";
import type { matchNcs } from "./ncs-competencies";

export const roadmapInput = z
  .object({
    targetRole: z.string().trim().min(1).max(120),
    stage: z.enum(["student", "graduating", "graduate", "experienced"]),
    grade: z.number().int().min(1).max(10).nullable(),
    relatedMonths: z.number().int().min(0).max(1200),
    weeklyMinutes: z.number().int().min(15).max(2400).multipleOf(15),
    goal: z.enum(["first_job", "job_change", "career_switch", "career_growth"]),
  })
  .strict()
  .refine(
    (input) =>
      input.grade === null ||
      input.stage === "student" ||
      input.stage === "graduating",
  );
export type RoadmapInput = z.infer<typeof roadmapInput>;
type NcsResult = ReturnType<typeof matchNcs>;
type NcsUnit = Extract<NcsResult, { status: "matched" }>["units"][number];

const focus = {
  student: [
    [
      "전공 경험 점검",
      "수업 과제에서 본인 역할과 결과를 분리해 기록",
      "전공 과제 근거 목록",
    ],
    [
      "기초 업무 실습",
      "작은 전공 과제로 대상 업무의 절차를 실습",
      "입력·절차·결과를 담은 실습 기록",
    ],
    ["과제 개선", "실제 전공 과제의 개선 전후를 비교", "개선 전후 비교 기록"],
    [
      "포트폴리오 초안",
      "개인 기여와 한계를 설명하는 사례를 구성",
      "포트폴리오 사례 초안",
    ],
  ],
  graduating: [
    [
      "졸업 프로젝트 정리",
      "졸업작품의 문제·본인 기여·결과를 분리",
      "졸업 프로젝트 사례",
    ],
    [
      "직무 증빙 보완",
      "제출 가능한 결과물을 실행 방법과 함께 정리",
      "검토 가능한 결과물",
    ],
    [
      "지원 문서 연결",
      "지원 직무 기준에 맞게 검증된 경험을 배열",
      "직무별 지원 문서 초안",
    ],
    [
      "설명 연습",
      "졸업과제의 선택 이유와 한계를 말로 설명",
      "질문별 답변 메모",
    ],
  ],
  graduate: [
    [
      "지원 경험 점검",
      "목표 직무에 제시할 프로젝트와 근거를 대조",
      "경험·증빙 대조표",
    ],
    [
      "포트폴리오 보완",
      "기존 결과물에서 확인 가능한 작업을 재현",
      "재현 절차와 결과물",
    ],
    [
      "지원 전략 선택",
      "실제로 확보한 채용공고의 요구사항을 비교",
      "공고 요건과 경험 대응표",
    ],
    [
      "경험 서술 다듬기",
      "역할·수행 방법·결과를 순서대로 설명",
      "지원 문서 수정본",
    ],
  ],
  experienced: [
    [
      "경력과 책임 정리",
      "최근 업무의 의사결정과 본인 책임을 구분",
      "경력기술서 역할·책임 표",
    ],
    [
      "업무 성과 검증",
      "공개 가능한 기록과 성과의 산출 근거를 대조",
      "검증 가능한 성과 기록",
    ],
    [
      "전문성 사례 구성",
      "어려운 업무에서 대안과 결정 이유를 사례로 정리",
      "전문성 사례와 결정 기록",
    ],
    [
      "이직 면접 대비",
      "협업과 리스크 대응을 실제 수행 사례로 설명",
      "경력직 면접 답변 메모",
    ],
  ],
} as const;

const goalTask = {
  first_job: [
    "첫 지원 점검",
    "실제로 확보한 공고와 제출 문서의 근거를 대조",
    "지원 전 확인표",
  ],
  job_change: [
    "이직 요건 대조",
    "현 직무와 목표 직무의 책임 차이를 검토",
    "이직 요건 비교표",
  ],
  career_switch: [
    "전환 가능 경험 정리",
    "이전 직무 경험을 목표 직무의 활동과 연결",
    "직무 전환 근거표",
  ],
  career_growth: [
    "성장 목표 구체화",
    "현재 역할에서 맡을 수 있는 다음 업무 범위를 정리",
    "업무 확장 계획",
  ],
} as const;

export const roadmapReview = z
  .object({
    unitIndexes: z.array(z.number().int().nonnegative()).max(12),
    activityOrder: z.array(z.number().int().min(0).max(2)).length(3),
  })
  .strict();
export type RoadmapReview = z.infer<typeof roadmapReview>;
export function validateRoadmapReview(value: unknown, candidates: number) {
  const result = roadmapReview.parse(value);
  if (
    new Set(result.unitIndexes).size !== result.unitIndexes.length ||
    result.unitIndexes.some((index) => index >= candidates) ||
    new Set(result.activityOrder).size !== 3
  ) {
    throw new Error("Unknown or duplicate roadmap option");
  }
  return result;
}

export function roadmapUnits(ncs: NcsResult): NcsUnit[] {
  if (ncs.status !== "matched") return [];
  return ncs.units
    .filter((unit) => unit.status === "related" && unit.evidence)
    .slice(0, 12);
}

const gapActivities = [
  [
    "증빙 후보 수집",
    "공개 가능한 기존 문서와 산출물에서 역할이 나타나는 부분을 찾기",
    "증빙 후보 목록",
  ],
  [
    "업무 사례 보완",
    "근거가 부족한 업무의 방법과 판단 기준을 실제 사례로 설명",
    "업무 사례 초안",
  ],
  [
    "산출물 점검",
    "결과물과 주장 사이에 빠진 연결을 검토",
    "검토 메모와 보완본",
  ],
] as const;

export function createRoadmapTasks(
  input: RoadmapInput,
  ncs: NcsResult,
  review?: RoadmapReview,
  findings: CareerFinding[] = [],
) {
  const candidates = roadmapUnits(ncs);
  const priority = review?.unitIndexes.map((index) => candidates[index]) ?? [];
  const units = [...new Set([...priority, ...candidates])];
  const activities = (review?.activityOrder ?? [0, 1, 2]).map(
    (index) => gapActivities[index],
  );
  const stage = input.stage;
  const selectedTemplates = [
    ...focus[stage],
    ...activities,
    goalTask[input.goal],
  ];
  return selectedTemplates.map(([objective, activity, deliverable], index) => {
    const issue = index < 5 ? findings[index] : undefined;
    const linkedUnit =
      issue &&
      units.find(
        (unit) =>
          unit.evidence &&
          issue.sources.some((source) => source.start === unit.evidence?.start),
      );
    const unit = issue
      ? linkedUnit
      : units.length
        ? units[index % units.length]
        : undefined;
    return {
      week: index + 1,
      objective: issue?.title ?? objective,
      activity:
        issue?.actions[issue.focus] ??
        `${activity}. ${unit ? `대상 업무는 ${unit.unit}입니다.` : "확정한 목표 직무의 경험 자료를 대상으로 합니다."}`,
      deliverable: issue?.deliverable ?? deliverable,
      doneWhen: issue
        ? `${issue.deliverable}에 인용한 경험과 확인할 자료를 연결하면 완료입니다.`
        : `${deliverable}에 실제 자료 또는 확인 가능한 기록의 위치와 본인 기여를 적으면 완료입니다.`,
      plannedMinutes: Math.min(
        input.weeklyMinutes,
        index < 2 || index === 7 ? 60 : 90,
      ),
      completed: false,
      source: unit
        ? {
            code: unit.unitCode,
            subcategory: unit.code,
            title: unit.unit,
            row: unit.row ?? null,
            status: unit.status,
            reason: unit.reason,
            evidenceLine: unit.evidence?.line ?? null,
            evidenceQuote: unit.evidence?.quote ?? null,
            dataset: ncs.source,
            url: ncs.sourceUrl,
          }
        : null,
      diagnosis: issue
        ? { id: issue.id, title: issue.title, source: issue.sources[0] }
        : null,
      basis: issue
        ? issue.why
        : unit
          ? `${unit.reason} ${unit.nextEvidence}`
          : "공식 능력단위에서 준비할 근거 항목을 확인하지 못했습니다. 목표 직무의 실제 경험·산출물을 먼저 정리합니다.",
    };
  });
}

export type RoadmapTask = ReturnType<typeof createRoadmapTasks>[number];
export type CareerRoadmap = {
  id: string;
  context: string;
  profileRevision: number;
  createdAt: string;
  editRevision: number;
  reportKey?: string;
  input: RoadmapInput;
  method: "rules" | "hasa_choices";
  tasks: RoadmapTask[];
};
