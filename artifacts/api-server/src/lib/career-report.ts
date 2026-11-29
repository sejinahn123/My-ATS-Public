import { z } from "zod";
import {
  countWorkMonths,
  type SalarySelection,
  type suggestResumeFacts,
} from "./salary-statistics";
import type { matchNcs } from "./ncs-competencies";
import type { EvidenceLocation } from "@workspace/db";

type Facts = ReturnType<typeof suggestResumeFacts>;
type Ncs = ReturnType<typeof matchNcs>;
export type ResumeQuote = {
  line: number;
  start: number;
  end: number;
  quote: string;
};
export type ReportEvidence = {
  segmentId: string;
  projectId: number;
  fileId: string;
  originalName: string;
  sha256: string;
  ordinal: number;
  start: number;
  quote: string;
  location: EvidenceLocation;
  resume: ResumeQuote;
};
type Priority = "urgent" | "improve" | "note";
type Kind =
  | "invalid_dates"
  | "overlap"
  | "changed_dates"
  | "uncertain_dates"
  | "planning_scope"
  | "presales_case"
  | "delivery_scope"
  | "responsibility"
  | "impact"
  | "vague"
  | "repeated"
  | "target_link";
type Finding = {
  kind: Kind;
  title: string;
  priority: Priority;
  fact: string;
  why: string;
  actions: readonly [string, string];
  needed: string;
  question: string;
  intent: string;
  deliverable: string;
};
export type CareerFinding = Finding & {
  id: Kind;
  sources: ResumeQuote[];
  focus: 0 | 1;
  reviewed: boolean;
};
const sensitive =
  /@|(?:\d{2,4}[-.) ]\d{3,4}[- ]\d{4})|(?:\d{6}\s*-\s*\d{7})|주소|거주지|연락처|생년월일|주민등록|가족관계|병역|결혼|혼인|성별|사진|출생|\bpassword\b|api[ _-]?key|비밀번호|https?:\/\//iu;
const action =
  /담당|수행|주도|설계|개발|기획|분석|작성|구축|검토|운영|제안|수립|구현|개선/u;
const achievement =
  /(?:\d+(?:[.,]\d+)?\s*(?:%|퍼센트|건|시간|분|초|명|배|억원|만원)|산출물|결과물|보고서|제안서|배포|출시|검증 결과|실험 결과|개선 결과|평가 결과)/u;
const concrete =
  /(?:요구사항|비교 실험|검증|테스트|성능|설계|프로토타입|인터뷰|조사|기획안|운영|보고서|데이터|아키텍처)/u;
const vague =
  /탁월한|뛰어난|우수한|다양한 경험|성공적으로|성실하게|최고의|크게 기여|풍부한 경험|성공적인/u;
const ranksOnly = /(?:실장|수석|팀장|차장|과장|대리|부장|책임|담당자|인턴)/u;
const taskContext =
  /프로젝트|과제|업무|경력|기획|영업|회사|개발|실험|평가|서비스/u;
const normalize = (text: string) =>
  text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const maxRead = 80_000;

export function reportLines(text: string): ResumeQuote[] {
  return Array.from(
    text.slice(0, maxRead).matchAll(/[^\n]*(?:\n|$)/gu),
  ).flatMap((match, index) => {
    const quote = match[0].trim();
    if (quote.length < 8 || quote.length > 360 || sensitive.test(quote))
      return [];
    const start = match.index + match[0].indexOf(quote);
    if (start + quote.length >= maxRead && text.length > maxRead) return [];
    return [{ quote, start, end: start + quote.length, line: index + 1 }];
  });
}

