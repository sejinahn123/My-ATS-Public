import { useId, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export type WageCell = {
  code: string;
  label: string;
  sourceCode: string;
  band: number;
  bandLabel: string;
  monthlyThousandWon: number;
  workerCount: number;
  row: number;
};
export type WageSource = {
  year: number;
  file: string;
  sha256: string;
  url: string;
  publisher: string;
  survey: string;
  tableName: string;
  metric: string;
  unit: string;
  sex: string;
  formula: string;
  limitation: string;
};
export type WageEstimate = {
  status: "estimated";
  months: number;
  overlapMonths: number;
  annualWon: number;
  asOf: string;
  cell: WageCell;
  source: WageSource;
  comparison: (WageCell & { annualWon: number })[];
};
export type EvidenceStatus =
  "direct" | "related" | "needs_evidence" | "undetermined";
export type NcsResult = {
  status: "matched" | "no_match" | "invalid_code" | "dataset_unavailable";
  selected: { code: string; label: string } | null;
  candidates: { code: string; label: string }[];
  units: {
    unitCode: string;
    unit: string;
    hours: number | null;
    objective: string;
    row?: number;
    objectiveRow?: number | null;
    hoursRow?: number | null;
    status: EvidenceStatus;
    reason: string;
    nextEvidence: string;
    evidence: {
      line: number;
      start: number;
      end: number;
      quote: string;
      phrase: string;
    } | null;
  }[];
  sourceUrl: string | null;
  source: { file: string | null; sha256: string | null } | null;
  counts: Record<EvidenceStatus, number>;
};
const statuses: Record<EvidenceStatus, string> = {
  direct: "직접적인 수행 근거 확인",
  related: "관련 경험은 있으나 구체적인 수행 근거 부족",
  needs_evidence: "추가 증빙 필요",
  undetermined: "판단 불가",
};
const stages = {
  student: "재학생",
  graduating: "졸업예정자",
  graduate: "졸업자",
  experienced: "경력직",
} as const;
type Stage = keyof typeof stages;
const goals = {
  first_job: "첫 취업",
  job_change: "이직",
  career_switch: "직무 전환",
  career_growth: "경력 개발",
} as const;
type Goal = keyof typeof goals;
type RoadmapInput = {
  targetRole: string;
  stage: Stage;
  grade: number | null;
  relatedMonths: number;
  weeklyMinutes: number;
  goal: Goal;
};
type Task = {
  week: number;
  objective: string;
  activity: string;
  deliverable: string;
  doneWhen: string;
  plannedMinutes: number;
  completed: boolean;
  basis: string;
  diagnosis?: {
    id: string;
    title: string;
    source: { line: number; quote: string };
  } | null;
  source: {
    code: string;
    title: string;
    subcategory: string;
    status: EvidenceStatus;
    row: number | null;
    evidenceLine: number | null;
    evidenceQuote?: string | null;
    dataset: NcsResult["source"];
    url: string | null;
  } | null;
};
export type Roadmap = {
  id: string;
  createdAt: string;
  profileRevision: number;
  reportKey?: string;
  editRevision: number;
  input: RoadmapInput;
  method: "rules" | "hasa_choices";
  stale?: boolean;
  tasks: Task[];
};
export type RoadmapSummary = {
  id: string;
  createdAt: string;
  revision: number;
  targetRole: string;
  stale: boolean;
};
export const won = (amount: number) =>
  new Intl.NumberFormat("ko-KR").format(amount);

export function WageEvidence({
  estimate,
  desiredSalary,
}: {
  estimate: WageEstimate;
  desiredSalary: number | null;
}) {
  const { source, cell } = estimate;
  const occupation = cell.label.replace(/\s*\([1-9]\)$/u, "");
  const max = Math.max(1, ...estimate.comparison.map((row) => row.annualWon));
  return (
    <section
      data-testid="wage-result"
      className="space-y-4 rounded-lg border border-blue-200 bg-blue-50/70 p-4 text-sm"
    >
      <h3 className="font-semibold">예상 연봉</h3>
      <p className="text-2xl font-bold">연 {won(estimate.annualWon)}원</p>
      <p>
        {occupation} · {cell.bandLabel} · 확인한 근무 기간 {estimate.months}개월
        {estimate.overlapMonths > 0 &&
          ` (중복 ${estimate.overlapMonths}개월 제외)`}
      </p>
      <p className="text-sm text-muted-foreground">
        공식 통계 · 같은 직업 대분류와 경력 구간의 평균입니다. 개인 계약 연봉과
        다를 수 있습니다.
      </p>
      <details>
        <summary className="cursor-pointer font-medium underline">
          연봉 산정 기준
        </summary>
        <dl className="mt-2 grid gap-2 rounded-md border bg-background p-3 sm:grid-cols-[8rem_1fr]">
          <dt className="font-medium">공식 원본</dt>
          <dd>
            {source.publisher} · {source.survey} · {source.year}년
          </dd>
          <dt className="font-medium">통계표</dt>
          <dd>{source.tableName}</dd>
          <dt className="font-medium">적용한 조건</dt>
          <dd>
            {cell.label} · {cell.sourceCode} · {cell.bandLabel} · 성별{" "}
            {source.sex}
          </dd>
          <dt className="font-medium">원본 임금</dt>
          <dd>
            {source.metric} {won(cell.monthlyThousandWon)}
            {source.unit} · 원본 근로자수 {won(cell.workerCount)}명
          </dd>
          <dt className="font-medium">환산 계산</dt>
          <dd>
            {source.formula} = {won(estimate.annualWon)}원. 월임금총액에 전년도
            특별급여 월환산분 포함.
          </dd>
          <dt className="font-medium">원본 파일·행</dt>
          <dd className="break-all">
            {source.file} · {cell.row}행 · SHA-256 {source.sha256}
          </dd>
          <dt className="font-medium">적용 범위</dt>
          <dd>{source.limitation}</dd>
          <dt className="font-medium">공식 출처</dt>
          <dd>
            <a
              href={source.url}
              target="_blank"
              rel="noreferrer"
              className="underline"
            >
              고용노동부 2025년 조사 발표
            </a>
          </dd>
        </dl>
      </details>
      <figure className="space-y-2 rounded-md border bg-background p-3">
        <figcaption className="font-medium">
          {source.year}년 {occupation} 경력 구간별 연간 환산 평균
        </figcaption>
        <p className="text-xs text-muted-foreground">연 기준 · 구간별 평균</p>
        <ul className="space-y-2">
          {estimate.comparison.map((row) => (
            <li
              key={row.band}
              data-testid={`wage-band-${row.band}`}
              className={
                row.band === cell.band ? "rounded-md bg-blue-100 p-2" : "p-2"
              }
            >
              <div className="flex flex-wrap justify-between gap-x-2">
                <span>
                  {row.bandLabel}
                  {row.band === cell.band ? " · 적용 구간" : ""}
                </span>
                <span>{won(row.annualWon)}원</span>
              </div>
              <div aria-hidden className="mt-1 h-2 rounded bg-muted">
                <div
                  className={`h-2 rounded ${row.band === cell.band ? "bg-blue-700" : "bg-muted-foreground/50"}`}
                  style={{ width: `${(row.annualWon / max) * 100}%` }}
                />
              </div>
              <details className="mt-1 text-xs">
                <summary className="cursor-pointer">구간 근거 보기</summary>
                {source.file} {row.row}행 · {won(row.monthlyThousandWon)}천원 ×
                1,000 × 12 = {won(row.annualWon)}원
              </details>
            </li>
          ))}
        </ul>
        <p className="text-xs text-muted-foreground">
          경력 구간별 평균은 개인의 연봉 상승률과 다릅니다.
        </p>
      </figure>
      {desiredSalary != null && (
        <p>
          사용자 입력 희망 연봉 {won(desiredSalary * 10_000)}원 · 통계
          참고값과의 차이 {won(desiredSalary * 10_000 - estimate.annualWon)}원
        </p>
      )}
    </section>
  );
}

export function NcsEvidence({ result }: { result: NcsResult }) {
  if (!result.selected) return null;
  const relevant = result.units.filter((unit) => unit.evidence !== null);
  return (
    <div className="space-y-3 text-sm" data-testid="career-ncs">
      <p className="font-semibold">{result.selected.label}</p>
      {relevant.length > 0 ? (
        <div className="grid gap-3 lg:grid-cols-2">
          {relevant.map((unit) => (
            <article
              key={unit.unitCode}
              data-testid="ncs-unit"
              className="space-y-2 rounded-lg border bg-card p-4"
            >
              <h4 className="font-semibold">{unit.unit}</h4>
              <p className="text-xs font-medium text-primary">
                {unit.status === "direct"
                  ? "확인된 직무 경험"
                  : "원문에 관련 경력이 기재됨"}
              </p>
              <p>{unit.reason}</p>
              <p className="text-muted-foreground">{unit.nextEvidence}</p>
              <details className="space-y-2">
                <summary className="cursor-pointer font-medium text-primary">
                  자세한 근거 보기
                </summary>
                {unit.evidence && (
                  <blockquote className="whitespace-pre-wrap break-words border-l-2 border-blue-300 pl-3">
                    <span className="block text-xs text-muted-foreground">
                      이력서 {unit.evidence.line}번째 줄
                    </span>
                    {unit.evidence.quote}
                  </blockquote>
                )}
                <p className="break-all text-xs text-muted-foreground">
                  NCS 기준 · {unit.unitCode} · {result.source?.file}{" "}
                  {unit.row && `${unit.row}행`}
                </p>
                {unit.objective && (
                  <p className="whitespace-pre-wrap break-words">
                    훈련목표 {unit.objective}{" "}
                    {unit.objectiveRow && ` · ${unit.objectiveRow}행`}
                  </p>
                )}
                {unit.hours != null && (
                  <p>
                    원본 훈련시간 {unit.hours}시간{" "}
                    {unit.hoursRow && ` · ${unit.hoursRow}행`}
                  </p>
                )}
              </details>
            </article>
          ))}
        </div>
      ) : (
        <p>
          이 직무의 능력단위와 직접 연결할 이력서 구절을 찾지 못했습니다. 맡은
          업무를 보여주는 사례가 있다면 이력서에 추가해 주세요.
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        이력서와 비교한 결과입니다. 실제 숙련도는 별도 평가가 필요합니다.
      </p>
      <details className="text-xs">
        <summary className="cursor-pointer font-medium text-primary">
          분석 근거 및 데이터 출처
        </summary>
        <p className="mt-2 break-all">
          {result.selected.label} · {result.selected.code} ·{" "}
          {result.source?.file}
        </p>
        {result.source?.sha256 && (
          <p className="break-all">SHA-256 {result.source.sha256}</p>
        )}
        {result.sourceUrl && (
          <a
            href={result.sourceUrl}
            target="_blank"
            rel="noreferrer"
            className="underline"
          >
            한국산업인력공단 NCS 훈련 정보
          </a>
        )}
      </details>
    </div>
  );
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { cache: "no-store", ...init });
  const data = await response.json();
  if (!response.ok)
    throw new Error(data.error || "로드맵을 처리하지 못했습니다.");
  return data as T;
}
const json = (method: string, value: unknown) => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(value),
});
const dateLabel = (date: string) => new Date(date).toLocaleString("ko-KR");

