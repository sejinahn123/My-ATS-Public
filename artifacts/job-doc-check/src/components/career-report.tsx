import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { projectApi, projectQueryKeys } from "@workspace/api-client-react";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";

type Quote = { line: number; start: number; end: number; quote: string };
type Priority = "urgent" | "improve" | "note";
type Finding = {
  id: string;
  title: string;
  priority: Priority;
  fact: string;
  why: string;
  actions: [string, string];
  focus: 0 | 1;
  reviewed: boolean;
  needed: string;
  question: string;
  intent: string;
  sources: Quote[];
};
type ProjectMatch = {
  segmentId: string;
  projectId: number;
  fileId: string;
  originalName: string;
  quote: string;
  resume: Quote;
  ordinal: number;
  location: {
    page?: number;
    slide?: number;
    cell?: number;
    lineStart: number;
    lineEnd: number;
  };
};
export type CareerReport = {
  version?: number;
  key: string;
  createdAt: string;
  target: string | null;
  projectIds: number[];
  method: "document" | "hasa";
  evidence: ProjectMatch[];
  diagnosis: {
    focusRoles: string[];
    focusEvidence?: { label: string; source: Quote }[];
    recentRanks: string[];
    recentSource: Quote | null;
    months: number | null;
    overlapMonths: number | null;
    periodsConfirmed: boolean;
    limited: boolean;
    strengths: { label: string; source: Quote }[];
    findings: Finding[];
  };
};

const priorityLabel: Record<Priority, string> = {
  urgent: "우선 확인",
  improve: "개선 권장",
  note: "참고",
};
const priorityClass: Record<Priority, string> = {
  urgent: "bg-amber-100 text-amber-950",
  improve: "bg-blue-100 text-blue-950",
  note: "bg-muted text-foreground",
};

function Quotes({ sources }: { sources: Quote[] }) {
  return (
    <div className="space-y-2">
      {sources.map((source) => (
        <blockquote
          key={source.start}
          className="whitespace-pre-wrap break-words rounded-r-md border-l-2 border-blue-300 bg-blue-50/60 px-3 py-2 text-sm"
        >
          <p className="mb-1 text-xs text-muted-foreground">
            문서 확인 · 이력서 {source.line}번째 줄
          </p>
          {source.quote}
        </blockquote>
      ))}
    </div>
  );
}

