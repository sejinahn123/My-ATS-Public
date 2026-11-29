import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useGetMe } from "@workspace/api-client-react";
import { FileText, Plus, Trash2 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Label } from "@/components/ui/label";
import {
  CareerRoadmapPanel,
  NcsEvidence,
  WageEvidence,
  won,
  type NcsResult,
  type WageEstimate,
  type Roadmap,
  type RoadmapSummary,
} from "./career-dashboard-details";

import {
  CareerReportOverview,
  CareerInterviewPrep,
  type CareerReport,
} from "./career-report";

type Period = { start: string; end: string | null };
type Selection = {
  occupationCode: string;
  targetRole?: string;
  periods: Period[];
  entryLevel: boolean;
  ncsCode?: string | null;
};
type Profile = {
  asOf: string;
  occupations: { code: string; label: string }[];
  salaryCandidates: {
    code: string;
    label: string;
    roles: string[];
    estimate: Profile["estimate"];
  }[];
  proposedCareer: { months: number; overlapMonths: number } | null;
  confirmedCareer: { months: number; overlapMonths: number } | null;
  facts: {
    periods: Period[];
    employment: {
      period: Period;
      company: string | null;
      line: number;
      quote: string;
    }[];
    educationHint: {
      stage: "student" | "graduating" | "graduate" | "experienced" | null;
      grade: number | null;
    };
    uncertainPeriods: Period[];
    roles: { role: string; codes: string[]; basis: string }[];
    ranks: string[];
    skills: string[];
    recent: { period: Period; ranks: string[] } | null;
  };
  selected: Selection | null;
  hasaEnabled: boolean;
  ncs: NcsResult;
  desiredSalary: number | null;
  estimate: WageEstimate | { status: "unavailable"; reason: string };
  revision: number;
  versionCurrent: boolean;
  versions: {
    revision: number;
    createdAt: string;
    selected: Selection;
    ncsCode: string | null;
    estimate:
      | Pick<
          WageEstimate,
          "status" | "annualWon" | "months" | "source" | "cell"
        >
      | { status: "unavailable"; reason: string };
  }[];
  aiSuggestion: {
    role: Profile["facts"]["roles"][number] | null;
    periods: Period[];
    cached: boolean;
  } | null;
  report: CareerReport | null;
  reportNeedsRefresh: boolean;
  roadmap: Roadmap | null;
  roadmaps: RoadmapSummary[];
};
const reasons: Record<string, string> = {
  profile_stale:
    "이력서 또는 분석 기준이 바뀌었습니다. 현재 조건을 다시 확인해 주세요.",
  dataset_unavailable: "임금 통계를 불러올 수 없습니다.",
  confirmation_required: "직업 대분류와 경력을 확인한 뒤 산정할 수 있습니다.",
  career_required:
    "경력이 없다면 신입을 선택하고, 경력이 있다면 근무 기간을 입력해주세요.",
  future_dates: "기준월 이후의 근무 기간을 확인해주세요.",
  invalid_dates: "시작월과 종료월 순서를 확인해주세요.",
  occupation_unavailable: "선택한 조건에 해당하는 2025년 통계가 없습니다.",
};

const tabs = [
  ["overview", "종합 분석"],
  ["salary", "연봉 분석"],
  ["ncs", "직무 역량"],
  ["interview", "면접 준비"],
  ["roadmap", "8주 계획"],
] as const;
function ReportSection({
  tab,
  detailed,
  children,
}: {
  tab: (typeof tabs)[number][0];
  detailed?: boolean;
  children: ReactNode;
}) {
  return detailed ? (
    <TabsContent
      value={tab}
      forceMount
      className="data-[state=inactive]:hidden"
    >
      {children}
    </TabsContent>
  ) : (
    <>{children}</>
  );
}