const rubric = {
  invalid_dates: {
    title: "근무 시작일과 종료일 대조",
    priority: "urgent",
    fact: "날짜의 순서 또는 산정 가능 범위를 확인해야 하는 근무 기간이 있습니다.",
    why: "날짜가 확정돼야 근무 기간과 경력 구간을 계산할 수 있습니다.",
    actions: [
      "원본 표의 시작월과 종료월을 경력증명서와 대조하세요.",
      "재직 중이라면 종료월 입력 대신 재직 중으로 표시하세요.",
    ],
    needed: "근무 시작·종료월을 확인할 기록",
    question: "이 근무 기록의 시작월과 종료월을 각각 어떻게 확인할 수 있나요?",
    intent: "근무 시점을 정확히 파악하려는 질문입니다.",
    deliverable: "원본과 확인한 근무월 대조표",
  },
  overlap: {
    title: "겹치는 근무 기간 설명",
    priority: "urgent",
    fact: "근무 기간 일부가 겹쳐 기재되어 있습니다.",
    why: "이직, 겸직, 프로젝트 파견 등 맥락에 따라 같은 기간을 다르게 해석할 수 있습니다.",
    actions: [
      "두 기간이 겹친 달과 각 근무 형태를 표로 정리하세요.",
      "경력증명서와 대조해 종료월·시작월을 점검하고 중복 사유를 한 줄로 적으세요.",
    ],
    needed: "겹친 기간의 근무 형태와 증빙",
    question:
      "두 근무 기간이 겹치는 동안 각각 어떤 형태로 근무했고, 맡은 책임은 어떻게 나뉘었나요?",
    intent: "겹치는 기간과 각 역할의 경계를 이해하려는 질문입니다.",
    deliverable: "겹친 근무월과 역할 정리표",
  },
  changed_dates: {
    title: "이력서와 확인한 종료월 대조",
    priority: "urgent",
    fact: "같은 시작월에 대해 이력서와 저장한 종료월이 다릅니다.",
    why: "수정한 날짜가 맞는지 확인하면 제출 서류와 연봉 산정에 사용하는 경력을 맞출 수 있습니다.",
    actions: [
      "이력서 표기와 저장된 근무월을 경력증명서와 대조하세요.",
      "종료월이 달라진 이유를 확인하고 실제 근무월을 한 곳에 정리하세요.",
    ],
    needed: "실제 종료월을 확인할 기록",
    question:
      "이 근무 항목의 실제 종료월은 언제이고, 어느 기록으로 확인할 수 있나요?",
    intent: "문서마다 다르게 기재된 날짜를 명확히 하려는 질문입니다.",
    deliverable: "이력서와 확인한 근무월 대조표",
  },
  uncertain_dates: {
    title: "근무에 포함할 기간 확인",
    priority: "note",
    fact: "표시된 날짜가 실제 근무 기간인지 원문에서 분명히 구분되지 않습니다.",
    why: "학업이나 프로젝트 기간을 따로 표시하면 경력의 범위를 쉽게 확인할 수 있습니다.",
    actions: [
      "기간 옆에 재직·학업·프로젝트 등 해당 유형을 적으세요.",
      "근무 기록인 경우 회사와 맡은 역할을 기간 옆에 함께 적으세요.",
    ],
    needed: "날짜의 용도와 포함 여부",
    question: "이 기간은 근무, 프로젝트, 학업 중 어떤 경험에 해당하나요?",
    intent: "경력과 활동 기간을 구분하려는 질문입니다.",
    deliverable: "근무·학업·프로젝트 기간 목록",
  },
  planning_scope: {
    title: "전략기획에서 내린 판단 구체화",
    priority: "improve",
    fact: "근무 이력에 전략·기획 역할이 표시되어 있습니다.",
    why: "직함과 기간으로는 검토한 사업 대안이나 결정에 기여한 범위를 알기 어렵습니다.",
    actions: [
      "이 기간의 사업기획 사례 하나를 골라 당시 대안과 선택 기준, 본인의 제안·결정 범위를 구분하세요.",
      "공개할 수 있는 기획안에서 당시 판단 기준과 후속 실행을 확인할 수 있는 부분을 골라 설명하세요.",
    ],
    needed: "대표 기획안, 검토 기준, 본인과 승인권자의 역할",
    question:
      "이 전략기획 역할에서 어떤 대안을 비교했고, 무엇을 직접 제안하거나 결정했나요?",
    intent: "직책과 실제 사업 판단의 범위를 구분하려는 질문입니다.",
    deliverable: "전략기획 사례의 대안·판단·책임 정리표",
  },
  presales_case: {
    title: "기술영업과 프리세일즈의 담당 단계 설명",
    priority: "improve",
    fact: "이력서에 기술영업과 연결되는 업무 표현이 있습니다.",
    why: "역할 이름만으로는 고객 요구 파악, 제안·시연, 계약 중 어느 단계에 참여했는지 알기 어렵습니다.",
    actions: [
      "해당 근무에서 다룬 고객 요구 하나를 골라 요구 확인부터 기술 제안까지 직접 맡은 구간을 표시하세요.",
      "실제로 참여했다면 공개 가능한 시연·제안 자료에서 본인이 준비한 부분과 고객 반응을 구분해 기록하세요.",
    ],
    needed: "공개 가능한 요구사항·제안·시연 기록과 실제 참여 단계",
    question:
      "이 기술영업 경험에서 고객의 요구를 어떻게 파악했고, 기술 검토나 제안 중 어디를 맡았나요?",
    intent: "고객 대응과 기술 검토에서 본인이 한 일을 확인하려는 질문입니다.",
    deliverable: "고객 요구에서 제안까지의 참여 단계와 담당 범위",
  },
  delivery_scope: {
    title: "프로젝트에서 맡은 범위와 결과 확인",
    priority: "improve",
    fact: "근무 이력에 프로젝트 또는 사업의 실행·관리 역할이 표시되어 있습니다.",
    why: "프로젝트 이름이나 소속으로는 관리 범위와 팀 결과에 대한 본인 기여를 구분하기 어렵습니다.",
    actions: [
      "이 항목의 프로젝트에서 직접 맡은 일정·변경 사항 중 하나와 인수 또는 검토 근거를 연결하세요.",
      "진행 중 달라진 요구 한 가지와 당시 처리 방법을 정리하고, 팀 산출물과 개인 기여를 구분하세요.",
    ],
    needed: "본인이 관리한 범위, 변경 기록, 결과 확인 또는 인수 자료",
    question:
      "이 프로젝트에서 어떤 범위를 관리했고, 계획 변경과 결과 확인을 어떻게 진행했나요?",
    intent: "실행 책임과 확인 가능한 결과를 구분하려는 질문입니다.",
    deliverable: "프로젝트 책임·변경·결과 확인 사례",
  },
  responsibility: {
    title: "직함에 실제 책임 덧붙이기",
    priority: "improve",
    fact: "직함과 근무 기간이 기재되어 있습니다.",
    why: "이 근무 항목에서 직함만으로 담당 범위나 의사결정 역할을 알기 어렵습니다.",
    actions: [
      "이 기간의 대표 사례를 골라 본인이 결정한 일과 팀의 역할을 구분하세요.",
      "주요 업무와 승인·협업 범위를 실제 결과물과 함께 정리하세요.",
    ],
    needed: "본인의 담당 범위, 의사결정 한 가지, 공유 가능한 산출물",
    question:
      "이 직함으로 맡았던 대표 업무에서 본인이 결정하거나 실행한 부분을 설명해 주세요.",
    intent: "직함 뒤의 실제 책임과 기여 범위를 확인하려는 질문입니다.",
    deliverable: "해당 근무의 역할·결정·결과 사례",
  },
  impact: {
    title: "업무 결과를 확인할 단서 추가",
    priority: "improve",
    fact: "업무나 프로젝트의 담당 분야가 기재되어 있습니다.",
    why: "인용한 항목에서 업무를 어떻게 마쳤고 결과를 어떻게 확인했는지 읽기 어렵습니다.",
    actions: [
      "이 항목에서 직접 맡은 일과 확인 가능한 산출물 또는 검토 결과를 같은 항목에 적으세요.",
      "측정 기록이 있다면 비교 기준과 기간을 함께 적고, 없다면 확인 가능한 결과물과 검토 기준을 남기세요.",
    ],
    needed: "해당 업무의 산출물, 검토 기록 또는 측정 기준",
    question:
      "이 업무에서 맡은 작업은 어떤 결과물로 이어졌고, 그 결과를 어떻게 확인했나요?",
    intent: "성과를 확인한 방법과 본인의 기여를 함께 파악하려는 질문입니다.",
    deliverable: "작업·산출물·확인 기준이 담긴 사례",
  },
  vague: {
    title: "자기평가 표현을 실제 행동으로 구체화",
    priority: "improve",
    fact: "업무에 대한 평가 표현이 기재되어 있습니다.",
    why: "인용한 부분의 평가 표현만으로는 맡은 행동과 결과를 파악하기 어렵습니다.",
    actions: [
      "평가 표현 옆에 실제 사용한 방법과 확인할 수 있는 결과를 연결하세요.",
      "평가 형용사를 줄이고, 문제와 본인의 행동, 관찰한 변화를 순서대로 적으세요.",
    ],
    needed: "해당 평가를 설명할 수행 사례",
    question:
      "이 표현의 근거가 되는 한 사례에서 어떤 문제를 어떤 방법으로 다뤘나요?",
    intent: "자기평가를 실제 행동과 연결해 이해하려는 질문입니다.",
    deliverable: "자기평가 문구를 구체화한 담당 업무 설명",
  },
  repeated: {
    title: "같은 업무 설명 합치기",
    priority: "note",
    fact: "같은 업무 문구가 다른 위치에 반복됩니다.",
    why: "중복된 설명이 각각 별개의 활동처럼 읽힐 수 있습니다.",
    actions: [
      "같은 경험이면 한 항목으로 합치고 그 자리에서 역할과 결과를 보여주세요.",
      "다른 경험이면 각 항목에 사용한 방법이나 산출물의 차이를 표시하세요.",
    ],
    needed: "두 항목이 가리키는 실제 업무의 관계",
    question:
      "이 두 설명이 같은 경험을 가리키나요? 별개라면 어떤 차이가 있나요?",
    intent: "이력을 중복 계산하지 않고 각 경험의 범위를 확인하려는 질문입니다.",
    deliverable: "중복을 정리한 경험 목록",
  },
  target_link: {
    title: "목표 직무와 연결되는 사례 보완",
    priority: "improve",
    fact: "목표 직무 관련 업무 표현이 있으나 담당 행동의 단서는 제한적입니다.",
    why: "업무명이 일치해도 실제로 맡은 일과 지원 직무의 관계는 별도 설명이 필요합니다.",
    actions: [
      "인용한 경험에서 지원 직무에 이어지는 판단이나 행동 한 가지와 결과물을 골라 제시하세요.",
      "이 경험을 지원 직무에서 어떻게 활용할지 원래의 업무 범위와 함께 설명하세요.",
    ],
    needed: "지원 직무의 실제 요구사항과 본인 담당 범위",
    question:
      "이 경험에서 직접 맡은 일 중 지원 직무에 가장 잘 연결되는 부분은 무엇인가요?",
    intent: "경험과 지원 역할의 연결을 구체적으로 확인하려는 질문입니다.",
    deliverable: "목표 직무와 수행 사례 대응표",
  },
} as const satisfies Record<Kind, Omit<Finding, "kind">>;

