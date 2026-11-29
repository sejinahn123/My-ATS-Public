import { z } from "zod";
import { readPreparedData } from "./salary-statistics";

const unitSchema = z
  .object({
    code: z.string().regex(/^\d{8}$/),
    label: z.string().min(1),
    unitCode: z.string().regex(/^\d{10}_\d{2}v\d+$/),
    unit: z.string().min(1),
    objective: z.string(),
    hours: z.number().nonnegative().nullable(),
    row: z.number().int().min(2),
    objectiveRow: z.number().int().min(2).nullable(),
    hoursRow: z.number().int().min(2).nullable(),
  })
  .refine((row) => row.unitCode.startsWith(row.code));
const dataSchema = z.object({
  sourceUrl: z.string().url(),
  file: z.string().min(1),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  units: z.array(unitSchema),
});
type Unit = z.infer<typeof unitSchema>;
let cached:
  | {
      sourceUrl: string;
      file: string;
      sha256: string;
      groups: Map<string, Unit[]>;
    }
  | undefined;

function loadNcs() {
  if (cached) return cached;
  const data = dataSchema.parse(readPreparedData("ncs/units.json"));
  const groups = new Map<string, Unit[]>();
  const seen = new Set<string>();
  for (const unit of data.units) {
    if (seen.has(unit.unitCode)) continue;
    seen.add(unit.unitCode);
    const group = groups.get(unit.code) ?? [];
    group.push(unit);
    groups.set(unit.code, group);
  }
  return (cached = {
    sourceUrl: data.sourceUrl,
    file: data.file,
    sha256: data.sha256,
    groups,
  });
}

const normalize = (value: string) =>
  value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");
const aliases = [
  {
    trigger: /it사업|정보기술전략|it전략|it기획/u,
    labels: ["정보기술전략", "경영기획"],
  },
  {
    trigger: /전략기획|사업기획|사업개발|사업전략|경영기획/u,
    labels: ["경영기획", "정보기술전략"],
  },
  {
    trigger: /프리세일즈|presales|기술영업|솔루션제안|제안영업/u,
    labels: ["IT기술영업", "기술영업", "IT기술지원"],
  },
  { trigger: /프로젝트관리|pmo/u, labels: ["프로젝트관리"] },
  {
    trigger: /백엔드개발|프론트엔드개발|소프트웨어개발/u,
    labels: ["응용SW엔지니어링"],
  },
  { trigger: /데이터분석|데이터사이언티스트/u, labels: ["빅데이터분석"] },
];
const action =
  /^(?:을|를)?(?:업무(?:를)?|과제(?:를)?)?(?:했|하였|함(?:$|으로)|(?:담당|주도|완료|수행)(?:했|하였|함))/u;
const negative =
  /희망|예정|계획\s*중|학습\s*중|교육\s*과정|지원\s*요건|미경험|관심|경험\s*(?:이\s*)?없|수행\s*(?:하지|못)|팀원이|동료가|참관/u;
const contact =
  /@|\d{2,4}[-.) ]\d{3,4}[- ]\d{4}|생년월일|가족관계|주소|연락처|병역|혼인|결혼|성별|출생|주민등록/u;