export function SalaryProfilePanel({
  resumeId,
  resumeTitle,
  analysisId,
  detailed,
}: {
  resumeId: number;
  resumeTitle?: string;
  analysisId?: number;
  detailed?: boolean;
}) {
  const { data: user } = useGetMe();
  const url = `/api/resumes/${resumeId}/salary-profile${analysisId ? `?analysisId=${analysisId}` : ""}`;
  const key = ["salary-profile", user?.id, resumeId, analysisId];
  const query = useQuery({
    queryKey: key,
    enabled: !!user && resumeId > 0,
    queryFn: async () => {
      const response = await fetch(url, {
        credentials: "same-origin",
        cache: "no-store",
      });
      if (!response.ok) throw new Error("커리어 리포트를 불러오지 못했습니다.");
      return response.json() as Promise<Profile>;
    },
    retry: false,
  });
  const client = useQueryClient();
  const profile = query.data;
  const [tab, setTab] = useState(() => {
    const value = new URLSearchParams(window.location.search).get("tab");
    return tabs.some(([key]) => key === value) ? value! : "overview";
  });
  function selectTab(value: string) {
    setTab(value);
    const location = new URL(window.location.href);
    location.searchParams.set("tab", value);
    window.history.replaceState(window.history.state, "", location);
  }

  return (
    <Card className="border-blue-100">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg">
          <FileText className="size-5 text-blue-700" /> 커리어 분석 리포트
        </CardTitle>
      </CardHeader>
      <CardContent>
        {query.isError ? (
          <p role="alert">{query.error.message}</p>
        ) : profile ? (
          <Tabs value={tab} onValueChange={selectTab} className="space-y-5">
            {detailed && (
              <TabsList
                aria-label="커리어 리포트 항목"
                className="h-auto w-full flex-wrap justify-start gap-1 sm:w-fit"
              >
                {tabs.map(([value, label]) => (
                  <TabsTrigger key={value} value={value}>
                    {label}
                  </TabsTrigger>
                ))}
              </TabsList>
            )}
            <ReportSection tab="overview" detailed={detailed}>
              <CareerReportOverview
                key={url}
                url={url}
                title={resumeTitle}
                userId={user?.id}
                resumeId={resumeId}
                report={profile.report}
                target={profile.selected?.targetRole}
                proposedRoles={profile.facts.roles.map((item) => item.role)}
                proposedMonths={profile.proposedCareer?.months}
                confirmedMonths={
                  profile.estimate.status === "estimated"
                    ? profile.estimate.months
                    : undefined
                }
                openSalary={detailed ? () => selectTab("salary") : undefined}
                stale={profile.reportNeedsRefresh}
                hasHasa={profile.hasaEnabled}
                onReport={(report) => {
                  client.setQueryData<Profile>(
                    key,
                    (previous) =>
                      previous && {
                        ...previous,
                        report,
                        reportNeedsRefresh: false,
                      },
                  );
                  void client.invalidateQueries({ queryKey: key });
                }}
              />
            </ReportSection>
            <SalaryForm
              detailed={detailed}
              key={String(user?.id) + ":" + url}
              profile={profile}
              url={url}
              onSave={(data) => client.setQueryData(key, data)}
            />
            <ReportSection tab="interview" detailed={detailed}>
              {profile.report ? (
                <CareerInterviewPrep
                  report={profile.report}
                  resumeId={resumeId}
                />
              ) : (
                <p className="text-sm text-muted-foreground">
                  종합 분석에서 리포트를 만들면 면접 질문을 확인할 수 있습니다.
                </p>
              )}
            </ReportSection>
            <ReportSection tab="roadmap" detailed={detailed}>
              <CareerRoadmapPanel
                key={url + ":" + profile.revision}
                url={url}
                resumeId={resumeId}
                currentReportKey={profile.report?.key}
                revision={profile.revision}
                initial={profile.roadmap}
                summaries={profile.roadmaps}
                hasHasa={profile.hasaEnabled}
                target={profile.selected?.targetRole ?? ""}
                proposedRoles={profile.facts.roles.map((item) => item.role)}
                months={
                  profile.confirmedCareer?.months ??
                  profile.proposedCareer?.months ??
                  null
                }
                confirmedCareer={profile.confirmedCareer != null}
                hint={profile.facts.educationHint}
                refresh={() => void client.invalidateQueries({ queryKey: key })}
              />
            </ReportSection>
          </Tabs>
        ) : (
          <p className="text-sm text-muted-foreground">
            리포트를 불러오는 중입니다.
          </p>
        )}
      </CardContent>
    </Card>
  );
}