function ProjectMatches({ evidence }: { evidence: ProjectMatch[] }) {
  return (
    <ul className="space-y-2">
      {evidence.map(
        ({
          segmentId,
          projectId,
          fileId,
          originalName,
          quote,
          location,
          ordinal,
        }) => (
          <li key={segmentId} className="rounded border p-3">
            <p className="text-sm font-medium">
              프로젝트 증빙 · 이력서와 자료에 함께 기재된 문구
            </p>
            <blockquote className="mt-2 break-words text-sm">
              {quote}
            </blockquote>
            <p className="mt-2 break-words text-xs text-muted-foreground">
              {originalName} ·{" "}
              {[
                location.page && `${location.page}페이지`,
                location.slide && `${location.slide}슬라이드`,
                location.cell && `${location.cell}번 셀`,
                `${location.lineStart}–${location.lineEnd}줄`,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
            <Link
              href={`/projects/${projectId}?file=${fileId}&offset=${Math.floor((ordinal - 1) / 50) * 50}`}
              className="text-sm font-medium text-primary underline"
            >
              프로젝트 자료 보기
            </Link>
          </li>
        ),
      )}
    </ul>
  );
}

export function CareerReportOverview({
  url,
  title,
  userId,
  resumeId,
  report,
  target,
  proposedRoles,
  proposedMonths,
  confirmedMonths,
  openSalary,
  stale,
  hasHasa,
  onReport,
}: {
  url: string;
  title?: string;
  userId?: number;
  resumeId: number;
  report: CareerReport | null;
  target?: string;
  proposedRoles: string[];
  proposedMonths?: number;
  confirmedMonths?: number;
  openSalary?: () => void;
  stale: boolean;
  hasHasa: boolean;
  onReport: (report: CareerReport) => void;
}) {
  const [projectIds, setProjects] = useState(report?.projectIds ?? []);
  const [useHasa, setHasa] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const projects = useQuery({
    queryKey: projectQueryKeys.scope(userId),
    queryFn: projectApi.list,
    enabled: !!userId && selecting,
  });
  const generate = useMutation({
    mutationFn: async () => {
      const response = await fetch(url, {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "report",
          projectIds,
          useHasa,
          refresh: !!report,
        }),
      });
      const body = await response.json();
      if (!response.ok)
        throw new Error(body.error || "분석을 완료하지 못했습니다.");
      return body as CareerReport;
    },
    onSuccess: onReport,
  });
  const diagnosis = report?.diagnosis;
  const confirmedTarget = target || report?.target;
  const shownMonths = confirmedMonths ?? diagnosis?.months ?? proposedMonths;
  return (
    <div className="space-y-5">
      <section
        aria-labelledby={`overview-${resumeId}`}
        className="space-y-4 rounded-xl border border-blue-200 bg-gradient-to-br from-blue-50 to-background p-4 sm:p-6"
      >
        <div>
          <h3
            id={`overview-${resumeId}`}
            className="text-xl font-semibold tracking-tight"
          >
            이력서 분석 개요
          </h3>
          {title && (
            <p className="mt-1 break-words text-sm text-muted-foreground">
              {title}
            </p>
          )}
        </div>
        {stale && (
          <p className="text-sm text-amber-900" role="status">
            이력서, 확정 조건 또는 분석 기준이 바뀌었습니다. 다시 분석해 주세요.
          </p>
        )}
        {!report && !stale && (
          <p className="text-sm text-muted-foreground">
            이력서를 살펴보고 강점과 먼저 보완할 부분을 찾아보세요.
          </p>
        )}
        <dl className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-lg bg-background/90 p-3">
            <dt className="text-sm text-muted-foreground">
              {confirmedTarget
                ? "내가 확정한 목표 직무"
                : "이력서에서 읽은 목표 직무 후보"}
            </dt>
            <dd className="mt-1 break-words font-semibold">
              {confirmedTarget || proposedRoles.join(" · ") || "직무 확인 필요"}
            </dd>
          </div>
          <div className="rounded-lg bg-background/90 p-3">
            <dt className="text-sm text-muted-foreground">
              {confirmedMonths != null || diagnosis?.periodsConfirmed
                ? "내가 확인한 경력"
                : "이력서에서 읽은 경력 후보"}
            </dt>
            <dd className="mt-1 font-semibold">
              {shownMonths == null ? "확인 필요" : `${shownMonths}개월`}
            </dd>
          </div>
        </dl>
        {openSalary && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={openSalary}
          >
            직무 확인 및 연봉 비교
          </Button>
        )}
        {report && diagnosis && (
          <div data-testid="career-report-overview" className="space-y-4">
            <div className="space-y-2 text-sm">
              <h4 className="font-semibold">커리어 요약</h4>
              <p>
                {diagnosis.focusRoles.length
                  ? diagnosis.focusRoles.join(" · ")
                  : "확인 불가 · 주요 직무를 확인할 서술이 부족합니다."}
              </p>
              {!!diagnosis.focusEvidence?.length && (
                <details className="space-y-2">
                  <summary className="cursor-pointer text-primary">
                    업무 분야의 자세한 근거 보기
                  </summary>
                  <Quotes
                    sources={[
                      ...new Map(
                        diagnosis.focusEvidence.map((item) => [
                          item.source.start,
                          item.source,
                        ]),
                      ).values(),
                    ]}
                  />
                </details>
              )}
              {!!diagnosis.recentRanks.length && (
                <p>
                  가장 최근에 기재된 직급 · {diagnosis.recentRanks.join(", ")}
                </p>
              )}
              {diagnosis.recentSource && (
                <details>
                  <summary className="cursor-pointer underline">
                    최근 경력의 자세한 근거 보기
                  </summary>
                  <Quotes sources={[diagnosis.recentSource]} />
                </details>
              )}
              {!!diagnosis.overlapMonths && (
                <p>
                  겹친 {diagnosis.overlapMonths}개월은 한 번만 계산했습니다.
                </p>
              )}
              <p className="text-xs text-muted-foreground">
                리포트 버전 {report.version ?? 1} · 분석일{" "}
                {new Date(report.createdAt).toLocaleDateString("ko-KR", {
                  timeZone: "Asia/Seoul",
                })}
              </p>
            </div>
            <div className="space-y-2">
              <h4 className="font-semibold">이력서에서 확인한 강점</h4>
              {diagnosis.strengths.length ? (
                <ul className="grid gap-2 sm:grid-cols-2">
                  {diagnosis.strengths.map((strength) => (
                    <li
                      key={strength.source.start}
                      className="rounded-lg border bg-background p-3"
                    >
                      <p className="text-xs font-medium text-blue-900">
                        문서 확인
                      </p>
                      <p className="my-1 text-sm font-semibold">
                        {strength.label}
                      </p>
                      <p className="break-words text-sm text-muted-foreground">
                        {strength.source.quote}
                      </p>
                      <details className="mt-2 text-sm">
                        <summary className="cursor-pointer underline">
                          자세한 근거 보기
                        </summary>
                        <Quotes sources={[strength.source]} />
                        <ProjectMatches
                          evidence={report.evidence.filter(
                            (source) =>
                              source.resume.start === strength.source.start,
                          )}
                        />
                      </details>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">
                  맡은 일과 수행 방법을 함께 보여주는 문장을 확인하기
                  어려웠습니다.
                </p>
              )}
            </div>
            {diagnosis.findings[0] && (
              <p className="text-sm">
                먼저 확인할 항목 ·{" "}
                <a
                  className="font-medium text-primary underline"
                  href={`#finding-${resumeId}-${diagnosis.findings[0].id}`}
                >
                  {diagnosis.findings[0].title}
                </a>
              </p>
            )}
            {diagnosis.limited && (
              <p className="text-sm text-muted-foreground">
                읽을 수 있는 내용이 제한돼 일부 경험을 확인하기 어려웠습니다.
              </p>
            )}
          </div>
        )}
        <details
          className="text-sm"
          onToggle={(event) => setSelecting(event.currentTarget.open)}
        >
          <summary className="cursor-pointer font-medium text-primary">
            비교할 프로젝트 자료 선택
          </summary>
          <div className="mt-2 space-y-2">
            {projects.isError && (
              <p role="alert">프로젝트 목록을 불러오지 못했습니다.</p>
            )}
            {projects.isLoading && (
              <p role="status">프로젝트를 불러오는 중입니다.</p>
            )}
            {projects.data?.projects.length === 0 && (
              <p>등록된 프로젝트가 없습니다.</p>
            )}
            {projects.data?.projects.map((project) => (
              <label key={project.id} className="flex items-start gap-2">
                <input
                  type="checkbox"
                  checked={projectIds.includes(project.id)}
                  disabled={
                    generate.isPending ||
                    (!projectIds.includes(project.id) && projectIds.length >= 5)
                  }
                  onChange={(event) =>
                    setProjects((ids) =>
                      event.target.checked
                        ? [...ids, project.id]
                        : ids.filter((id) => id !== project.id),
                    )
                  }
                />
                <span className="break-words">{project.name}</span>
              </label>
            ))}
          </div>
        </details>
        {hasHasa && (
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              checked={useHasa}
              onChange={(event) => setHasa(event.target.checked)}
              disabled={generate.isPending}
            />
            <span>
              AI로 개선 순서 검토 받기{" "}
              <span className="block text-xs text-muted-foreground">
                직무와 개선 후보만 보내며 이력서 원문은 전송하지 않습니다.
              </span>
            </span>
          </label>
        )}
        <Button disabled={generate.isPending} onClick={() => generate.mutate()}>
          {generate.isPending
            ? "이력서 분석 중…"
            : report
              ? "심층 분석 다시 실행"
              : "이력서 심층 분석"}
        </Button>
        {generate.isError && (
          <p role="alert" className="text-sm text-destructive">
            {generate.error.message}
          </p>
        )}
      </section>

      {report && diagnosis && (
        <section className="space-y-3" aria-label="보완하면 좋은 부분">
          <h3 className="text-lg font-semibold">보완하면 좋은 부분</h3>
          {diagnosis.findings.length === 0 && (
            <p className="text-sm text-muted-foreground">
              검토한 문장에서 구체적으로 짚을 개선점을 확인하지 못했습니다.
            </p>
          )}
          {diagnosis.findings.map((item) => (
            <article
              key={item.id}
              id={`finding-${resumeId}-${item.id}`}
              data-testid="career-finding"
              className="scroll-mt-8 space-y-3 rounded-lg border bg-card p-4"
            >
              <header className="flex flex-wrap items-center gap-2">
                <span
                  className={`rounded-full px-2 py-0.5 text-xs font-medium ${priorityClass[item.priority]}`}
                >
                  {priorityLabel[item.priority]}
                </span>
                <h4 className="font-semibold">{item.title}</h4>
              </header>
              <p className="text-sm">
                <span className="font-medium">문서 확인</span> · {item.fact}
              </p>
              <p className="text-sm text-muted-foreground">{item.why}</p>
              <div className="rounded-md bg-blue-50 p-3 text-sm">
                <p className="font-semibold text-blue-950">
                  이렇게 개선해 보세요{" "}
                  {item.reviewed && (
                    <span className="ml-1 text-xs font-normal">· AI 해석</span>
                  )}
                </p>
                <p className="mt-1">{item.actions[item.focus]}</p>
              </div>
              <p className="text-sm">
                <span className="font-medium">추가 확인</span> · {item.needed}
              </p>
              <details className="space-y-2 text-sm">
                <summary className="cursor-pointer font-medium text-primary">
                  자세한 근거 보기
                </summary>
                <Quotes sources={item.sources} />
                <ProjectMatches
                  evidence={report.evidence.filter((source) =>
                    item.sources.some(
                      (quote) => quote.start === source.resume.start,
                    ),
                  )}
                />
              </details>
            </article>
          ))}
          {!!report.evidence.length && (
            <details className="space-y-2 text-sm">
              <summary className="cursor-pointer font-medium text-primary">
                프로젝트 증빙 확인
              </summary>
              <ProjectMatches evidence={report.evidence} />
            </details>
          )}
          {!!report.projectIds.length && !report.evidence.length && (
            <p className="text-sm text-muted-foreground">
              선택한 자료에서 이력서 문구와 직접 연결되는 부분을 확인하지
              못했습니다.
            </p>
          )}
        </section>
      )}
    </div>
  );
}

export function CareerInterviewPrep({
  report,
  resumeId,
}: {
  report: CareerReport;
  resumeId: number;
}) {
  const query = new URLSearchParams({
    mode: "project",
    resumeId: String(resumeId),
    projects: report.projectIds.join(","),
  });
  const questions = report.diagnosis.findings
    .filter((item) => item.priority !== "note")
    .slice(0, 3);
  return (
    <section
      className="space-y-3 border-t pt-5"
      aria-label="면접에서 준비할 질문"
    >
      <h3 className="text-lg font-semibold">면접에서 준비할 질문</h3>
      {!questions.length && (
        <p className="text-sm text-muted-foreground">
          추가 질문을 만들 만큼 구체적인 보완 항목이 확인되지 않았습니다.
        </p>
      )}
      {questions.map((item) => (
        <article
          key={item.id}
          className="space-y-2 rounded-lg border bg-card p-3 text-sm"
        >
          <h4 className="font-semibold">{item.question}</h4>
          <p className="text-muted-foreground">{item.intent}</p>
          <p>
            <span className="font-medium">답변 준비</span> ·{" "}
            {item.actions[item.focus]}
          </p>
          <p>
            <span className="font-medium">준비할 자료</span> · {item.needed}
          </p>
          <details>
            <summary className="cursor-pointer font-medium text-primary">
              자세한 근거 보기
            </summary>
            <Quotes sources={item.sources} />
          </details>
        </article>
      ))}
      <Link
        href={`/interviews?${query}`}
        className="inline-block text-sm font-medium text-primary underline"
      >
        프로젝트 검증 면접에서 연습하기
      </Link>
    </section>
  );
}