// Reviewed task phrases for the prioritized catalogue groups. Generic skill
// names (e.g. IT, Python, strategy) are never accepted by themselves.
const taskPhrases: Record<string, string[]> = {
  "02010101:신규사업 기획": ["신규 사업 계획 수립", "신사업 기획"],
  "02010101:사업환경 분석": ["사업 환경 조사·분석", "사업 환경 진단"],
  "20010101:정보기술 전략 기획": [
    "IT 전략 기획",
    "IT 전략 수립",
    "정보화 전략 수립",
  ],
  "20010101:정보기술 투자계획 수립": [
    "IT 투자계획 수립",
    "정보화 투자계획 수립",
  ],
  "01010102:프로젝트 일정관리": ["프로젝트 일정 추적", "프로젝트 일정 관리"],
};
// Role or department wording is context only. It never establishes execution.
const roleClues: Record<string, { pattern: RegExp; relation: string }> = {
  "20010101:정보기술 전략 기획": {
    pattern:
      /전략기획(?:실|팀|담당)?|it(?:사업|서비스)기획|정보화전략|사업전략/u,
    relation:
      "전략·사업기획 역할은 정보기술 전략 수립과 연결해 설명할 수 있습니다. 당시 검토한 대안과 결정 범위는 따로 확인해 보세요.",
  },
  "20010101:정보기술 전략 실행관리": {
    pattern: /(?:it|정보화|전략)사업(?:관리|추진)|전략실행관리/u,
    relation:
      "원문의 사업 추진·관리 범위는 전략 실행과 연결됩니다. 일정과 변경 사항을 직접 조정했는지 확인할 자료가 도움이 됩니다.",
  },
  "20010501:사전 기술영업": {
    pattern: /프리세일즈|presales|사전기술영업|솔루션시연/u,
    relation:
      "프리세일즈·시연 경험은 계약 전 기술 검토와 연결됩니다. 고객 요구를 파악한 과정과 직접 맡은 시연·검증을 구분해 보세요.",
  },
  "20010501:기술영업 제안 작업": {
    pattern: /기술제안|솔루션제안|제안서(?:작성|제출|검토)/u,
    relation:
      "제안 관련 기재는 고객 요구를 기술 제안으로 바꾸는 업무와 연결됩니다. 공개 가능한 제안서에서 직접 작성한 부분을 확인해 보세요.",
  },
  "20010501:수주전략수립": {
    pattern: /수주전략|입찰전략|입찰기획/u,
    relation:
      "수주·입찰 전략 표현은 제안 참여 계획과 연결됩니다. 직접 판단한 참여 조건과 역할을 확인해 보세요.",
  },
};
const unavailable = (
  status: "dataset_unavailable" | "no_match" | "invalid_code",
) =>
  ({
    status,
    candidates: [],
    selected: null,
    units: [],
    suggestions: [],
    sourceUrl: null,
    source: null,
    counts: { direct: 0, related: 0, needs_evidence: 0, undetermined: 0 },
  }) as const;

function suggestEvidence(unit: string) {
  if (/분석|평가|측정/u.test(unit))
    return "사용한 입력 자료, 비교 기준, 결과를 해석한 근거를 함께 적어 보세요.";
  if (/기획|전략|계획|수립/u.test(unit))
    return "당시 목표와 검토한 대안, 본인이 정한 실행 기준을 기획안에서 찾아 보세요.";
  if (/설계|구축|구현|개발/u.test(unit))
    return "요구사항과 본인이 맡은 설계 또는 구현 범위를 코드나 설계 문서에 연결해 보세요.";
  if (/운영|관리/u.test(unit))
    return "직접 관리한 대상과 점검 기준, 조치 기록을 기존 업무 기록에서 확인해 보세요.";
  if (/영업|제안|고객/u.test(unit))
    return "고객 요구를 어떻게 확인했고 어떤 제안에 반영했는지 공유 가능한 자료에서 찾아 보세요.";
  return "이 업무를 맡았던 사례와 본인 역할을 확인할 수 있는 문서를 골라 보세요.";
}

export type NcsEvidenceStatus =
  "direct" | "related" | "needs_evidence" | "undetermined";