export function CareerRoadmapPanel({
  url,
  resumeId,
  currentReportKey,
  revision,
  initial,
  summaries,
  hasHasa,
  target,
  proposedRoles,
  months,
  confirmedCareer,
  hint,
  refresh,
}: {
  url: string;
  resumeId: number;
  currentReportKey?: string;
  revision: number;
  initial: Roadmap | null;
  summaries: RoadmapSummary[];
  hasHasa: boolean;
  target: string;
  proposedRoles: string[];
  months: number | null;
  confirmedCareer: boolean;
  hint: { stage: Stage | null; grade: number | null };
  refresh: () => void;
}) {
  const suggestedRole =
    target || (proposedRoles.length === 1 ? proposedRoles[0] : "");
  const [targetRole, setTarget] = useState(
    initial?.input.targetRole ?? suggestedRole,
  );
  const [stage, setStage] = useState<Stage | "">(
    initial?.input.stage ??
      ((months ?? 0) >= 240 ? "experienced" : (hint.stage ?? "")),
  );
  const [goal, setGoal] = useState<Goal | "">(
    initial?.input.goal ??
      ((months ?? 0) > 0
        ? "job_change"
        : hint.stage === "student" || hint.stage === "graduating"
          ? "first_job"
          : ""),
  );
  const [grade, setGrade] = useState(
    String(initial?.input.grade ?? hint.grade ?? ""),
  );
  const [related, setRelated] = useState(
    String(initial?.input.relatedMonths ?? months ?? ""),
  );
  const [hours, setHours] = useState(
    initial ? String(initial.input.weeklyMinutes / 60) : "",
  );
  const relatedMonths = Number(related);
  const weeklyMinutes = Number(hours) * 60;
  const selectedGrade =
    (stage === "student" || stage === "graduating") && grade !== ""
      ? Number(grade)
      : null;
  const errors = [
    !targetRole.trim()
      ? "목표 직무를 입력하거나 제안에서 선택해 주세요."
      : targetRole.trim().length > 120
        ? "목표 직무는 120자 이내로 입력해 주세요."
        : null,
    !stage && "현재 상태를 선택해 주세요.",
    related === ""
      ? "관련 경력 개월 수를 입력해 주세요. 경력이 없으면 0을 입력하세요."
      : (!Number.isInteger(relatedMonths) ||
          relatedMonths < 0 ||
          relatedMonths > 1200) &&
        "관련 경력은 0~1,200개월 사이의 정수로 입력해 주세요.",
    hours === ""
      ? "주당 가능 시간을 입력해 주세요."
      : (weeklyMinutes < 15 ||
          weeklyMinutes > 2400 ||
          weeklyMinutes % 15 !== 0) &&
        "주당 가능 시간은 15분~40시간 사이에서 15분 단위로 입력해 주세요.",
    !goal && "목표 유형을 선택해 주세요.",
    selectedGrade !== null &&
      (!Number.isInteger(selectedGrade) ||
        selectedGrade < 1 ||
        selectedGrade > 10) &&
      "학년은 1~10 사이의 정수로 입력해 주세요.",
  ].filter(Boolean);
  const validationId = useId();
  const [useHasa, setUseHasa] = useState(false);
  const [shown, setShown] = useState<Roadmap | null>(null);
  const plan = shown
    ? {
        ...shown,
        stale:
          summaries.find((record) => record.id === shown.id)?.stale ??
          shown.profileRevision !== revision,
      }
    : initial;
  const generate = useMutation({
    mutationFn: () =>
      request<Roadmap>(
        url,
        json("POST", {
          action: "roadmap",
          expectedRevision: revision,
          useHasa,
          confirm: useHasa,
          input: {
            targetRole: targetRole.trim(),
            stage,
            grade: selectedGrade,
            relatedMonths,
            weeklyMinutes,
            goal,
          },
        }),
      ),
    onSuccess: (data) => {
      setShown(data);
      refresh();
    },
  });
  const load = useMutation({
    mutationFn: (id: string) =>
      request<{ roadmap: Roadmap }>(
        url +
          (url.includes("?") ? "&" : "?") +
          new URLSearchParams({ roadmapId: id }),
      ),
    onSuccess: (data) => setShown(data.roadmap),
  });
  const change = useMutation({
    mutationFn: ({
      task,
      completed,
      plannedMinutes,
    }: {
      task: Task;
      completed: boolean;
      plannedMinutes: number;
    }) =>
      request<Roadmap>(
        url,
        json("PATCH", {
          roadmapId: plan?.id,
          expectedRevision: plan?.editRevision,
          week: task.week,
          completed,
          plannedMinutes,
        }),
      ),
    onSuccess: setShown,
  });
  const pending = generate.isPending || load.isPending || change.isPending;
  return (
    <section
      className="space-y-4 rounded-lg border p-4"
      aria-label="나의 8주 취업 준비 계획"
    >
      <h3 className="font-semibold">나의 8주 취업 준비 계획</h3>
      <p className="text-sm text-muted-foreground">
        {initial
          ? "이전에 저장한 계획의 입력값을 불러왔습니다."
          : "이력서와 저장한 직무에서 가져온 제안입니다. 시간을 입력하고 확인해 주세요."}
      </p>
      <div className="flex flex-wrap gap-2">
        {[...new Set([target, ...proposedRoles].filter(Boolean))].map(
          (role) => (
            <Button
              key={role}
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setTarget(role)}
            >
              {role}
            </Button>
          ),
        )}
        {months !== null && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setRelated(String(months))}
          >
            {confirmedCareer ? "확정 경력" : "추출 경력"} {months}개월 사용
          </Button>
        )}
      </div>
      <form
        className="space-y-3"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (errors.length === 0 && !pending) generate.mutate();
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-sm">
            로드맵 목표 직무
            <Input
              required
              value={targetRole}
              maxLength={120}
              onChange={(e) => setTarget(e.target.value)}
            />
          </label>
          <label className="space-y-1 text-sm">
            현재 상태
            <select
              required
              value={stage}
              onChange={(e) => setStage(e.target.value as Stage)}
              className="block h-10 w-full rounded border bg-background px-2"
            >
              <option value="">선택</option>
              {Object.entries(stages).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          {(stage === "student" || stage === "graduating") && (
            <label className="space-y-1 text-sm">
              학년 (선택)
              <Input
                type="number"
                min={1}
                max={10}
                value={grade}
                onChange={(e) => setGrade(e.target.value)}
              />
            </label>
          )}
          <label className="space-y-1 text-sm">
            관련 경력 (개월)
            <Input
              type="number"
              required
              min={0}
              max={1200}
              value={related}
              onChange={(e) => setRelated(e.target.value)}
            />
          </label>
          <label className="space-y-1 text-sm">
            주당 가능 시간 (시간)
            <Input
              type="number"
              required
              min={0.25}
              max={40}
              step={0.25}
              value={hours}
              onChange={(e) => setHours(e.target.value)}
            />
          </label>
          <label className="space-y-1 text-sm">
            목표 유형
            <select
              required
              value={goal}
              onChange={(e) => setGoal(e.target.value as Goal)}
              className="block h-10 w-full rounded border bg-background px-2"
            >
              <option value="">목표 선택</option>
              {Object.entries(goals).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <p className="text-sm text-muted-foreground">
          주당 가능 시간 안에서 계획을 잡습니다. 과제별 시간은 15분 단위로 바꿀
          수 있습니다.
        </p>
        {hasHasa && (
          <label className="flex gap-2 text-sm">
            <input
              type="checkbox"
              checked={useHasa}
              onChange={(e) => setUseHasa(e.target.checked)}
            />
            공개 업무 후보와 정해진 목표 유형을 Hasa에 보내 과제 순서를
            검토합니다.
          </label>
        )}
        {errors.length > 0 && (
          <div
            id={validationId}
            role="status"
            className="rounded-md bg-muted p-3 text-sm"
          >
            <p className="font-medium">로드맵 생성 전에 확인해 주세요.</p>
            <ul className="mt-1 list-disc space-y-1 pl-5">
              {errors.map((error) => (
                <li key={String(error)}>{error}</li>
              ))}
            </ul>
          </div>
        )}
        <Button
          disabled={pending}
          aria-describedby={errors.length ? validationId : undefined}
          type="submit"
        >
          8주 로드맵 생성
        </Button>
      </form>
      {(generate.error || change.error || load.error) && (
        <p role="alert" className="text-sm text-destructive">
          {(generate.error ?? change.error ?? load.error)?.message}
        </p>
      )}
      {summaries.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer underline">
            이전 로드맵 보기
          </summary>
          <ul className="mt-2 space-y-1">
            {summaries.map((record) => (
              <li key={record.id}>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={pending}
                  onClick={() => load.mutate(record.id)}
                >
                  {record.targetRole} · 조건 v{record.revision} ·{" "}
                  {dateLabel(record.createdAt)}
                  {record.stale && " · 갱신 필요"}
                </Button>
              </li>
            ))}
          </ul>
        </details>
      )}
      {plan && (
        <div className="space-y-3">
          <p
            className={plan.stale ? "font-semibold text-amber-800" : "text-sm"}
          >
            {plan.stale
              ? "갱신 필요 · 이전 조건으로 작성한 보관 계획"
              : `완료 과제 ${plan.tasks.filter((task) => task.completed).length} / ${plan.tasks.length}개`}{" "}
          </p>
          <p className="text-sm">
            {plan.input.targetRole} · {stages[plan.input.stage]} ·{" "}
            {goals[plan.input.goal]} ·{" "}
            {plan.method === "hasa_choices" && "AI 해석 · "}
            {dateLabel(plan.createdAt)}
          </p>
          {plan.tasks.map((task) => (
            <article
              key={task.week}
              className="space-y-2 rounded border bg-muted/30 p-3 text-sm"
              data-testid="roadmap-week"
            >
              <h4 className="font-semibold">
                {task.week}주차 · {task.objective}
              </h4>
              <p>{task.activity}</p>
              <p>결과물 {task.deliverable}</p>
              <p>{task.doneWhen}</p>
              <details>
                <summary className="cursor-pointer underline">
                  자세한 근거 보기
                </summary>
                <p>{task.basis}</p>
                {task.diagnosis && (
                  <div className="mt-2 space-y-1">
                    {!plan.stale && plan.reportKey === currentReportKey && (
                      <a
                        href={`#finding-${resumeId}-${task.diagnosis.id}`}
                        className="text-primary underline"
                      >
                        연결된 개선 항목 · {task.diagnosis.title}
                      </a>
                    )}
                    <blockquote className="whitespace-pre-wrap break-words border-l-2 pl-3">
                      문서 확인 · 이력서 {task.diagnosis.source.line}번째 줄
                      <br />
                      {task.diagnosis.source.quote}
                    </blockquote>
                  </div>
                )}
                {task.source && (
                  <p>
                    {task.source.title} · {task.source.code} ·{" "}
                    {task.source.subcategory} · {statuses[task.source.status]}
                    {task.source.evidenceLine &&
                      ` · 이력서 추출 텍스트 ${task.source.evidenceLine}행`}
                    {task.source.row &&
                      ` · ${task.source.dataset?.file ?? "NCS CSV"} ${task.source.row}행`}
                    {task.source.url && (
                      <>
                        {" "}
                        ·{" "}
                        <a
                          className="underline"
                          href={task.source.url}
                          target="_blank"
                          rel="noreferrer"
                        >
                          공식 자료
                        </a>
                      </>
                    )}
                  </p>
                )}
                {task.source?.evidenceQuote && (
                  <blockquote className="whitespace-pre-wrap break-words border-l-2 pl-3">
                    {task.source.evidenceQuote}
                  </blockquote>
                )}
              </details>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={task.completed}
                  disabled={pending || plan.stale}
                  onChange={(e) =>
                    change.mutate({
                      task,
                      completed: e.target.checked,
                      plannedMinutes: task.plannedMinutes,
                    })
                  }
                />
                {task.week}주차 완료
              </label>
              <label className="inline-flex items-center gap-2">
                계획 시간 (분)
                <Input
                  key={`${plan.id}-${task.week}-${task.plannedMinutes}-${change.isError}`}
                  type="number"
                  min={15}
                  step={15}
                  max={plan.input.weeklyMinutes}
                  defaultValue={task.plannedMinutes}
                  disabled={pending || plan.stale}
                  className="w-24"
                  onBlur={(e) => {
                    if (
                      e.target.checkValidity() &&
                      Number(e.target.value) !== task.plannedMinutes
                    )
                      change.mutate({
                        task,
                        completed: task.completed,
                        plannedMinutes: Number(e.target.value),
                      });
                    else e.target.value = String(task.plannedMinutes);
                  }}
                />
              </label>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
