import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  projectInterviewApi,
  projectInterviewKeys,
  projectApi,
  useGetMe,
  type ProjectInterviewSession,
  type ProjectInterviewTurn,
  type EvidenceCandidate,
  type VerifiedCitation,
} from "@workspace/api-client-react";
import { Link, useParams, useLocation } from "wouter";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogTrigger,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
  AlertDialogAction,
} from "@/components/ui/alert-dialog";
import { projectError } from "@/components/projects/project-form";
import { projectInterviewStatuses } from "./interview-panel";
const topics: Record<string, string> = {
  role: "담당 역할",
  technology: "기술 선택",
  implementation: "구현 방법",
  problem_solving: "문제 해결",
  evaluation: "실험·평가",
  results: "성과 근거",
  limitations: "한계·개선",
};
const assessments: Record<string, string> = {
  insufficient: "증빙 부족",
  needs_confirmation: "추가 확인 필요",
  possible_mismatch: "불일치 가능성",
  supported: "연결된 근거 있음",
};
function sourceLabel(
  value: Pick<EvidenceCandidate, "originalName" | "location">,
) {
  const l = value.location;
  return [
    value.originalName,
    l.page && `${l.page}페이지`,
    l.slide && `${l.slide}슬라이드`,
    l.cell && `${l.cell}번 셀`,
    `${l.lineStart}–${l.lineEnd}줄`,
  ]
    .filter(Boolean)
    .join(" · ");
}
type Reference = {
  source: EvidenceCandidate | VerifiedCitation;
  purpose: "prepared" | "question" | "feedback";
  turnId?: string;
};
export default function ProjectInterviewSessionPage() {
  const { id = "" } = useParams<{ id: string }>(),
    { data: user } = useGetMe(),
    client = useQueryClient(),
    [, navigate] = useLocation(),
    key = projectInterviewKeys.detail(user?.id, id);
  const [draft, setDraft] = useState(""),
    [consent, setConsent] = useState(false),
    [reference, setReference] = useState<Reference | null>(null);
  const [editing, setEditing] = useState<{
      turn: ProjectInterviewTurn;
      revision: number;
    } | null>(null),
    [editText, setEditText] = useState(""),
    [discard, setDiscard] = useState(false);
  const query = useQuery({
    queryKey: key,
    queryFn: () => projectInterviewApi.get(id),
    enabled: !!user,
    retry: false,
    refetchInterval: (q) =>
      q.state.data?.status === "processing" ? 2000 : false,
  });
  const config = useQuery({
    queryKey: [...projectInterviewKeys.scope(user?.id), "config"],
    queryFn: projectInterviewApi.config,
    enabled: !!user,
  });
  const last = query.data?.turns.at(-1);
  useEffect(() => {
    setDraft(last?.answerText || "");
  }, [last?.id, last?.answerRevision]);
  const refresh = () =>
    client.invalidateQueries({
      queryKey: projectInterviewKeys.scope(user?.id),
    });
  const accepted = (data: ProjectInterviewSession) => {
    client.setQueryData(key, data);
    void refresh();
  };
  const save = useMutation({
    mutationFn: () =>
      projectInterviewApi.answer(id, last!.id, {
        text: draft,
        expectedRevision: query.data!.revision,
        discardFollowing: false,
        inputMode: "text",
      }),
    onSuccess: accepted,
    onError: () => {
      void refresh();
    },
  });
  const advance = useMutation({
    mutationFn: async () => {
      let session = query.data!;
      if (last && draft.trim() !== last.answerText)
        session = await projectInterviewApi.answer(id, last.id, {
          text: draft,
          expectedRevision: session.revision,
          discardFollowing: false,
          inputMode: "text",
        });
      return projectInterviewApi.advance(id, session.revision);
    },
    onSuccess: accepted,
    onError: () => {
      void refresh();
    },
  });
  const edit = useMutation({
    mutationFn: () =>
      projectInterviewApi.answer(id, editing!.turn.id, {
        text: editText,
        expectedRevision: editing!.revision,
        discardFollowing: discard,
        inputMode: "text",
      }),
    onSuccess: (data) => {
      setEditing(null);
      accepted(data);
    },
    onError: () => {
      void refresh();
    },
  });
  const end = useMutation({
    mutationFn: () => projectInterviewApi.end(id, query.data!.revision),
    onSuccess: accepted,
    onError: () => {
      void refresh();
    },
  });
  const remove = useMutation({
    mutationFn: () => projectInterviewApi.delete(id, query.data!.revision),
    onSuccess: () => {
      void refresh();
      navigate("/interviews?mode=project");
    },
  });
  const sourceQuery = useQuery({
    queryKey: [
      ...key,
      "source",
      query.data?.revision,
      reference?.purpose,
      reference?.turnId,
      reference?.source.segmentId,
    ],
    queryFn: () =>
      projectInterviewApi.source(
        id,
        reference!.source.segmentId,
        reference!.purpose,
        reference?.turnId,
      ),
    enabled: !!reference && !!user,
    retry: false,
    staleTime: 0,
  });
  if (query.isError)
    return (
      <div role="alert" className="space-y-4">
        <p>{projectError(query.error)}</p>
        <Link href="/interviews?mode=project">
          <Button variant="outline">면접 목록</Button>
        </Link>
      </div>
    );
  if (!query.data) return <Skeleton className="h-64" />;
  const session = query.data,
    busy = session.status === "processing" || advance.isPending,
    closed = session.status === "ended" || session.status === "completed";
  const pending = busy || save.isPending || end.isPending || edit.isPending;
  const canAI =
    !!config.data?.aiConfigured &&
    !!config.data.generationEnabled &&
    consent &&
    !closed &&
    !pending;
  const openEdit = (turn: ProjectInterviewTurn) => {
    edit.reset();
    setEditing({ turn, revision: session.revision });
    setEditText(turn.answerText || "");
    setDiscard(false);
  };
  const openSource = (
    source: EvidenceCandidate | VerifiedCitation,
    purpose: Reference["purpose"],
    turnId?: string,
  ) => setReference({ source, purpose, turnId });
  const needsDiscard =
    !!editing &&
    (editing.turn.ordinal < session.turns.length ||
      !!editing.turn.feedback ||
      session.status === "processing");
  const citations = (
    values: VerifiedCitation[],
    purpose: "question" | "feedback",
    turnId: string,
  ) => (
    <div className="space-y-2">
      {values.map((c, i) => (
        <div
          key={`${c.segmentId}-${i}`}
          className="rounded-md border bg-muted/50 p-3 text-sm space-y-2"
        >
          <p className="text-xs text-primary break-all">
            {c.projectName} · {sourceLabel(c)}
          </p>
          <blockquote className="whitespace-pre-wrap break-all">
            {c.quote}
          </blockquote>
          {c.availability !== "available" && (
            <p className="text-destructive text-xs">
              삭제되거나 변경된 자료입니다. 저장 당시 인용을 표시합니다.
            </p>
          )}
          <Button
            size="sm"
            variant="outline"
            disabled={c.availability !== "available"}
            onClick={() => openSource(c, purpose, turnId)}
          >
            근거 원문 확인
          </Button>
        </div>
      ))}
    </div>
  );
  return (
    <div className="space-y-6 min-w-0">
      <Link
        href="/interviews?mode=project"
        className="text-sm text-primary underline"
      >
        프로젝트 검증 면접 목록
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-bold tracking-tight">
          프로젝트 검증 면접
        </h1>
        <Badge
          variant={session.status === "completed" ? "success" : "secondary"}
        >
          {projectInterviewStatuses[session.status]}
        </Badge>
      </div>
      <p className="text-sm text-muted-foreground">
        {session.resumeSnapshot.title} ·{" "}
        {session.companySnapshot?.name || "지원 회사 선택 없음"} · 질문{" "}
        {session.turns.length} / {session.maxQuestions}개 · 꼬리 질문 최대{" "}
        {session.maxFollowUpDepth}단계
      </p>
      {session.companySnapshot?.contextLimited && (
        <p className="text-xs text-muted-foreground">
          긴 회사 설명은 제한된 범위만 면접 맥락에 사용합니다.
        </p>
      )}
      {session.errorMessage && (
        <div
          role="status"
          className="rounded-lg border bg-muted p-4 text-sm space-y-1"
        >
          <p>{session.errorMessage}</p>
          <p className="text-xs text-muted-foreground">
            처리 코드: {session.errorCode}
          </p>
        </div>
      )}
      <div className="rounded-lg border p-4 text-sm text-muted-foreground space-y-2">
        {session.initialRetrieval.notes.map((note, i) => (
          <p key={i}>{note}</p>
        ))}
        <p>
          원문 인용은 자료의 존재·소유권·문자열 일치를 확인하며, 경력의 거짓이나
          성과의 인과관계를 확정하지 않습니다.
        </p>
      </div>
      {!closed && (
        <Card>
          <CardContent className="pt-6 space-y-3">
            <label className="flex items-start gap-3 text-sm">
              <input
                type="checkbox"
                className="mt-1 accent-primary"
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
              />
              <span>
                이력서·회사 정보·근거 발췌와 실제 대화를 설정된 AI 공급자로
                전송하며 비용이 발생할 수 있음을 확인했습니다.
              </span>
            </label>
            {config.data &&
              (!config.data.aiConfigured || !config.data.generationEnabled) && (
                <p className="text-sm text-muted-foreground">
                  AI 미설정 또는 생성 비활성화 상태입니다. 기존 질문의 답변은
                  저장할 수 있지만 가짜 질문이나 분석은 생성하지 않습니다.
                </p>
              )}
            {config.isError && <p role="alert">{projectError(config.error)}</p>}
          </CardContent>
        </Card>
      )}
      <section className="space-y-5" aria-label="프로젝트 면접 대화 기록">
        {!session.turns.length && (
          <Card>
            <CardContent className="py-12 text-center space-y-3">
              <h2 className="font-semibold">
                첫 질문이 아직 생성되지 않았습니다.
              </h2>
              <p className="text-sm text-muted-foreground">
                면접 준비만 저장되어 있습니다. 유효한 AI 설정과 전송 확인 후 첫
                질문을 요청하세요.
              </p>
              {!closed && (
                <Button disabled={!canAI} onClick={() => advance.mutate()}>
                  첫 질문 생성
                </Button>
              )}
            </CardContent>
          </Card>
        )}
        {session.turns.map((turn) => (
          <Card key={turn.id} className="min-w-0">
            <CardHeader className="space-y-3">
              <div className="flex flex-wrap gap-2">
                <Badge variant="outline">질문 {turn.ordinal}</Badge>
                <Badge variant="secondary">{topics[turn.question.topic]}</Badge>
                {turn.depth > 0 && (
                  <Badge variant="outline">꼬리 질문 · 깊이 {turn.depth}</Badge>
                )}
                {turn.questionGenerationSource === "test_mock" && (
                  <Badge variant="warning">테스트용 모의 질문</Badge>
                )}
              </div>
              <CardTitle className="text-lg whitespace-pre-wrap break-all leading-relaxed">
                {turn.question.text}
              </CardTitle>
              {turn.question.basedOnAnswerQuote && (
                <p className="text-xs text-muted-foreground break-all">
                  직전 답변 연결: “{turn.question.basedOnAnswerQuote}”
                </p>
              )}
              <p className="text-sm text-muted-foreground break-all">
                {turn.transitionReason}
              </p>
            </CardHeader>
            <CardContent className="space-y-5">
              <details>
                <summary className="text-sm text-primary cursor-pointer">
                  질문의 의도와 참고 근거
                </summary>
                <p className="text-sm my-3 whitespace-pre-wrap break-all">
                  {turn.question.intent}
                </p>
                {citations(turn.question.citations, "question", turn.id)}
              </details>
              <div className="rounded-lg bg-primary/5 p-4 space-y-2">
                <div className="flex flex-wrap justify-between gap-2">
                  <h3 className="font-semibold text-sm">내 답변</h3>
                  {session.status !== "ended" && turn.answerText && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={pending}
                      onClick={() => openEdit(turn)}
                    >
                      답변 수정
                    </Button>
                  )}
                </div>
                <p
                  className="text-sm whitespace-pre-wrap break-all"
                  data-testid={`answer-${turn.ordinal}`}
                >
                  {turn.answerText || "아직 저장한 답변이 없습니다."}
                </p>
                {turn.answerText && (
                  <p className="text-xs text-muted-foreground">
                    답변 버전 {turn.answerRevision}
                  </p>
                )}
              </div>
              {turn.feedback ? (
                <section className="space-y-4 rounded-lg border p-4 break-words">
                  <div className="flex flex-wrap gap-2">
                    <h3 className="font-semibold">답변 피드백</h3>
                    <Badge variant="outline">
                      {assessments[turn.feedback.evidenceAssessment]}
                    </Badge>
                    {turn.feedbackGenerationSource === "test_mock" && (
                      <Badge variant="warning">테스트용 모의 피드백</Badge>
                    )}
                  </div>
                  <p className="text-sm">
                    <span className="font-medium">질문 의도: </span>
                    {turn.feedback.questionIntent}
                  </p>
                  <p className="text-sm">
                    {turn.feedback.addressed === "addressed"
                      ? "질문에 답한 내용을 중심으로 검토했습니다."
                      : turn.feedback.addressed === "partial"
                        ? "질문에 대한 일부 설명을 보완할 필요가 있습니다."
                        : "질문과 연결되는 구체적인 설명을 추가로 확인해야 합니다."}
                  </p>
                  <blockquote className="text-sm border-l-2 border-primary pl-3 whitespace-pre-wrap break-all">
                    {turn.feedback.answerQuote}
                  </blockquote>
                  <p className="text-sm whitespace-pre-wrap break-all">
                    {turn.feedback.explanation}
                  </p>
                  <Guides
                    title="잘 설명한 부분"
                    values={turn.feedback.strengths}
                  />
                  <Guides
                    title="구체성이 부족하거나 확인할 부분"
                    values={turn.feedback.specificsToClarify}
                  />
                  <Guides
                    title="직접 개선할 방향"
                    values={turn.feedback.suggestions}
                  />
                  {turn.feedback.inconsistencies.map((item, i) => (
                    <div
                      key={i}
                      className="rounded-md bg-muted p-3 text-sm space-y-2"
                    >
                      <p className="font-medium">앞선 답변과 추가 확인 필요</p>
                      <p className="break-all">이전: {item.previousQuote}</p>
                      <p className="break-all">현재: {item.currentQuote}</p>
                      <p>{item.explanation}</p>
                    </div>
                  ))}
                  {turn.feedback.citations.length ? (
                    citations(turn.feedback.citations, "feedback", turn.id)
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      연결된 증빙 인용이 없습니다. 검색 범위 내 증빙 부족과 실제
                      경험의 거짓 여부는 구분해야 합니다.
                    </p>
                  )}
                </section>
              ) : (
                <p className="text-sm text-muted-foreground">
                  이 답변의 AI 피드백은 아직 생성되지 않았습니다.
                </p>
              )}
            </CardContent>
          </Card>
        ))}
      </section>
      {last && !closed && (
        <Card>
          <CardHeader>
            <CardTitle>현재 질문에 답변하기</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <Label htmlFor="project-interview-answer">텍스트 답변</Label>
            <Textarea
              id="project-interview-answer"
              rows={6}
              value={draft}
              maxLength={4000}
              disabled={pending}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="본인이 수행한 역할, 방법과 확인 가능한 근거를 자신의 말로 설명해주세요."
            />
            <p className="text-xs text-muted-foreground">
              {draft.length.toLocaleString()} / 4,000자 · 대화 답변 합계 최대
              24,000자
            </p>
            <div className="flex flex-wrap gap-3">
              <Button
                variant="outline"
                disabled={!draft.trim() || pending}
                onClick={() => save.mutate()}
              >
                답변만 저장
              </Button>
              <Button
                disabled={!draft.trim() || !canAI}
                onClick={() => advance.mutate()}
              >
                {busy
                  ? "AI 처리 중…"
                  : session.turns.length >= session.maxQuestions
                    ? "마지막 답변 분석·면접 완료"
                    : "답변 분석 및 다음 질문"}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
      {(save.isError || advance.isError || end.isError || remove.isError) && (
        <p role="alert" className="text-sm text-destructive">
          {projectError(
            save.error || advance.error || end.error || remove.error,
          )}
        </p>
      )}
      {closed && (
        <div className="rounded-lg border bg-muted p-4 text-sm">
          {session.status === "completed"
            ? "전체 질문에 대한 면접이 완료되었습니다."
            : "면접을 종료했습니다. 저장된 대화 기록을 확인할 수 있습니다."}{" "}
          피드백이 없는 답변은 생성 완료로 표시하지 않습니다.
        </div>
      )}
      <div className="flex flex-wrap gap-3">
        {!closed && (
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="outline" disabled={end.isPending}>
                면접 종료
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>면접을 종료하시겠습니까?</AlertDialogTitle>
                <AlertDialogDescription>
                  저장된 대화는 유지되며 이후 답변을 수정할 수 없습니다. 생성 중
                  요청이 있다면 결과는 폐기되지만 이미 전송된 요청의 비용이
                  발생할 수 있습니다.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>취소</AlertDialogCancel>
                <AlertDialogAction onClick={() => end.mutate()}>
                  종료
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        )}
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button variant="outline" disabled={pending || remove.isPending}>
              면접 기록 삭제
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>면접 기록을 삭제하시겠습니까?</AlertDialogTitle>
              <AlertDialogDescription>
                대화와 저장된 자료 사본을 삭제합니다. 이력서와 프로젝트 원본은
                유지됩니다.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>취소</AlertDialogCancel>
              <AlertDialogAction onClick={() => remove.mutate()}>
                삭제
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
      <details className="rounded-lg border p-4">
        <summary className="cursor-pointer font-medium">
          준비 당시 검색된 자료
        </summary>
        <div className="mt-4 space-y-3">
          {session.initialCandidates.length === 0 && (
            <p className="text-sm">읽을 수 있는 자료가 없습니다.</p>
          )}
          {session.initialCandidates.map((c) => (
            <div key={c.segmentId} className="text-sm space-y-2">
              <p className="text-primary break-all">
                {c.projectName} · {sourceLabel(c)}
              </p>
              <pre className="whitespace-pre-wrap break-all">{c.text}</pre>
              <Button
                size="sm"
                variant="outline"
                onClick={() => openSource(c, "prepared")}
              >
                현재 원문 확인
              </Button>
            </div>
          ))}
        </div>
      </details>
      <Dialog
        open={!!editing}
        onOpenChange={(open) => {
          if (!open) setEditing(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>답변 수정</DialogTitle>
            <DialogDescription>
              답변을 바꾸면 해당 AI 피드백과 이후 질문·답변이 삭제되고, 바뀐
              답변으로 다시 생성해야 합니다. 완료된 면접도 다시 진행 상태가 될
              수 있습니다.
            </DialogDescription>
          </DialogHeader>
          <Textarea
            aria-label="수정할 답변"
            rows={7}
            value={editText}
            maxLength={4000}
            onChange={(e) => setEditText(e.target.value)}
          />
          {needsDiscard && (
            <label className="flex items-start gap-3 text-sm">
              <input
                type="checkbox"
                checked={discard}
                onChange={(e) => setDiscard(e.target.checked)}
                className="mt-1 accent-primary"
              />
              <span>해당 피드백과 이후 질문·답변의 삭제를 확인했습니다.</span>
            </label>
          )}
          {edit.isError && <p role="alert">{projectError(edit.error)}</p>}
          <Button
            disabled={
              !editText.trim() || edit.isPending || (needsDiscard && !discard)
            }
            onClick={() => edit.mutate()}
          >
            수정 답변 저장
          </Button>
        </DialogContent>
      </Dialog>
      <Dialog
        open={!!reference}
        onOpenChange={(open) => {
          if (!open) setReference(null);
        }}
      >
        <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>면접 근거 원문 확인</DialogTitle>
            <DialogDescription>
              {reference ? sourceLabel(reference.source) : ""}
            </DialogDescription>
          </DialogHeader>
          {sourceQuery.isFetching && <Skeleton className="h-32" />}
          {sourceQuery.isError && (
            <p role="alert">{projectError(sourceQuery.error)}</p>
          )}
          {sourceQuery.data &&
            sourceQuery.isSuccess &&
            !sourceQuery.isFetching && (
              <div className="space-y-4">
                <p className="text-xs text-muted-foreground">
                  현재 DB의 소유권·자료 해시·추출 구간과 대조했습니다.
                </p>
                <pre className="rounded-lg bg-muted p-4 text-sm whitespace-pre-wrap break-all">
                  {sourceQuery.data.text}
                </pre>
                <div className="flex flex-wrap gap-3">
                  <Link
                    className="text-primary underline text-sm"
                    href={`/projects/${sourceQuery.data.projectId}`}
                  >
                    프로젝트 자료 보기
                  </Link>
                  <a
                    className="text-primary underline text-sm"
                    href={projectApi.downloadUrl(
                      sourceQuery.data.projectId,
                      sourceQuery.data.fileId,
                    )}
                  >
                    원본 다운로드
                  </a>
                </div>
              </div>
            )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
function Guides({ title, values }: { title: string; values: string[] }) {
  return (
    <div className="space-y-2 text-sm">
      <h4 className="font-semibold">{title}</h4>
      {values.length ? (
        <ul className="list-disc pl-5 space-y-1 break-all">
          {values.map((v, i) => (
            <li key={i}>{v}</li>
          ))}
        </ul>
      ) : (
        <p className="text-muted-foreground">별도로 지적된 내용이 없습니다.</p>
      )}
    </div>
  );
}
