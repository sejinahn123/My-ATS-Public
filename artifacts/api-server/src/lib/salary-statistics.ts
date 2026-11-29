import { readFileSync } from "node:fs";
import { z } from "zod";

export const month = z.string().regex(/^(19\d{2}|20\d{2})-(0[1-9]|1[0-2])$/);
export const period = z
  .object({ start: month, end: month.nullable() })
  .strict();
export const selection = z
  .object({
    occupationCode: z.string().regex(/^[1-9]$/),
    targetRole: z.string().trim().max(120).optional(),
    periods: z.array(period).max(40),
    entryLevel: z.boolean(),
    ncsCode: z
      .string()
      .regex(/^\d{8}$/)
      .nullable()
      .optional(),
  })
  .strict();
export type WorkPeriod = z.infer<typeof period>;
export type SalarySelection = z.infer<typeof selection>;
const salaryRow = z.object({
  code: z.string().regex(/^[1-9]$/),
  label: z.string(),
  sourceCode: z.string(),
  band: z.number().int().min(1).max(5),
  bandLabel: z.string(),
  monthlyThousandWon: z.number().int().positive().max(100000),
  workerCount: z.number().int().positive(),
  row: z.number().int().min(3),
});
const salaryTable = z.object({
  year: z.literal(2025),
  classification: z.literal("KSCO7"),
  file: z.string(),
  sha256: z.string().regex(/^[a-f\d]{64}$/),
  sourceUrl: z.string().url(),
  rows: z
    .array(salaryRow)
    .min(1)
    .max(45)
    .refine(
      (rows) =>
        new Set(rows.map((r) => r.code + ":" + r.band)).size === rows.length,
    ),
});
export type SalaryTable = z.infer<typeof salaryTable>;
export const wageTableName = "직종·경력년수·성별 임금 및 근로조건";
export const wageFormula = "월임금총액(천원) × 1,000원/천원 × 12개월";

function annualize(cell: SalaryTable["rows"][number]) {
  return { ...cell, annualWon: cell.monthlyThousandWon * 1000 * 12 };
}
type DataFile = "salary/2025.json" | "ncs/units.json";
export function readPreparedData(file: DataFile): unknown {
  // Entry lives in src/lib during tests and in dist in the production bundle.
  const levels = import.meta.url.endsWith(".ts") ? "../../../../" : "../../../";
  return JSON.parse(
    readFileSync(
      new URL(levels + "data/processed/" + file, import.meta.url),
      "utf8",
    ),
  );
}
let cached: SalaryTable | undefined;
export function getSalaryTable() {
  try {
    return (cached ??= salaryTable.parse(readPreparedData("salary/2025.json")));
  } catch {
    return null;
  }
}

function monthIndex(value: string) {
  const [y, m] = value.split("-").map(Number);
  return y * 12 + m - 1;
}
export function referenceMonth(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(date);
  return (
    parts.find((p) => p.type === "year")!.value +
    "-" +
    parts.find((p) => p.type === "month")!.value
  );
}
export function countWorkMonths(
  periods: WorkPeriod[],
  asOf = referenceMonth(),
) {
  const limit = monthIndex(asOf);
  const unique = new Set<number>();
  let counted = 0;
  for (const p of periods) {
    if (!period.safeParse(p).success)
      return { ok: false as const, reason: "invalid_dates" as const };
    const from = monthIndex(p.start),
      to = p.end === null ? limit : monthIndex(p.end);
    if (from > limit || to > limit)
      return { ok: false as const, reason: "future_dates" as const };
    if (from > to)
      return { ok: false as const, reason: "invalid_dates" as const };
    for (let index = from; index <= to; index++) unique.add(index);
    counted += to - from + 1;
  }
  return {
    ok: true as const,
    months: unique.size,
    overlapMonths: counted - unique.size,
  };
}
export function careerBand(months: number) {
  return months < 12
    ? 1
    : months < 36
      ? 2
      : months < 60
        ? 3
        : months < 120
          ? 4
          : 5;
}
export function estimateSalary(
  input: SalarySelection | null,
  table: SalaryTable | null,
  asOf = referenceMonth(),
) {
  if (!table)
    return { status: "unavailable" as const, reason: "dataset_unavailable" };
  if (!input)
    return { status: "unavailable" as const, reason: "confirmation_required" };
  if (input.entryLevel === input.periods.length > 0) {
    return { status: "unavailable" as const, reason: "career_required" };
  }
  const duration = countWorkMonths(input.periods, asOf);
  if (!duration.ok)
    return { status: "unavailable" as const, reason: duration.reason };
  const band = careerBand(duration.months);
  const cell = table.rows.find(
    (row) => row.code === input.occupationCode && row.band === band,
  );
  if (!cell)
    return { status: "unavailable" as const, reason: "occupation_unavailable" };
  return {
    status: "estimated" as const,
    ...duration,
    asOf,
    entryLevel: input.entryLevel,
    cell,
    annualWon: annualize(cell).annualWon,
    comparison: table.rows
      .filter((row) => row.code === cell.code)
      .sort((left, right) => left.band - right.band)
      .map(annualize),
    source: {
      year: table.year,
      classification: table.classification,
      file: table.file,
      sha256: table.sha256,
      url: table.sourceUrl,
      publisher: "고용노동부",
      survey: "고용형태별근로실태조사",
      tableName: wageTableName,
      metric: "월임금총액",
      unit: "천원",
      sex: "전체",
      formula: wageFormula,
      limitation:
        "상용근로자 5인 이상 사업체의 상용근로자를 대상으로 한 직업 대분류 집단 평균입니다. 경력 구간 간 차이로 개인의 미래 임금이나 경력의 인과 효과를 판단할 수 없습니다.",
    },
  };
}

