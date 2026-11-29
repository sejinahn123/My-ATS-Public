import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  feedbackApi,
  feedbackKeys,
  projectApi,
  useGetMe,
  type VerifiedFeedbackItem,
  type EvidenceCandidate,
  type VerifiedCitation,
} from "@workspace/api-client-react";
import { Link, useParams, useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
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
import { feedbackStatusLabels } from "./feedback-panel";

const categoryLabels: Record<string, string> = {
  specificity: "표현의 구체성",
  role_clarity: "역할·수행 작업",
  evidence_gap: "증빙 부족",
  possible_mismatch: "불일치 가능성",
  supported: "근거 확인",
  missing_detail: "추가할 중요 내용",
};
const assessmentLabels: Record<string, string> = {
  not_required: "표현 검토",
  insufficient: "검색 범위 내 증빙 부족",
  needs_confirmation: "추가 확인 필요",
  possible_mismatch: "불일치 가능성",
  supported: "인용 근거 있음",
};
export function feedbackSourceLabel(
  source: Pick<EvidenceCandidate, "originalName" | "location">,
) {
  const l = source.location;
  return [
    source.originalName,
    l.page ? `${l.page}페이지` : null,
    l.slide ? `${l.slide}슬라이드` : null,
    l.cell ? `${l.cell}번 셀` : null,
    `${l.lineStart}–${l.lineEnd}줄`,
  ]
    .filter(Boolean)
    .join(" · ");
}
export function HighlightedDocument({
  text,
  feedback,
  selectedId,
  onSelect,
}: {
  text: string;
  feedback: VerifiedFeedbackItem[];
  selectedId: string;
  onSelect: (id: string) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const valid = feedback.filter(
    (item) =>
      item.start >= 0 &&
      item.end <= text.length &&
      item.start < item.end &&
      text.slice(item.start, item.end) === item.originalQuote,
  );
  const positions = [
    ...new Set([
      0,
      text.length,
      ...valid.flatMap((item) => [item.start, item.end]),
    ]),
  ].sort((a, b) => a - b);
  useEffect(() => {
    root.current
      ?.querySelector('[data-selected="true"]')
      ?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
  }, [selectedId]);
  return (
    <div
      ref={root}
      className="whitespace-pre-wrap break-all leading-8 text-sm"
      data-testid="feedback-original"
    >
      {positions.slice(0, -1).map((start, index) => {
        const end = positions[index + 1],
          matches = valid.filter(
            (item) => item.start <= start && item.end >= end,
          );
        if (!matches.length)
          return <span key={start}>{text.slice(start, end)}</span>;
        const selected = matches.find((item) => item.id === selectedId),
          item = selected || matches[0];
        return (
          <mark
            key={start}
            data-selected={!!selected}
            className={`rounded cursor-pointer px-0.5 ${selected ? "bg-primary/20 ring-1 ring-primary" : "bg-amber-100"}`}
            role="button"
            tabIndex={0}
            onClick={() => onSelect(item.id)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onSelect(item.id);
              }
            }}
          >
            {text.slice(start, end)}
          </mark>
        );
      })}
    </div>
  );
}
export default function FeedbackResultPage() {
  const { id = "" } = useParams<{ id: string }>(),
    { data: user } = useGetMe(),
    client = useQueryClient(),
    [, navigate] = useLocation();
  const key = feedbackKeys.detail(user?.id, id);
  const [selectedId, setSelectedId] = useState(""),
    [source, setSource] = useState<EvidenceCandidate | VerifiedCitation | null>(
      null,
    ),
    [consent, setConsent] = useState(false);
  const query = useQuery({
    queryKey: key,
    queryFn: () => feedbackApi.get(id),
    enabled: !!user,
    retry: false,
    refetchInterval: (q) =>
      q.state.data?.status === "processing" ? 2000 : false,
  });
  const config = useQuery({
    queryKey: [...feedbackKeys.scope(user?.id), "config"],
    queryFn: feedbackApi.config,
    enabled: !!user,
  });
  const generation = useMutation({
    mutationFn: () => feedbackApi.generate(id),
    onSettled: () => {
      void client.invalidateQueries({ queryKey: feedbackKeys.scope(user?.id) });
    },
  });
  const remove = useMutation({
    mutationFn: () => feedbackApi.delete(id),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: feedbackKeys.scope(user?.id) });
      navigate("/analyses?tab=evidence");
    },
  });
  const sourceQuery = useQuery({
    queryKey: [...key, "source", source?.segmentId],
    queryFn: () => feedbackApi.source(id, source!.segmentId),
    enabled: !!source && !!user,
    retry: false,
    staleTime: 0,
  });
  if (query.isError)
    return (
      <div className="space-y-4" role="alert">
        <p>{projectError(query.error)}</p>
        <Link href="/analyses?tab=evidence">
          <Button variant="outline">상세 피드백 목록</Button>
        </Link>
      </div>
    );
  if (!query.data) return <Skeleton className="h-64" />;
  const analysis = query.data,
    items = analysis.feedback || [],
    selected = items.find((item) => item.id === selectedId) || items[0];
  const processing = analysis.status === "processing" || generation.isPending;
  const canGenerate =
    analysis.status !== "completed" &&
    !processing &&
    analysis.candidates.length > 0 &&
    config.data?.aiConfigured &&
    config.data.generationEnabled;
  return (
    <div className="space-y-6 min-w-0">
      <Link
        href="/analyses?tab=evidence"
        className="text-primary text-sm underline"
      >
        상세 피드백 목록
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-bold tracking-tight">
          증빙 기반 상세 피드백
        </h1>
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
      </div>
      <p className="text-sm text-muted-foreground">
        {new Date(analysis.createdAt).toLocaleString("ko-KR")}에 저장한 원문 ·
        검색 구간 {analysis.retrieval.selectedSegments} / 전체 추출 구간{" "}
        {analysis.retrieval.totalSegments}
      </p>
      {analysis.errorMessage && (
        <div
          role="status"
          className="rounded-lg border bg-muted p-4 text-sm space-y-1"
        >
          <p>{analysis.errorMessage}</p>
          <p className="text-xs text-muted-foreground">
            처리 코드: {analysis.errorCode}
          </p>
        </div>
      )}
      <div className="rounded-lg border p-4 text-sm text-muted-foreground space-y-1">
        {analysis.retrieval.notes.map((note, index) => (
          <p key={index}>{note}</p>
        ))}
        <p>
          출처 검증은 자료의 존재·소유권·인용 일치를 확인합니다. 사용자의 경력
          진위나 주장 전체를 확정하지 않습니다.
        </p>
      </div>
      {analysis.status !== "completed" && (
        <Card>
          <CardContent className="pt-6 space-y-3">
            <p className="text-sm">
              AI 피드백은 아직 생성 완료되지 않았습니다. 아래에는 저장한 원문과
              검색된 근거만 표시합니다.
            </p>
            <label className="flex items-start gap-3 text-sm">
              <input
                type="checkbox"
                className="mt-1 accent-primary"
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
              />
              <span>
                원문과 선택된 증빙 발췌를 설정된 AI 공급자로 전송하며 비용이
                발생할 수 있음을 확인했습니다.
              </span>
            </label>
            <Button
              disabled={!canGenerate || !consent}
              onClick={() => generation.mutate()}
            >
              {processing ? "AI 분석 중…" : "상세 피드백 생성"}
            </Button>
            {generation.isError && (
              <p role="alert" className="text-destructive">
                {projectError(generation.error)}
              </p>
            )}
            {!config.data?.aiConfigured && (
              <p className="text-sm text-muted-foreground">
                실제 생성에는 관리자 AI 설정의 유효한 키와 사용 가능한 모델이
                필요합니다.
              </p>
            )}
          </CardContent>
        </Card>
      )}
      <div className="grid gap-6 xl:grid-cols-2">
        <Card className="min-w-0">
          <CardHeader>
            <CardTitle>사용자 원문</CardTitle>
          </CardHeader>
          <CardContent>
            <HighlightedDocument
              text={analysis.documentText}
              feedback={items}
              selectedId={selected?.id || ""}
              onSelect={setSelectedId}
            />
          </CardContent>
        </Card>
        <Card className="min-w-0">
          <CardHeader>
            <CardTitle>문장·문단별 피드백</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {!items.length && (
              <p className="text-sm text-muted-foreground">
                {analysis.status === "completed"
                  ? "AI가 반환한 개별 피드백이 없습니다. 문서의 모든 주장이 검증되었다는 의미는 아닙니다."
                  : "AI 피드백이 생성되지 않았습니다."}
              </p>
            )}
            <div className="space-y-2">
              {items.map((item, index) => (
                <button
                  key={item.id}
                  onClick={() => setSelectedId(item.id)}
                  className={`w-full rounded-lg border p-3 text-left text-sm ${selected?.id === item.id ? "border-primary bg-primary/5" : ""}`}
                >
                  <span className="font-medium">
                    {index + 1}. {categoryLabels[item.category]}
                  </span>
                  <span className="block text-muted-foreground mt-1 break-all line-clamp-2">
                    {item.originalQuote}
                  </span>
                </button>
              ))}
            </div>
            {selected && (
              <section className="space-y-4 rounded-lg border p-4">
                <div className="flex flex-wrap gap-2">
                  <Badge>{categoryLabels[selected.category]}</Badge>
                  <Badge variant="outline">
                    {assessmentLabels[selected.assessment]}
                  </Badge>
                </div>
                <blockquote className="border-l-2 border-primary pl-3 text-sm whitespace-pre-wrap break-all">
                  {selected.originalQuote}
                </blockquote>
                <div>
                  <h3 className="font-semibold mb-1">상세 설명</h3>
                  <p className="text-sm whitespace-pre-wrap break-all">
                    {selected.explanation}
                  </p>
                </div>
                <div>
                  <h3 className="font-semibold mb-2">확인할 정보</h3>
                  <ul className="list-disc pl-5 text-sm space-y-2">
                    {selected.questions.map((q, i) => (
                      <li key={i}>{q}</li>
                    ))}
                  </ul>
                </div>
                <div>
                  <h3 className="font-semibold mb-2">직접 수정할 방향</h3>
                  <ul className="list-disc pl-5 text-sm space-y-2">
                    {selected.actions.map((action, i) => (
                      <li key={i}>{action}</li>
                    ))}
                  </ul>
                </div>
                <div className="space-y-3">
                  <h3 className="font-semibold">참고 근거</h3>
                  {!selected.citations.length && (
                    <p className="text-sm text-muted-foreground">
                      {selected.assessment === "insufficient"
                        ? "검색 범위에서 확인되는 근거가 부족합니다. 추가 자료나 설명이 필요합니다."
                        : "표현 자체에 대한 피드백으로 연결된 증빙 인용이 없습니다."}
                    </p>
                  )}
                  {selected.citations.map((citation, i) => (
                    <div
                      key={`${citation.segmentId}-${i}`}
                      className="rounded-md bg-muted p-3 space-y-2"
                    >
                      <p className="text-xs text-primary break-all">
                        {citation.projectName} · {feedbackSourceLabel(citation)}
                      </p>
                      <p className="text-sm whitespace-pre-wrap break-all">
                        {citation.quote}
                      </p>
                      {citation.availability !== "available" && (
                        <p className="text-sm text-destructive">
                          현재 원본이 삭제되거나 변경되어 재확인이 필요합니다.
                          저장 당시 인용입니다.
                        </p>
                      )}
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={citation.availability !== "available"}
                        onClick={() => setSource(citation)}
                      >
                        근거 원문 확인
                      </Button>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </CardContent>
        </Card>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>검색된 증빙 발췌</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">
            분석 준비 시 저장한 검색 자료입니다. AI가 검증한 주장이나 생성된
            피드백과 구분해서 확인하세요.
          </p>
          {analysis.candidates.length === 0 && (
            <p className="text-sm">읽을 수 있는 증빙이 없습니다.</p>
          )}
          {analysis.candidates.map((candidate) => (
            <details
              key={candidate.segmentId}
              className="rounded-lg border p-3"
            >
              <summary className="cursor-pointer text-sm font-medium break-all">
                {candidate.projectName} · {feedbackSourceLabel(candidate)} ·{" "}
                {candidate.selection === "matched"
                  ? "관련 단어 일치"
                  : "프로젝트 표본"}
              </summary>
              <pre className="mt-3 whitespace-pre-wrap break-all text-sm font-mono">
                {candidate.text}
              </pre>
              <Button
                size="sm"
                variant="outline"
                className="mt-3"
                onClick={() => setSource(candidate)}
              >
                현재 원문 확인
              </Button>
            </details>
          ))}
        </CardContent>
      </Card>
      {remove.isError && <p role="alert">{projectError(remove.error)}</p>}
      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button variant="outline" disabled={processing || remove.isPending}>
            분석 기록 삭제
          </Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>분석 기록을 삭제하시겠습니까?</AlertDialogTitle>
            <AlertDialogDescription>
              저장한 원문 사본과 피드백 기록을 삭제합니다. 프로젝트 원본 자료는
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
      <Dialog
        open={!!source}
        onOpenChange={(open) => {
          if (!open) setSource(null);
        }}
      >
        <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>근거 원문 확인</DialogTitle>
            <DialogDescription>
              {source ? feedbackSourceLabel(source) : ""}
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
                  현재 DB의 소유권·파일 해시·추출 구간과 대조했습니다.
                </p>
                <pre className="whitespace-pre-wrap break-all text-sm leading-relaxed rounded-lg bg-muted p-4">
                  {sourceQuery.data.text}
                </pre>
                <div className="flex flex-wrap gap-3">
                  <Link
                    href={`/projects/${sourceQuery.data.projectId}`}
                    className="text-primary underline text-sm"
                  >
                    프로젝트 자료 보기
                  </Link>
                  <a
                    href={projectApi.downloadUrl(
                      sourceQuery.data.projectId,
                      sourceQuery.data.fileId,
                    )}
                    className="text-primary underline text-sm"
                  >
                    원본 파일 다운로드
                  </a>
                </div>
              </div>
            )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
