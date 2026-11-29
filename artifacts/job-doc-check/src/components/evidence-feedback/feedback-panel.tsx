import { useState } from "react";
import {
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  feedbackApi,
  feedbackKeys,
  projectApi,
  listResumes,
  useGetMe,
  type FeedbackInput,
} from "@workspace/api-client-react";
import { Link, useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { projectError } from "@/components/projects/project-form";
import { FileSearch, Loader2 } from "lucide-react";

export const feedbackStatusLabels: Record<string, string> = {
  prepared: "분석 준비 완료",
  blocked: "AI 미생성",
  processing: "AI 분석 중",
  completed: "피드백 생성 완료",
  failed: "생성 실패",
};
export default function FeedbackPanel() {
  const { data: user } = useGetMe(),
    client = useQueryClient(),
    [, navigate] = useLocation();
  const scope = feedbackKeys.scope(user?.id);
  const [source, setSource] = useState<FeedbackInput["source"]>("resume");
  const [resumeId, setResumeId] = useState(""),
    [text, setText] = useState(""),
    [selected, setSelected] = useState<number[]>([]),
    [consent, setConsent] = useState(false),
    [offset, setOffset] = useState(0);
  const config = useQuery({
    queryKey: [...scope, "config"],
    queryFn: feedbackApi.config,
    enabled: !!user,
  });
  const resumes = useQuery({
    queryKey: [...scope, "resumes"],
    queryFn: () => listResumes(),
    enabled: !!user,
  });
  const projects = useQuery({
    queryKey: [...scope, "projects"],
    queryFn: projectApi.list,
    enabled: !!user,
  });
  const history = useQuery({
    queryKey: [...scope, "history", offset],
    queryFn: () => feedbackApi.list(offset),
    enabled: !!user,
    refetchInterval: (q) =>
      q.state.data?.analyses.some((a) => a.status === "processing")
        ? 3000
        : false,
  });
  const attachments = useQueries({
    queries: selected.map((id) => ({
      queryKey: [...scope, "project", id],
      queryFn: () => projectApi.get(id),
    })),
  });
  const create = useMutation({
    mutationFn: async (generate: boolean) => {
      const analysis = await feedbackApi.prepare({
        source,
        ...(resumeId ? { resumeId: Number(resumeId) } : {}),
        ...(source === "manual" ? { documentText: text } : {}),
        projectIds: selected,
      });
      if (generate) {
        try {
          await feedbackApi.generate(analysis.id);
        } catch {
          /* The server records blocked/failed state for the result view. */
        }
      }
      return analysis.id;
    },
    onSuccess: (id) => {
      void client.invalidateQueries({ queryKey: scope });
      navigate(`/analyses/evidence/${id}`);
    },
  });
  const ready =
    selected.length > 0 &&
    (source === "manual" ? !!text.trim() : !!resumeId) &&
    !attachments.some((q) => q.isLoading || q.isError) &&
    !create.isPending;
  const aiReady =
    !!config.data?.aiConfigured && !!config.data?.generationEnabled;
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">
          증빙 기반 상세 피드백
        </h1>
        <p className="text-muted-foreground mt-2">
          문장과 프로젝트 근거를 비교해 확인할 정보와 개선 방향을 찾습니다.
        </p>
      </div>
      {config.isLoading && <Skeleton className="h-12" />}
      {config.isError && <p role="alert">{projectError(config.error)}</p>}
      {config.data && !aiReady && (
        <div role="status" className="rounded-lg border bg-muted p-4 text-sm">
          {!config.data.generationEnabled
            ? "이 서버의 상세 피드백 AI 호출이 비활성화되어 있습니다."
            : "AI API 키가 설정되지 않았습니다."}{" "}
          문서 분할·근거 검색 결과를 저장하고 조회할 수 있습니다. AI 피드백이
          생성된 것처럼 표시하지 않습니다.
        </div>
      )}
      <Card>
        <CardHeader>
          <CardTitle>1. 분석할 원문</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="feedback-source">문서 종류</Label>
            <select
              id="feedback-source"
              className="flex h-10 w-full rounded-md border bg-background px-3 text-sm"
              value={source}
              onChange={(e) =>
                setSource(e.target.value as FeedbackInput["source"])
              }
            >
              <option value="resume">등록 이력서 본문</option>
              <option value="cover_letter">등록 자기소개서</option>
              <option value="combined">등록 이력서와 자기소개서</option>
              <option value="manual">직접 입력한 문서</option>
            </select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="feedback-resume">
              등록 이력서 {source === "manual" ? "(선택 사항)" : "(필수)"}
            </Label>
            <select
              id="feedback-resume"
              className="flex h-10 w-full rounded-md border bg-background px-3 text-sm"
              value={resumeId}
              onChange={(e) => setResumeId(e.target.value)}
            >
              <option value="">이력서를 선택해주세요</option>
              {resumes.data?.map((resume) => (
                <option key={resume.id} value={resume.id}>
                  {resume.title}
                </option>
              ))}
            </select>
            {resumes.isError && (
              <p role="alert">{projectError(resumes.error)}</p>
            )}
            {resumes.data?.length === 0 && (
              <p className="text-sm text-muted-foreground">
                등록한 이력서가 없습니다.{" "}
                <Link href="/resumes" className="text-primary underline">
                  이력서 등록
                </Link>{" "}
                또는 직접 입력을 사용하세요.
              </p>
            )}
          </div>
          {source === "manual" && (
            <div className="space-y-2">
              <Label htmlFor="feedback-document">분석할 원문</Label>
              <Textarea
                id="feedback-document"
                rows={10}
                maxLength={20000}
                placeholder="자기소개서나 검토할 문서 원문을 입력해주세요."
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                {text.length.toLocaleString()} / 20,000자 · 입력한 내용은 분석
                기록에 저장됩니다.
              </p>
            </div>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>2. 관련 프로젝트 선택</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-muted-foreground">
            프로젝트를 1~5개 선택하세요. 추출된 텍스트가 있는 파일의 관련 구간을
            사용합니다.
          </p>
          {projects.isLoading && <Skeleton className="h-20" />}
          {projects.isError && (
            <p role="alert">{projectError(projects.error)}</p>
          )}
          {projects.data?.projects.length === 0 && (
            <p className="text-sm text-muted-foreground">
              등록된 프로젝트가 없습니다.{" "}
              <Link href="/projects" className="text-primary underline">
                프로젝트 자료 등록
              </Link>
            </p>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            {projects.data?.projects.map((project) => (
              <label
                key={project.id}
                className={`flex items-start gap-3 rounded-lg border p-4 cursor-pointer ${selected.includes(project.id) ? "border-primary bg-primary/5" : ""}`}
              >
                <input
                  type="checkbox"
                  className="mt-1 accent-primary"
                  checked={selected.includes(project.id)}
                  disabled={
                    !selected.includes(project.id) && selected.length >= 5
                  }
                  onChange={(e) =>
                    setSelected(
                      e.target.checked
                        ? [...selected, project.id]
                        : selected.filter((id) => id !== project.id),
                    )
                  }
                />
                <span className="min-w-0">
                  <span className="block font-medium break-all">
                    {project.name}
                  </span>
                  <span className="text-sm text-muted-foreground break-all line-clamp-2">
                    {project.description}
                  </span>
                </span>
              </label>
            ))}
          </div>
          {attachments.map((query, index) => (
            <section
              key={selected[index]}
              className="rounded-lg bg-muted p-3 text-sm space-y-2"
            >
              <p className="font-medium">
                {query.data?.project.name || "첨부 자료 확인 중…"}
              </p>
              {query.isError && <p role="alert">{projectError(query.error)}</p>}
              {query.data?.files.length === 0 && <p>등록된 파일이 없습니다.</p>}
              <ul className="space-y-1">
                {query.data?.files.map((file) => (
                  <li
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
                  </li>
                ))}
              </ul>
              <Link
                href={`/projects/${selected[index]}`}
                className="text-primary underline"
              >
                프로젝트 자료 확인
              </Link>
            </section>
          ))}
        </CardContent>
      </Card>
      <Card>
        <CardContent className="pt-6 space-y-4">
          <p className="text-sm text-muted-foreground">
            분석 준비는 문서 분할과 근거 검색·저장만 수행합니다. AI 생성 시
            원문과 선택된 근거 발췌가 관리자 설정의 AI 공급자로 전송되며 비용이
            발생할 수 있습니다.
          </p>
          <p className="text-xs text-muted-foreground">
            분석 기록에는 원문과 근거 발췌의 사본이 저장됩니다. 이력서나
            프로젝트 자료를 삭제한 뒤에도 남아 있는 사본은 해당 분석 기록에서
            별도로 삭제할 수 있습니다.
          </p>
          <label className="flex items-start gap-3 text-sm">
            <input
              type="checkbox"
              className="mt-1 accent-primary"
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
            />
            <span>
              원문과 선택된 증빙 발췌의 외부 AI 전송 및 생성 요청을
              확인했습니다.
            </span>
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
              {create.isPending && (
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
              )}
              분석 준비 및 저장
            </Button>
            <Button
              disabled={!ready || !aiReady || !consent}
              onClick={() => create.mutate(true)}
            >
              <FileSearch className="w-4 h-4 mr-2" />
              {create.isPending ? "처리 중…" : "상세 피드백 생성"}
            </Button>
          </div>
        </CardContent>
      </Card>
      <section className="space-y-3">
        <h2 className="text-xl font-semibold">저장된 상세 피드백</h2>
        {history.isError && <p role="alert">{projectError(history.error)}</p>}
        {history.data?.analyses.length === 0 && (
          <p className="text-muted-foreground text-sm">
            저장된 상세 피드백 기록이 없습니다.
          </p>
        )}
        {history.data?.analyses.map((analysis) => (
          <Link
            key={analysis.id}
            href={`/analyses/evidence/${analysis.id}`}
            className="block"
          >
            <Card className="hover:border-primary">
              <CardContent className="p-4 flex flex-wrap items-center justify-between gap-3">
                <span className="break-all font-medium">{analysis.title}</span>
                <div className="flex items-center gap-3">
                  <Badge
                    variant={
                      analysis.status === "completed"
                        ? "success"
                        : analysis.status === "failed"
                          ? "destructive"
                          : "secondary"
                    }
                  >
                    {feedbackStatusLabels[analysis.status]}
                  </Badge>
                  <span className="text-xs text-muted-foreground">
                    {new Date(analysis.createdAt).toLocaleDateString("ko-KR")}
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