// These are previews over the same official cells as a confirmed estimate.
export function salaryChoices(
  facts: ReturnType<typeof suggestResumeFacts>,
  selected: SalarySelection | null,
  table: SalaryTable | null,
  asOf: string,
) {
  const extracted = countWorkMonths(facts.periods, asOf);
  const proposedCareer =
    extracted.ok && facts.periods.length > 0 ? extracted : null;
  const inputs = selected ?? { entryLevel: false, periods: facts.periods };
  const codes = [...new Set(facts.roles.flatMap((role) => role.codes))].sort();
  const candidates = codes.flatMap((code) => {
    const row = table?.rows.find((cell) => cell.code === code);
    if (!row) return [];
    const estimate = estimateSalary(
      { ...inputs, occupationCode: code },
      table,
      asOf,
    );
    return [
      {
        code,
        label: row.label,
        roles: facts.roles
          .filter((role) => role.codes.includes(code))
          .map((role) => role.role),
        estimate,
      },
    ];
  });
  return { proposedCareer, candidates };
}

const roleRules = [
  {
    role: "IT 사업·전략기획",
    pattern: /(?:IT\s*사업|사업|전략|경영)\s*(?:기획|전략)|사업\s*개발|PMO/iu,
    codes: ["2", "3"],
  },
  {
    role: "기술영업·프리세일즈",
    pattern:
      /프리\s*세일(?:즈|스)?|pre[- ]?sales|기술\s*영업|솔루션\s*(?:제안|컨설팅)/iu,
    codes: ["2", "5"],
  },
  {
    role: "조직·사업 총괄",
    pattern: /사업\s*총괄|조직\s*총괄|본부장|대표이사|사업부장/u,
    codes: ["1"],
  },
  {
    role: "소프트웨어 개발",
    pattern:
      /(?:백엔드|프론트엔드|소프트웨어|웹|앱)\s*(?:개발자|개발\s*담당)|software engineer/iu,
    codes: ["2"],
  },
  {
    role: "데이터 분석",
    pattern: /데이터\s*(?:분석가|분석\s*담당|사이언티스트)|data scientist/iu,
    codes: ["2"],
  },
  {
    role: "일반 사무",
    pattern: /일반\s*사무|사무\s*직원|행정\s*지원/u,
    codes: ["3"],
  },
  { role: "고객 서비스", pattern: /고객\s*상담|고객\s*서비스/u, codes: ["4"] },
];