function SalaryForm({
  profile,
  url,
  onSave,
  detailed,
}: {
  profile: Profile;
  url: string;
  onSave: (value: Profile) => void;
  detailed?: boolean;
}) {
  const [input, setInput] = useState<Selection>(
    () =>
      profile.selected ?? {
        occupationCode: "",
        periods: profile.facts.periods,
        entryLevel: false,
      },
  );
  const [allowHasa, setAllowHasa] = useState(false);
  const [ncsSearch, setNcsSearch] = useState("");
  const ncsPreview = useMutation({
    mutationFn: async (params: Record<string, string>) => {
      const response = await fetch(
        url + (url.includes("?") ? "&" : "?") + new URLSearchParams(params),
        { cache: "no-store" },
      );
      if (!response.ok) throw new Error("NCS 결과를 불러오지 못했습니다.");
      return ((await response.json()) as Profile).ncs;
    },
  });
  const hasa = useMutation({
    mutationFn: async () => {
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirm: allowHasa }),
      });
      const body = await response.json();
      if (!response.ok)
        throw new Error(body.error || "Hasa 검토에 실패했습니다.");
      return body as {
        role: Profile["facts"]["roles"][number] | null;
        periods: Period[];
      };
    },
  });
  const ncs = ncsPreview.data ?? profile.ncs;
  const aiCandidate = hasa.data ?? profile.aiSuggestion;
  const save = useMutation({
    mutationFn: async () => {
      const response = await fetch(url, {
        method: "PUT",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...input, expectedRevision: profile.revision }),
      });
      const body = await response.json();
      if (!response.ok)
        throw new Error(body.error || "연봉 기준을 저장하지 못했습니다.");
      return body as Profile;
    },
    onSuccess: (data) => {
      ncsPreview.reset();
      if (data.selected) setInput(data.selected);
      onSave(data);
    },
  });
  const estimate = profile.estimate;
  const candidates = profile.salaryCandidates ?? [];
  const eligible = candidates.filter(
    (item) =>
      item.estimate.status !== "unavailable" ||
      item.estimate.reason !== "occupation_unavailable",
  );
  const comparisons = eligible.filter(
    (item) => item.estimate.status === "estimated",
  );
  const selectionHasChanged =
    profile.selected?.occupationCode !== input.occupationCode;
  const originalPeriods = profile.selected?.periods ?? profile.facts.periods;
  const datesMatch =
    JSON.stringify(input.periods) === JSON.stringify(originalPeriods) &&
    input.entryLevel === (profile.selected?.entryLevel ?? false);
  const alternate =
    datesMatch && selectionHasChanged
      ? eligible.find((item) => item.code === input.occupationCode)?.estimate
      : undefined;
  const displayed = alternate?.status === "estimated" ? alternate : estimate;
  const occupationOptions = eligible.length
    ? profile.occupations.filter(
        (item) =>
          eligible.some((candidate) => candidate.code === item.code) ||
          item.code === profile.selected?.occupationCode,
      )
    : profile.occupations;
  const changed = JSON.stringify(input) !== JSON.stringify(profile.selected);
  const editPeriod = (index: number, patch: Partial<Period>) =>
    setInput({
      ...input,
      periods: input.periods.map((p, i) =>
        i === index ? { ...p, ...patch } : p,
      ),
    });
  return (
    <form
      className="space-y-5"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate();
      }}
    >
      <ReportSection tab="salary" detailed={detailed}>
        <div className="space-y-5">
          <section
            className="space-y-3"
            aria-label="직업군별 참고 연봉"
            data-testid="career-salary-options"
          >
            <div>
              <h3 className="text-lg font-semibold">직업군별 참고 연봉</h3>
              <p className="text-sm text-muted-foreground">
                {profile.selected
                  ? "저장한 근무 기간을 기준으로 비교합니다."
                  : profile.proposedCareer
                    ? `이력서에서 읽은 근무 기간 ${profile.proposedCareer.months}개월 기준입니다. 직업군과 기간을 확인해 저장하세요.`
                    : "경력을 입력하거나 신입 여부를 확인하면 참고 연봉을 비교할 수 있습니다."}
              </p>
            </div>
            {eligible.length > 0 && (
              <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                {eligible.map((item) => (
                  <button
                    type="button"
                    key={item.code}
                    aria-pressed={input.occupationCode === item.code}
                    data-testid={`salary-candidate-${item.code}`}
                    onClick={() =>
                      setInput((current) => ({
                        ...current,
                        occupationCode: item.code,
                      }))
                    }
                    className={`rounded-lg border p-3 text-left hover:border-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary ${input.occupationCode === item.code ? "border-blue-500 bg-blue-50" : "bg-card"}`}
                  >
                    <span className="block text-sm font-semibold">
                      {item.label.replace(/\s*\([1-9]\)$/u, "")}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {item.roles.join(" · ")}
                    </span>
                    <span className="mt-2 block font-semibold">
                      {item.estimate.status === "estimated"
                        ? `연 ${won(item.estimate.annualWon)}원`
                        : "경력 확인 후 계산"}
                    </span>
                    {profile.selected?.occupationCode === item.code && (
                      <span className="text-xs text-primary">저장됨</span>
                    )}
                  </button>
                ))}
              </div>
            )}
            {comparisons.length > 0 &&
              !profile.selected &&
              !input.occupationCode && (
                <p className="text-sm">
                  직업군을 선택하면 해당 구간과 산정 기준을 볼 수 있습니다.
                </p>
              )}
            {!eligible.length && profile.occupations.length > 0 && (
              <p className="text-sm">
                이력서에서 직업군을 찾기 어려웠습니다. 아래에서 직접 선택하세요.
              </p>
            )}
          </section>
          {displayed.status === "estimated" ? (
            <>
              {alternate?.status === "estimated" && (
                <p className="text-sm font-medium text-primary">
                  미리보기 · 저장하면 확정됩니다.
                </p>
              )}
              <WageEvidence
                estimate={displayed}
                desiredSalary={profile.desiredSalary}
              />
            </>
          ) : (
            (displayed.reason === "dataset_unavailable" ||
              displayed.reason === "occupation_unavailable" ||
              displayed.reason === "profile_stale") && (
              <p className="rounded-md bg-muted p-3 text-sm">
                {displayed.reason === "profile_stale"
                  ? "갱신 필요"
                  : "산정 불가"}{" "}
                · {reasons[displayed.reason]}
              </p>
            )
          )}
          {profile.selected &&
            displayed.status === "unavailable" &&
            ["career_required", "future_dates", "invalid_dates"].includes(
              displayed.reason,
            ) && (
              <p className="rounded-md bg-muted p-3 text-sm" role="status">
                {reasons[displayed.reason]}
              </p>
            )}
          <details
            open={!profile.selected || changed}
            className="space-y-4 rounded-lg border p-3"
          >
            <summary className="cursor-pointer font-medium text-primary">
              직무·경력 확인 및 수정
            </summary>
            {profile.facts.roles.length > 0 && (
              <ul className="space-y-1 rounded-md bg-muted p-3 text-sm">
                {profile.facts.roles.map((role) => (
                  <li key={role.role}>
                    {role.role} · {role.basis} · 분류 후보{" "}
                    {role.codes.join(", ")}
                  </li>
                ))}
              </ul>
            )}
            {(profile.facts.ranks.length > 0 ||
              profile.facts.skills.length > 0) && (
              <p className="text-sm">
                직급·업무·기술 표현 후보 ·{" "}
                {[...profile.facts.ranks, ...profile.facts.skills].join(", ")}
              </p>
            )}
            {profile.facts.recent && (
              <p className="text-sm">
                가장 최근 근무 후보 · {profile.facts.recent.period.start} ~{" "}
                {profile.facts.recent.period.end ?? "재직 중"}
                {profile.facts.recent.ranks.length > 0 &&
                  ` · ${profile.facts.recent.ranks.join(", ")}`}
              </p>
            )}
            {profile.facts.employment.length > 0 && (
              <details className="space-y-2 text-sm">
                <summary className="cursor-pointer underline">
                  원본 추출 근무 이력 보기
                </summary>
                <ul className="space-y-2">
                  {profile.facts.employment.map(
                    ({ period, company, line, quote }, index) => (
                      <li key={index} className="rounded border p-2">
                        <p>
                          {company || "회사명 확인 필요"} · {period.start} ~{" "}
                          {period.end ?? "재직 중"}
                        </p>
                        <details>
                          <summary className="cursor-pointer">
                            이력서 추출 텍스트 {line}행
                          </summary>
                          {quote && (
                            <blockquote className="whitespace-pre-wrap break-words">
                              {quote}
                            </blockquote>
                          )}
                        </details>
                      </li>
                    ),
                  )}
                </ul>
              </details>
            )}
            {profile.hasaEnabled && (
              <div className="space-y-2 rounded-md border p-3 text-sm">
                <label className="flex items-start gap-2">
                  <input
                    type="checkbox"
                    checked={allowHasa}
                    onChange={(e) => setAllowHasa(e.target.checked)}
                  />
                  정해진 직무·기술 후보와 경력 개월 수를 Hasa에 보내 후보 검토를
                  요청합니다.
                </label>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={!allowHasa || hasa.isPending}
                  onClick={() => hasa.mutate()}
                >
                  Hasa 후보 검토
                </Button>
                {hasa.isError && <p role="alert">{hasa.error.message}</p>}
                {aiCandidate && (
                  <p>
                    AI 해석 후보 · {aiCandidate.role?.role ?? "확인 필요"} ·
                    경력 기간 {aiCandidate.periods.length}건
                  </p>
                )}
                {aiCandidate?.role && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setInput({
                        ...input,
                        targetRole: aiCandidate.role!.role,
                        ncsCode: null,
                      });
                      ncsPreview.reset();
                    }}
                  >
                    직무 후보로 입력
                  </Button>
                )}
                {!!aiCandidate?.periods.length && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      setInput({
                        ...input,
                        entryLevel: false,
                        periods: aiCandidate!.periods,
                      })
                    }
                  >
                    검토된 기간으로 교체
                  </Button>
                )}
              </div>
            )}
            <div className="space-y-2">
              {!!profile.facts.roles.length && (
                <div className="space-y-1">
                  <p className="text-sm font-medium">
                    이력서에서 제안한 목표 직무
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {profile.facts.roles.map((item) => (
                      <Button
                        key={item.role}
                        type="button"
                        size="sm"
                        variant={
                          input.targetRole === item.role
                            ? "secondary"
                            : "outline"
                        }
                        onClick={() => {
                          setInput((current) => ({
                            ...current,
                            targetRole: item.role,
                            ncsCode: null,
                          }));
                          ncsPreview.reset();
                        }}
                      >
                        {item.role}
                      </Button>
                    ))}
                  </div>
                </div>
              )}

              <Label htmlFor={`salary-target-${url}`}>목표 직무 (선택)</Label>
              <Input
                id={`salary-target-${url}`}
                placeholder="예: IT 사업·전략기획"
                maxLength={120}
                value={input.targetRole ?? ""}
                onChange={(e) => {
                  setInput({
                    ...input,
                    targetRole: e.target.value,
                    ncsCode: null,
                  });
                  ncsPreview.reset();
                }}
              />
              <Label htmlFor={`salary-occupation-${url}`}>
                목표 직업 대분류 (KSCO 7차)
              </Label>
              <select
                id={`salary-occupation-${url}`}
                className="h-10 w-full rounded-md border bg-background px-3 text-sm"
                required
                value={input.occupationCode}
                onChange={(e) =>
                  setInput({ ...input, occupationCode: e.target.value })
                }
              >
                <option value="">직업 대분류 선택</option>
                {occupationOptions.map((job) => (
                  <option key={job.code} value={job.code}>
                    {job.label}
                  </option>
                ))}
              </select>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={input.entryLevel}
                onChange={(e) =>
                  setInput({
                    ...input,
                    entryLevel: e.target.checked,
                    periods: e.target.checked ? [] : input.periods,
                  })
                }
              />
              인정할 근무 경력이 없는 신입
            </label>
            {!input.entryLevel && (
              <fieldset className="space-y-2">
                <legend className="text-sm font-medium">
                  근무 기간 · 기준월 {profile.asOf}
                </legend>
                {input.periods.map((p, index) => (
                  <div
                    className="flex flex-wrap items-center gap-2"
                    key={index}
                  >
                    <Input
                      className="w-auto"
                      type="month"
                      required
                      aria-label={`시작월 ${index + 1}`}
                      value={p.start}
                      onChange={(e) =>
                        editPeriod(index, { start: e.target.value })
                      }
                    />
                    <Input
                      className="w-auto"
                      type="month"
                      required={p.end !== null}
                      disabled={p.end === null}
                      aria-label={`종료월 ${index + 1}`}
                      value={p.end ?? ""}
                      onChange={(e) =>
                        editPeriod(index, { end: e.target.value })
                      }
                    />
                    <label className="flex items-center gap-1 text-sm">
                      <input
                        type="checkbox"
                        checked={p.end === null}
                        onChange={(e) =>
                          editPeriod(index, {
                            end: e.target.checked ? null : "",
                          })
                        }
                      />{" "}
                      재직 중
                    </label>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={`근무 기간 ${index + 1} 삭제`}
                      onClick={() =>
                        setInput({
                          ...input,
                          periods: input.periods.filter((_, i) => index !== i),
                        })
                      }
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </div>
                ))}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={input.periods.length >= 40}
                  onClick={() =>
                    setInput({
                      ...input,
                      periods: [...input.periods, { start: "", end: "" }],
                    })
                  }
                >
                  <Plus className="mr-1 size-4" />
                  기간 추가
                </Button>
                {profile.facts.uncertainPeriods.length > 0 && (
                  <details className="text-sm">
                    <summary>근무 여부 확인이 필요한 날짜 후보</summary>
                    <p className="my-2 text-muted-foreground">
                      학력·프로젝트 등 다른 날짜일 수 있습니다. 실제 근무 경력에
                      해당하는 기간만 추가하세요.
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {profile.facts.uncertainPeriods.map((p, i) => (
                        <Button
                          key={i}
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={
                            input.periods.length >= 40 ||
                            input.periods.some(
                              (x) => x.start === p.start && x.end === p.end,
                            )
                          }
                          onClick={() =>
                            setInput({
                              ...input,
                              periods: [...input.periods, p],
                            })
                          }
                        >
                          {p.start} ~ {p.end ?? "재직 중"}
                        </Button>
                      ))}
                    </div>
                  </details>
                )}
              </fieldset>
            )}
            <Button
              type="submit"
              disabled={save.isPending || !input.occupationCode}
            >
              {save.isPending ? "저장 중…" : "선택 저장 및 산정"}
            </Button>
            {save.isError && (
              <p role="alert" className="text-sm text-destructive">
                {save.error.message}
              </p>
            )}
            {changed && profile.selected && (
              <p className="text-sm text-muted-foreground">
                변경값을 저장하면 연봉이 다시 계산되고 리포트와 계획은 갱신이
                필요합니다.
              </p>
            )}
          </details>
          {profile.versions.length > 0 && (
            <details className="space-y-2 text-sm">
              <summary className="cursor-pointer underline">
                근무·직무 수정 이력 보기
              </summary>
              <ul className="space-y-2">
                {profile.versions.map((version) => (
                  <li key={version.revision} className="rounded border p-2">
                    <p>
                      조건 v{version.revision} ·{" "}
                      {new Date(version.createdAt).toLocaleString("ko-KR")} ·
                      KSCO {version.selected.occupationCode}{" "}
                      {version.selected.targetRole}
                    </p>
                    <p>
                      사용자 확인 기간 ·{" "}
                      {version.selected.entryLevel
                        ? "신입"
                        : version.selected.periods
                            .map((p) => `${p.start} ~ ${p.end ?? "재직 중"}`)
                            .join(" / ")}
                    </p>
                    {version.estimate.status === "estimated" && (
                      <p>
                        계산값 {won(version.estimate.annualWon)}원 ·{" "}
                        {version.estimate.months}개월 ·{" "}
                        {version.estimate.source.year}년{" "}
                        {version.estimate.cell.row}행
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      </ReportSection>
      <ReportSection tab="ncs" detailed={detailed}>
        <section
          className="space-y-3 border-t pt-5"
          aria-label="나의 직무 역량"
        >
          <h3 className="text-lg font-semibold">나의 직무 역량</h3>
          <div className="flex gap-2">
            <Input
              aria-label="NCS 세분류 이름 또는 코드"
              placeholder="예: 경영기획"
              value={ncsSearch}
              maxLength={60}
              onChange={(e) => setNcsSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  if (ncsSearch.trim().length >= 2)
                    ncsPreview.mutate({ ncsQuery: ncsSearch });
                }
              }}
            />
            <Button
              type="button"
              variant="outline"
              disabled={ncsSearch.trim().length < 2 || ncsPreview.isPending}
              onClick={() => ncsPreview.mutate({ ncsQuery: ncsSearch })}
            >
              직무 검색
            </Button>
          </div>
          {ncsPreview.isError && <p role="alert">{ncsPreview.error.message}</p>}
          {ncs.status !== "matched" && (
            <p className="text-sm">
              {ncs.status === "dataset_unavailable"
                ? "역량 기준을 불러올 수 없습니다."
                : "관련 직무를 찾지 못했습니다."}
            </p>
          )}
          {ncs.candidates.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {ncs.candidates.map((candidate) => (
                <Button
                  key={candidate.code}
                  type="button"
                  size="sm"
                  variant={
                    ncs.selected?.code === candidate.code
                      ? "secondary"
                      : "outline"
                  }
                  onClick={() => {
                    setInput({ ...input, ncsCode: candidate.code });
                    ncsPreview.mutate({
                      ncsCode: candidate.code,
                      ...(ncsSearch.trim().length >= 2
                        ? { ncsQuery: ncsSearch }
                        : {}),
                    });
                  }}
                >
                  {candidate.label}
                </Button>
              ))}
            </div>
          )}
          {ncsPreview.data && (
            <div className="space-y-2">
              <p className="text-sm text-muted-foreground">
                직무 검색 결과입니다. 선택한 기준을 저장해 리포트에 반영할 수
                있습니다.
              </p>
              {input.ncsCode && input.occupationCode && (
                <Button
                  type="submit"
                  variant="outline"
                  disabled={save.isPending}
                >
                  분석 기준 저장
                </Button>
              )}
            </div>
          )}
          {profile.revision > 0 && !profile.versionCurrent && (
            <p className="text-sm text-amber-800">
              갱신 필요 · 이전 조건을 다시 확인해 주세요.
            </p>
          )}
          <NcsEvidence result={ncs} />
        </section>
      </ReportSection>
    </form>
  );
}