export function makeCareerDiagnosis(
  text: string,
  facts: Facts,
  selected: SalarySelection | null,
  ncs: Ncs,
  asOf: string,
  linkedEvidence: readonly ReportEvidence[] = [],
) {
  const lines = reportLines(text);
  // Employment citations are recovered by exact source line, never synthesized.
  const employment = facts.employment.flatMap((item) => {
    const source = lines.find(
      (line) => line.line === item.line && line.quote === item.quote.trim(),
    );
    return source ? [{ period: item.period, source }] : [];
  });
  const samePeriod = (
    a: Facts["periods"][number],
    b: Facts["periods"][number],
  ) => a.start === b.start && a.end === b.end;
  const active = selected
    ? employment.filter((item) =>
        selected.periods.some((period) => samePeriod(period, item.period)),
      )
    : employment;
  const chosen = selected?.periods ?? facts.periods;
  const months = countWorkMonths(chosen, asOf);
  const issues: CareerFinding[] = [];
  const add = (kind: Kind, sources: ResumeQuote[]) => {
    if (!sources.length) return;
    const work =
      kind === "impact"
        ? sources[0].quote
            .match(
              /^([^.!?;|]{6,52}?)(?:을|를)?\s+(?:담당|수행|주도)(?:했|하였)/u,
            )?.[1]
            ?.trim()
        : null;
    const rank =
      kind === "responsibility" ? sources[0].quote.match(ranksOnly)?.[0] : null;
    const question = work
      ? `‘${work}’에서 직접 맡은 범위는 어디까지였고 결과를 어떻게 확인했나요?`
      : rank
        ? `이력서에 ${rank} 직급으로 기재한 기간의 대표 업무에서 직접 결정하거나 실행한 부분은 무엇인가요?`
        : rubric[kind].question;
    issues.push({
      ...rubric[kind],
      id: kind,
      kind,
      question,
      sources,
      focus: 0,
      reviewed: false,
    });
  };
  const invalid = active.find(
    (item) => !countWorkMonths([item.period], asOf).ok,
  );
  if (invalid) add("invalid_dates", [invalid.source]);
  const overlap = active.flatMap((first, i) =>
    active
      .slice(i + 1)
      .flatMap((second) =>
        first.period.start <= (second.period.end ?? asOf) &&
        second.period.start <= (first.period.end ?? asOf) &&
        countWorkMonths([first.period, second.period], asOf).ok &&
        first.source.start !== second.source.start
          ? [[first.source, second.source]]
          : [],
      ),
  )[0];
  if (overlap) add("overlap", overlap);
  const changed = selected?.periods.flatMap((period) => {
    const records = employment.filter(
      (record) => record.period.start === period.start,
    );
    return records.length === 1 &&
      !samePeriod(period, records[0].period) &&
      !overlap?.some((source) => source.start === records[0].source.start)
      ? [records[0].source]
      : [];
  })[0];
  if (changed) add("changed_dates", [changed]);

  const businessContexts = [
    {
      kind: "planning_scope",
      pattern: /전략\s*기획|사업\s*기획|사업\s*전략|전략\s*담당/u,
    },
    {
      kind: "presales_case",
      pattern:
        /프리\s*세일(?:즈|스)?|pre[\s-]*sales|(?:기술|솔루션)\s*영업|기술\s*제안|솔루션\s*(?:제안|컨설팅)/iu,
    },
    {
      kind: "delivery_scope",
      pattern: /프로젝트|사업\s*관리|사업\s*추진|(?:^|\s)PM(?:\s|$)/u,
    },
  ] as const;
  const usedWorkRows = new Set<number>();
  for (const { kind, pattern } of businessContexts) {
    const origin = employment.find(
      (item) =>
        !usedWorkRows.has(item.source.start) && pattern.test(item.source.quote),
    );
    const source =
      origin?.source ??
      (kind === "presales_case"
        ? lines.find(
            (line) =>
              !usedWorkRows.has(line.start) &&
              pattern.test(line.quote) &&
              !/희망|지원\s*직무|교육|자격|관심|수행하지/u.test(line.quote),
          )
        : undefined);
    if (!source) continue;
    usedWorkRows.add(source.start);
    add(kind, [source]);
  }
  const roleRecord = [...employment]
    .reverse()
    .sort((a, b) => b.period.start.localeCompare(a.period.start))
    .find(
      (item) =>
        !usedWorkRows.has(item.source.start) &&
        ranksOnly.test(item.source.quote) &&
        !achievement.test(item.source.quote) &&
        !concrete.test(item.source.quote),
    );
  if (roleRecord) add("responsibility", [roleRecord.source]);
  const hasResultNearby = (line: ResumeQuote) =>
    lines.some(
      (other) =>
        other.line === line.line + 1 &&
        achievement.test(other.quote) &&
        !/\d{4}[.-]\d{2}/u.test(other.quote),
    );
  const meaningful = lines.filter(
    (line) =>
      line.quote.length >= 12 &&
      action.test(line.quote) &&
      taskContext.test(line.quote) &&
      !employment.some((item) => item.source.line === line.line) &&
      !/희망|예정|미경험|관심|수행하지|수행한 적 없/u.test(line.quote),
  );
  const impactCandidates = meaningful.filter(
    (line) =>
      !usedWorkRows.has(line.start) &&
      !achievement.test(line.quote) &&
      !vague.test(line.quote) &&
      !hasResultNearby(line),
  );
  const impact =
    impactCandidates.find((line) =>
      linkedEvidence.some((evidence) => evidence.resume.start === line.start),
    ) ?? impactCandidates[0];
  const otherCareerTask = employment.find(
    ({ source }) =>
      source.start !== roleRecord?.source.start &&
      !usedWorkRows.has(source.start) &&
      action.test(source.quote) &&
      taskContext.test(source.quote) &&
      !achievement.test(source.quote),
  )?.source;
  if (impact || otherCareerTask) add("impact", [impact ?? otherCareerTask!]);
  const unclear = lines.find(
    (line) =>
      !hasResultNearby(line) &&
      vague.test(line.quote) &&
      taskContext.test(line.quote) &&
      !achievement.test(line.quote),
  );
  if (unclear) add("vague", [unclear]);
  const related = ncs.units.find(
    (unit) =>
      !!selected?.targetRole &&
      unit.status === "related" &&
      unit.evidence &&
      !issues.some((item) =>
        item.sources.some((source) => source.line === unit.evidence?.line),
      ) &&
      lines.some(
        (line) =>
          line.start === unit.evidence?.start &&
          line.end === unit.evidence?.end,
      ),
  );
  if (related?.evidence) add("target_link", [related.evidence]);
  const repeated = meaningful.find((line, i) =>
    meaningful
      .slice(0, i)
      .some((other) => normalize(other.quote) === normalize(line.quote)),
  );
  if (
    repeated &&
    !issues.some((item) =>
      item.sources.some(
        (source) => normalize(source.quote) === normalize(repeated.quote),
      ),
    )
  ) {
    add("repeated", [
      meaningful.find(
        (line) => normalize(line.quote) === normalize(repeated.quote),
      )!,
      repeated,
    ]);
  }

  const ambiguous = facts.uncertainPeriods.find(
    (item) => !chosen.some((period) => samePeriod(period, item)),
  );
  const ambiguity =
    ambiguous &&
    lines.find(
      (line) =>
        normalize(line.quote).includes(normalize(ambiguous.start)) &&
        (!ambiguous.end ||
          normalize(line.quote).includes(normalize(ambiguous.end))) &&
        !/학력|대학|학과|졸업|교육|입학/u.test(line.quote) &&
        !issues.some((item) =>
          item.sources.some((source) => source.line === line.line),
        ),
    );
  if (ambiguity) add("uncertain_dates", [ambiguity]);

  const roleSource = employment.find((item) =>
    samePeriod(item.period, facts.recent?.period ?? { start: "", end: null }),
  )?.source;
  const roleDescription =
    /(?:IT\s*)?(?:사업|전략|서비스|정보기술)\s*기획|(?:기술|솔루션)\s*영업|프리세일즈|프로젝트\s*관리/u;
  const careerStrengths = employment
    .flatMap(({ source }) => {
      const role = source.quote.match(roleDescription)?.[0];
      return role
        ? [{ label: `${role} 분야와 근무 기간을 함께 제시한 경력`, source }]
        : [];
    })
    .filter(
      (item, index, all) =>
        all.findIndex((other) => other.label === item.label) === index,
    );
  const strengths = [
    ...ncs.units.flatMap((unit) =>
      unit.status === "direct" &&
      unit.evidence &&
      lines.some(
        (line) =>
          line.start === unit.evidence?.start &&
          line.end === unit.evidence?.end,
      )
        ? [{ label: unit.unit, source: unit.evidence }]
        : [],
    ),
    ...meaningful
      .filter(
        (line) => concrete.test(line.quote) || achievement.test(line.quote),
      )
      .map((source) => ({
        label: achievement.test(source.quote)
          ? "업무와 결과를 함께 기재한 경험"
          : "수행 방법을 설명한 경험",
        source,
      })),
    ...careerStrengths,
    ...(roleSource && (facts.recent?.ranks.length ?? 0) > 0
      ? [
          {
            label: "최근 직급과 근무 기간을 함께 명시한 경력",
            source: roleSource,
          },
        ]
      : []),
  ]
    .filter(
      (item, i, items) =>
        items.findIndex((other) => other.source.start === item.source.start) ===
        i,
    )
    .slice(0, 4);
  const focusEvidence = facts.roleEvidence.flatMap(({ role, lines: hits }) => {
    const source = lines.find((item) => hits.includes(item.line));
    if (!source) return [];
    const label =
      role === "IT 사업·전략기획" &&
      !/\bIT\b|정보기술|정보화|전산|디지털/u.test(text)
        ? "사업·전략기획"
        : role;
    return [{ label, source }];
  });
  return {
    focusRoles: focusEvidence.map((item) => item.label),
    focusEvidence,
    recentRanks: facts.recent?.ranks ?? [],
    recentSource: roleSource ?? null,
    months:
      months.ok && (chosen.length || selected?.entryLevel)
        ? months.months
        : null,
    overlapMonths: months.ok ? months.overlapMonths : null,
    chosenPeriods: chosen,
    periodsConfirmed: !!selected,
    strengths,
    findings: issues.slice(0, 5),
    limited: text.length > maxRead || lines.length < 2,
  };
}