export function suggestResumeFacts(text: string, jobDescription = "") {
  const normalize = (input: string) =>
    input.normalize("NFKC").replace(/\u00a0/g, " ");
  const lines = normalize(text).split(/\r?\n/u);
  const careerHeading =
    /^(?:[■●◆□#*\s]+)?(?:주요\s*)?(?:경\s*력(?:\s*(?:사항|요약|이력))?|직장\s*경력|work experience|employment)(?:\s|[:：|]|$)/iu;
  const sectionEnd =
    /^(?:[■●◆□#*\s]+)?(?:학\s*력(?:\s*사항)?|교육(?:\s*사항)?|자격(?:증|\s*사항)?|수상(?:\s*사항)?|education|certifications)(?:\s|[:：|]|$)/iu;
  const projectHeading =
    /^(?:[■●◆□#*\s]+)?프로젝트(?:\s*(?:사항|이력|경험|실적))?\s*(?:$|[:：|])/u;
  const range =
    /((?:19|20)\d{2})\s*[./년-]\s*(1[0-2]|0?[1-9])(?!\d)(?:월)?\s*(?:[~～〜–—]|-(?=\s*(?:19|20)\d{2}|\s*현재))\s*(?:((?:19|20)\d{2})\s*[./년-]\s*(1[0-2]|0?[1-9])(?!\d)(?:월)?|현재|재직\s*중|present)/giu;
  const ignored = /학부|대학원|학업|휴학|인턴|교육\s*과정|프로젝트\s*기간/u;
  // Some PDF tables place column headings out of reading order. Treat repeated
  // rows with a date range, a separate duration cell and adjacent cells as candidates.
  const durationCell = /^\d{1,2}\s*(?:년(?:\s*\d{1,2}\s*개월)?|개월)$/u;
  const tableRow = (line: string) => {
    const cells = line.trim().split(/\s{2,}|\t+/u);
    return (
      cells.length >= 4 &&
      cells.some((cell) => durationCell.test(cell)) &&
      !ignored.test(line) &&
      [...line.matchAll(range)].length === 1
    );
  };
  const hasCareerTable = lines.filter(tableRow).length >= 2;
  let inCareer = false;
  let otherSection = false;
  const periods: WorkPeriod[] = [];
  const uncertainPeriods: WorkPeriod[] = [];
  const employment: {
    period: WorkPeriod;
    company: string | null;
    line: number;
    quote: string;
  }[] = [];
  const rolesByPeriod: { period: WorkPeriod; ranks: string[] }[] = [];
  const extractRanks = (line: string) =>
    [
      ...new Set(
        line.match(
          /대표이사|본부장|사업부장|팀장|수석|책임|부장|차장|과장|대리|매니저/gu,
        ) ?? [],
      ),
    ].slice(0, 8);
  const originalLines = text.split(/\r?\n/u);
  for (const [index, line] of lines.entries()) {
    if (careerHeading.test(line)) {
      inCareer = true;
      otherSection = false;
    }
    if (sectionEnd.test(line) || projectHeading.test(line)) {
      inCareer = false;
      otherSection = true;
    }
    if (ignored.test(line)) continue;
    for (const match of line.matchAll(range)) {
      const p = {
        start: match[1] + "-" + match[2].padStart(2, "0"),
        end: match[3] ? match[3] + "-" + match[4].padStart(2, "0") : null,
      };
      if (!period.safeParse(p).success) continue;
      if (inCareer || (!otherSection && hasCareerTable && tableRow(line))) {
        periods.push(p);
        rolesByPeriod.push({ period: p, ranks: extractRanks(line) });
        const original = originalLines[index]?.trim() ?? "";
        const cells = original.split(/\s{2,}|\t+/u);
        const explicitName = original
          .match(
            /(?:회사명|근무처|회사)\s*[:：]\s*([^|;]{1,80}?)(?=\s{2,}|[|;]|$)/u,
          )?.[1]
          ?.trim();
        const dateColumn = cells.findIndex(
          (cell) => [...normalize(cell).matchAll(range)].length > 0,
        );
        const company =
          explicitName ||
          (tableRow(line) && dateColumn === 1 && /\p{L}/u.test(cells[0])
            ? cells[0]
            : null);
        employment.push({
          period: p,
          company: company?.slice(0, 80) ?? null,
          line: index + 1,
          quote: original.length <= 400 ? original : "",
        });
      } else uncertainPeriods.push(p);
    }
  }
  const roleText = normalize(jobDescription || text);
  const roles = roleRules
    .filter((rule) => rule.pattern.test(roleText))
    .map(({ role, codes }) => ({
      role,
      codes,
      basis: jobDescription
        ? "채용공고 직무 표현 일치"
        : "이력서 직무 표현 일치",
    }));
  const roleEvidence = roleRules.flatMap(({ role, pattern }) => {
    const indexes = lines
      .flatMap((line, index) => (pattern.test(line) ? [index + 1] : []))
      .slice(0, 12);
    return indexes.length ? [{ role, lines: indexes }] : [];
  });
  const ranks = extractRanks(normalize(text));
  const recent =
    rolesByPeriod.sort((a, b) =>
      b.period.start.localeCompare(a.period.start),
    )[0] ?? null;
  const technologyTerms = [
    "데이터 분석",
    "SQL",
    "Python",
    "Java",
    "JavaScript",
    "클라우드",
    "프리세일즈",
    "전략기획",
    "사업기획",
    "프로젝트 관리",
    "제안서",
    "요구사항",
  ];
  const skills = technologyTerms.filter((term) =>
    new RegExp(term.replace(/\s+/g, "\\s*"), "iu").test(text),
  );
  const gradeMatch = text.match(
    /(?:대학교|대학|학과|학부|재학)[^\n]{0,35}?([1-6])\s*학년|([1-6])\s*학년\s*(?:재학|졸업\s*예정)/u,
  );
  const stageHint = /졸업\s*예정/u.test(text)
    ? "graduating"
    : /재학\s*(?:중|[1-6])|[1-6]\s*학년\s*재학/u.test(text)
      ? "student"
      : periods.length
        ? "experienced"
        : /졸업(?:\s|$)/u.test(text)
          ? "graduate"
          : null;
  return {
    roles,
    roleEvidence,
    periods: periods.slice(0, 40),
    uncertainPeriods: uncertainPeriods.slice(0, 40),
    ranks,
    skills,
    recent,
    employment: employment.slice(0, 40),
    educationHint: {
      stage: stageHint,
      grade: gradeMatch ? Number(gradeMatch[1] ?? gradeMatch[2]) : null,
    },
  };
}