export function matchNcs(
  resumeText: string,
  targetText = "",
  selectedCode?: string | null,
  search = "",
) {
  let data: ReturnType<typeof loadNcs>;
  try {
    data = loadNcs();
  } catch {
    return unavailable("dataset_unavailable");
  }
  if (selectedCode && !data.groups.has(selectedCode))
    return unavailable("invalid_code");
  const profile = normalize((targetText || resumeText).slice(0, 50_000));
  const searchTerm = normalize(search);
  const aliasLabels = aliases
    .filter((rule) => rule.trigger.test(profile))
    .flatMap((rule) => rule.labels.map(normalize));
  const candidates = [...data.groups]
    .map(([code, units]) => {
      const label = units[0].label,
        normalized = normalize(label);
      const score =
        searchTerm.length >= 2
          ? normalized.includes(searchTerm) || code.startsWith(searchTerm)
            ? 4
            : 0
          : normalized.length >= 4 && profile.includes(normalized)
            ? 3
            : aliasLabels.includes(normalized)
              ? 2
              : 0;
      const order = aliasLabels.indexOf(normalized);
      return {
        code,
        label,
        score,
        order: order === -1 ? aliasLabels.length : order,
      };
    })
    .filter((item) => item.score > 0 || item.code === selectedCode)
    .sort(
      (a, b) =>
        b.score - a.score || a.order - b.order || a.code.localeCompare(b.code),
    );
  if (!candidates.length) return unavailable("no_match");
  const selected =
    candidates.find((item) => item.code === selectedCode) ?? candidates[0];
  const limit = 50_000;
  const slice = resumeText.slice(0, limit);
  const completeLines = slice.match(/[^\n]*\n|[^\n]+$/gu) ?? [];
  const counts = { direct: 0, related: 0, needs_evidence: 0, undetermined: 0 };
  let offset = 0;
  const lines = completeLines.flatMap((original, index) => {
    const quote = original.trim(),
      start = offset + original.indexOf(quote);
    offset += original.length;
    if (
      quote.length < 4 ||
      quote.length > 400 ||
      contact.test(quote) ||
      negative.test(quote) ||
      (resumeText.length > limit &&
        index === completeLines.length - 1 &&
        !original.endsWith("\n"))
    )
      return [];
    return [
      {
        quote,
        start,
        end: start + quote.length,
        line: index + 1,
        normalized: normalize(quote),
      },
    ];
  });
  const incomplete =
    normalize(slice).length < 30 ||
    resumeText.length > limit ||
    /�|\(OCR\s*실패\)/u.test(slice);
  const units = data.groups
    .get(selected.code)!
    .map((unit) => {
      const clue = roleClues[unit.code + ":" + unit.unit];
      const phrases = [
        unit.unit,
        ...(taskPhrases[unit.code + ":" + unit.unit] ?? []),
      ]
        .map((phrase) => ({ phrase, key: normalize(phrase) }))
        .filter((phrase) => phrase.key.length >= 4);
      const matches = lines.flatMap(({ normalized, ...source }) => {
        const match = phrases.find((value) => normalized.includes(value.key));
        if (resumeText.slice(source.start, source.end) !== source.quote)
          return [];
        if (!match) {
          const phrase = clue?.pattern.exec(normalized)?.[0];
          return phrase
            ? [{ ...source, phrase, direct: false, contextual: true }]
            : [];
        }
        const after = normalized.slice(
          normalized.indexOf(match.key) + match.key.length,
        );
        return [
          {
            ...source,
            phrase: match.phrase,
            direct: action.test(after),
            contextual: false,
          },
        ];
      });
      const evidence =
        matches.find((match) => match.direct) ??
        matches.find((match) => !match.contextual) ??
        matches[0] ??
        null;
      const status: NcsEvidenceStatus = evidence?.direct
        ? "direct"
        : evidence
          ? "related"
          : incomplete
            ? "undetermined"
            : "needs_evidence";
      counts[status]++;
      const reason = {
        direct:
          "이력서 추출 텍스트에서 능력단위 업무 표현과 수행 서술이 함께 확인됩니다.",
        related:
          evidence?.contextual && clue
            ? clue.relation
            : `‘${evidence?.phrase ?? unit.unit}’ 표현이 관련되지만, 맡은 책임과 수행 범위는 원문에서 확인하기 어렵습니다.`,
        needs_evidence:
          "검토한 이력서 텍스트에서 이 능력단위의 수행 근거를 찾지 못했습니다.",
        undetermined:
          "텍스트 분량 또는 추출 상태가 제한되어 이 능력단위의 수행 여부를 판단하기 어렵습니다.",
      }[status];
      return {
        ...unit,
        status,
        evidence,
        reason,
        nextEvidence:
          status === "direct"
            ? "실제 산출물에서 담당 범위와 결과를 확인할 수 있는 부분을 연결하세요."
            : status === "undetermined"
              ? "텍스트가 추출되는 이력서 또는 업무를 설명한 문서를 먼저 추가하세요."
              : `${unit.unit} 경험이 있다면, ${suggestEvidence(unit.unit)}`,
      };
    })
    .sort((a, b) => Number(!!b.evidence) - Number(!!a.evidence));
  const suggestions = units
    .filter((unit) => unit.status !== "direct")
    .slice(0, 3)
    .map(
      (unit) =>
        `${unit.unit} 경험이 있다면 맡은 역할·수행 방법·산출물을 정리해 보세요.`,
    );
  return {
    status: "matched" as const,
    candidates: candidates
      .slice(0, 12)
      .map(({ code, label }) => ({ code, label })),
    selected: { code: selected.code, label: selected.label },
    units,
    suggestions,
    sourceUrl: data.sourceUrl,
    source: { file: data.file, sha256: data.sha256 },
    counts,
  };
}
