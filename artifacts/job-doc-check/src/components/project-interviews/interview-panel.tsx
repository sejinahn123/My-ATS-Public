import { useState } from "react";
import {
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  projectInterviewApi,
  projectInterviewKeys,
  projectApi,
  listResumes,
  listCompanies,
  useGetMe,
} from "@workspace/api-client-react";
import { Link, useLocation } from "wouter";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { projectError } from "@/components/projects/project-form";
export const projectInterviewStatuses: Record<string, string> = {
  prepared: "면접 준비 완료",
  blocked: "AI 미생성",
  active: "진행 중",
  processing: "AI 생성 중",
  completed: "면접 완료",
  ended: "종료",
  failed: "생성 실패",
};
export default function ProjectInterviewPanel() {
  const { data: user } = useGetMe(),
    client = useQueryClient(),
    [, navigate] = useLocation(),
    scope = projectInterviewKeys.scope(user?.id);
  const fromReport = new URLSearchParams(window.location.search);
  const [resumeId, setResumeId] = useState(fromReport.get("resumeId") ?? ""),
    [companyId, setCompanyId] = useState(""),
    [projects, setProjects] = useState<number[]>(() =>
      [
        ...new Set(
          (fromReport.get("projects") ?? "")
            .split(",")
            .map(Number)
            .filter(
              (id) => Number.isSafeInteger(id) && id > 0 && id <= 2147483647,
            ),
        ),
      ].slice(0, 5),
    ),
    [maxQuestions, setMaxQuestions] = useState(6),
    [maxDepth, setMaxDepth] = useState(2),
    [consent, setConsent] = useState(false),
    [offset, setOffset] = useState(0);
  const config = useQuery({
    queryKey: [...scope, "config"],
    queryFn: projectInterviewApi.config,
    enabled: !!user,
  });
  const resumes = useQuery({
    queryKey: [...scope, "resumes"],
    queryFn: () => listResumes(),
    enabled: !!user,
  });
  const companies = useQuery({
    queryKey: [...scope, "companies"],
    queryFn: () => listCompanies(),
    enabled: !!user,
  });
  const projectList = useQuery({
    queryKey: [...scope, "projects"],
    queryFn: projectApi.list,
    enabled: !!user,
  });
  const files = useQueries({
    queries: projects.map((id) => ({
      queryKey: [...scope, "files", id],
      queryFn: () => projectApi.get(id),
    })),
  });
  const history = useQuery({
    queryKey: [...scope, "history", offset],
    queryFn: () => projectInterviewApi.list(offset),
    enabled: !!user,
    refetchInterval: (q) =>
      q.state.data?.sessions.some((s) => s.status === "processing")
        ? 2000
        : false,
  });
  const create = useMutation({
    mutationFn: async (start: boolean) => {
      const session = await projectInterviewApi.prepare({
        resumeId: Number(resumeId),
        ...(companyId ? { companyId: Number(companyId) } : {}),
        projectIds: projects,
        maxQuestions,
        maxFollowUpDepth: maxDepth,
      });
      if (start) {
        try {
          await projectInterviewApi.advance(session.id, session.revision);
        } catch {
          /* Result view reads the persisted failure or blocked state. */
        }
      }
      return session.id;
    },
    onSuccess: (id) => {
      void client.invalidateQueries({ queryKey: scope });
      navigate(`/interviews/project/${id}`);
    },
  });
  const ready =
    !!resumeId &&
    projects.length > 0 &&
    !files.some((q) => q.isLoading || q.isError) &&
    !create.isPending;
  const aiReady = config.data?.aiConfigured && config.data.generationEnabled;
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">
          프로젝트 검증 면접
        </h1>
        <p className="text-muted-foreground mt-2">
          실제 프로젝트 자료와 답변을 바탕으로 한 질문씩 이어가는 텍스트
          면접입니다.
        </p>
      </div>
      {config.isError && <p role="alert">{projectError(config.error)}</p>}
      {config.data && !aiReady && (
        <div role="status" className="rounded-lg border bg-muted p-4 text-sm">
          AI 미설정 또는 생성 비활성화 상태입니다. 면접 준비·저장·이전 기록
          조회는 가능하며, 가짜 질문이나 분석을 생성하지 않습니다.
        </div>
      )}
      <Card>
        <CardHeader>
          <CardTitle>1. 면접 정보</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="project-interview-resume">이력서 (필수)</Label>
            <select
              id="project-interview-resume"
              className="w-full h-10 rounded-md border bg-background px-3 text-sm"
              value={resumeId}
              onChange={(e) => setResumeId(e.target.value)}
            >
              <option value="">등록 이력서를 선택해주세요</option>
              {resumes.data?.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.title}
                </option>
              ))}
            </select>
            {resumes.isError && (
              <p role="alert">{projectError(resumes.error)}</p>
            )}
            {resumes.data?.length === 0 && (
              <p className="text-sm text-muted-foreground">
                먼저{" "}
                <Link className="text-primary underline" href="/resumes">
                  이력서를 등록
                </Link>
                해주세요.
              </p>
            )}
          </div>
          <div className="space-y-2">
            <Label htmlFor="project-interview-company">
              지원 회사 (선택 사항)
            </Label>
            <select
              id="project-interview-company"
              className="w-full h-10 rounded-md border bg-background px-3 text-sm"
              value={companyId}
              onChange={(e) => setCompanyId(e.target.value)}
            >
              <option value="">회사 선택 없이 진행</option>
              {companies.data?.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            {companies.isError && (
              <p role="alert">{projectError(companies.error)}</p>
            )}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="project-interview-count">
                전체 질문 수 (꼬리 질문 포함)
              </Label>
              <select
                id="project-interview-count"
                className="w-full h-10 rounded-md border bg-background px-3 text-sm"
                value={maxQuestions}
                onChange={(e) => setMaxQuestions(Number(e.target.value))}
              >
                {[3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
                  <option key={n} value={n}>
                    {n}개
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="project-interview-depth">
                한 주제의 꼬리 질문 최대 깊이
              </Label>
              <select
                id="project-interview-depth"
                className="w-full h-10 rounded-md border bg-background px-3 text-sm"
                value={maxDepth}
                onChange={(e) => setMaxDepth(Number(e.target.value))}
              >
                {[0, 1, 2, 3].map((n) => (
                  <option key={n} value={n}>
                    {n === 0 ? "꼬리 질문 없이 주제 전환" : `${n}단계`}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>2. 프로젝트와 증빙</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-muted-foreground">
            프로젝트를 1~5개 선택하세요. 질문마다 현재 답변에 관련된 자료를 다시
            검색합니다.
          </p>
          {projectList.isLoading && <Skeleton className="h-20" />}
          {projectList.isError && (
            <p role="alert">{projectError(projectList.error)}</p>
          )}
          {projectList.data?.projects.length === 0 && (
            <p className="text-sm">
              프로젝트가 없습니다.{" "}
              <Link href="/projects" className="text-primary underline">
                프로젝트 자료를 등록
              </Link>
              해주세요.
            </p>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            {projectList.data?.projects.map((p) => (
              <label
                key={p.id}
                className={`flex gap-3 rounded-lg border p-4 cursor-pointer ${projects.includes(p.id) ? "border-primary bg-primary/5" : ""}`}
              >
                <input
                  type="checkbox"
                  className="accent-primary mt-1"
                  checked={projects.includes(p.id)}
                  disabled={!projects.includes(p.id) && projects.length >= 5}
                  onChange={(e) =>
                    setProjects(
                      e.target.checked
                        ? [...projects, p.id]
                        : projects.filter((id) => id !== p.id),
                    )
                  }
                />
                <span className="font-medium break-all">{p.name}</span>
              </label>
            ))}
          </div>
          {files.map((query, i) => (
            <div
              key={projects[i]}
              className="rounded-lg bg-muted p-3 text-sm space-y-2"
            >
              <p className="font-medium">
                {query.data?.project.name || "자료 확인 중…"}
              </p>
              {query.isError && <p role="alert">{projectError(query.error)}</p>}
              {query.data?.files.length === 0 && <p>첨부 자료가 없습니다.</p>}
              {query.data?.files.map((file) => (
                <div
                  key={file.id}
                  className="flex flex-wrap justify-between gap-2"
                >
                  <span className="break-all">{file.originalName}</span>
                  <span className="text-muted-foreground">
                    {file.status === "ready"
                      ? "추출 완료"
                      : file.status === "needs_processing"
                        ? "추가 처리 필요"
                        : file.status === "failed"
                          ? "추출 실패"
                          : "처리 중"}{" "}
                    · {file.segmentCount}개 구간
                  </span>
                </div>
              ))}
              <Link
                href={`/projects/${projects[i]}`}
                className="text-primary underline"
              >
                첨부 자료 확인
              </Link>
            </div>
          ))}
        </CardContent>
      </Card>
      <Card>
        <CardContent className="pt-6 space-y-4">
          <p className="text-sm text-muted-foreground">
            준비·저장은 AI를 호출하지 않습니다. 질문 생성·답변 분석 요청 시
            이력서, 회사 정보, 증빙 발췌와 실제 대화가 설정된 AI 공급자로
            전송되며 비용이 발생할 수 있습니다.
          </p>
          <p className="text-xs text-muted-foreground">
            원문과 발췌·대화 사본은 면접 기록에 따로 저장됩니다. 원본 자료 삭제
            후 남은 사본은 면접 기록에서 별도로 삭제할 수 있습니다.
          </p>
          <label className="flex items-start gap-3 text-sm">
            <input
              type="checkbox"
              className="mt-1 accent-primary"
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
            />
            <span>자료와 답변의 외부 AI 전송 및 생성 비용을 확인했습니다.</span>
          </label>
          {create.isError && (
            <p role="alert" className="text-destructive">
              {projectError(create.error)}
            </p>
          )}
          <div className="flex flex-wrap gap-3">
            <Button
              variant="outline"
              disabled={!ready}
              onClick={() => create.mutate(false)}
            >
              {create.isPending ? "처리 중…" : "면접 준비 및 저장"}
            </Button>
            <Button
              disabled={!ready || !aiReady || !consent}
              onClick={() => create.mutate(true)}
            >
              프로젝트 검증 면접 시작
            </Button>
          </div>
        </CardContent>
      </Card>
      <section className="space-y-3">
        <h2 className="text-xl font-semibold">이전 프로젝트 검증 면접</h2>
        {history.isError && <p role="alert">{projectError(history.error)}</p>}
        {history.data?.sessions.length === 0 && (
          <p className="text-sm text-muted-foreground">
            저장된 프로젝트 검증 면접이 없습니다.
          </p>
        )}
        {history.data?.sessions.map((s) => (
          <Link
            key={s.id}
            href={`/interviews/project/${s.id}`}
            className="block"
          >
            <Card className="hover:border-primary">
              <CardContent className="p-4 flex flex-wrap justify-between items-center gap-3">
                <span className="font-medium break-all">{s.title}</span>
                <div className="flex gap-3 items-center text-sm">
                  <Badge
                    variant={s.status === "completed" ? "success" : "secondary"}
                  >
                    {projectInterviewStatuses[s.status]}
                  </Badge>
                  <span>
                    {s.questionCount} / {s.maxQuestions}개 질문
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {new Date(s.createdAt).toLocaleDateString("ko-KR")}
                  </span>
                </div>
              </CardContent>
            </Card>
          </Link>
        ))}
        {history.data && history.data.total > 20 && (
          <div className="flex gap-3">
            <Button
              variant="outline"
              disabled={offset === 0}
              onClick={() => setOffset(Math.max(0, offset - 20))}
            >
              이전
            </Button>
            <Button
              variant="outline"
              disabled={offset + 20 >= history.data.total}
              onClick={() => setOffset(offset + 20)}
            >
              다음
            </Button>
          </div>
        )}
      </section>
    </div>
  );
}