export type CareerDiagnosis = ReturnType<typeof makeCareerDiagnosis>;
export type CareerReport = {
  version: number;
  contentKey: string;
  key: string;
  context: string;
  createdAt: string;
  target: string | null;
  projectIds: number[];
  evidence: ReportEvidence[];
  diagnosis: CareerDiagnosis;
  method: "document" | "hasa";
  review?: ReportReview;
};
const reviewSchema = z
  .object({
    priorities: z
      .array(
        z
          .object({
            id: z.string().max(32),
            focus: z.union([z.literal(0), z.literal(1)]),
          })
          .strict(),
      )
      .min(1)
      .max(5),
  })
  .strict();
export type ReportReview = z.infer<typeof reviewSchema>;
export function validateReportReview(
  value: unknown,
  findings: readonly CareerFinding[],
) {
  const parsed = reviewSchema.parse(value);
  const valid = new Set(findings.map((item) => item.id as string));
  if (
    parsed.priorities.length !== valid.size ||
    parsed.priorities.some((item) => !valid.delete(item.id))
  ) {
    throw new Error("Unknown, missing or duplicate finding");
  }
  return parsed;
}

export function applyReportReview(
  diagnosis: CareerDiagnosis,
  review: ReportReview,
): CareerDiagnosis {
  const byId = new Map(
    diagnosis.findings.map((item) => [item.id as string, item]),
  );
  const severity = { urgent: 0, improve: 1, note: 2 };
  return {
    ...diagnosis,
    findings: review.priorities
      .map(({ id, focus }) => ({ ...byId.get(id)!, focus, reviewed: true }))
      .sort((a, b) => severity[a.priority] - severity[b.priority]),
  };
}
