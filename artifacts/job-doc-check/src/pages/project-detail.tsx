import { useRef, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  projectApi,
  projectQueryKeys,
  useGetMe,
  type EvidenceFile,
  type EvidenceSegment,
} from "@workspace/api-client-react";
import { Link, useParams, useLocation } from "wouter";
import {
  ChevronLeft,
  Upload,
  Trash2,
  Pencil,
  FileText,
  Download,
  Search,
  Loader2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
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
import { ProjectForm, projectError } from "@/components/projects/project-form";

export function evidenceLocation(segment: EvidenceSegment, name?: string) {
  const l = segment.location;
  return [
    name,
    l.page && `${l.page}페이지`,
    l.slide && `${l.slide}슬라이드`,
    l.cell && `${l.cell}번 셀 (${l.cellType})`,
    `${l.lineStart}–${l.lineEnd}줄`,
  ]
    .filter(Boolean)
    .join(" · ");
}
const statuses = {
  processing: "처리 중",
  ready: "추출 완료",
  needs_processing: "추가 처리 필요",
  failed: "추출 실패",
};
function ConfirmDelete({
  label,
  description,
  pending,
  onDelete,
}: {
  label: string;
  description: string;
  pending: boolean;
  onDelete: () => void;
}) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="outline" size="sm" disabled={pending}>
          <Trash2 className="h-4 w-4 mr-1" />
          {label}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{label}하시겠습니까?</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>취소</AlertDialogCancel>
          <AlertDialogAction onClick={onDelete}>삭제</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
function FileStatus({ file }: { file: EvidenceFile }) {
  return (
    <Badge
      variant={
        file.status === "failed"
          ? "destructive"
          : file.status === "needs_processing"
            ? "warning"
            : file.status === "ready"
              ? "success"
              : "secondary"
      }
    >
      {statuses[file.status]}
    </Badge>
  );
}
export default function ProjectDetailPage() {
  const { id: rawId } = useParams<{ id: string }>();
  const id = Number(rawId),
    valid = Number.isInteger(id) && id > 0;
  const { data: user } = useGetMe();
  const client = useQueryClient(),
    [, navigate] = useLocation();
  const source = new URLSearchParams(window.location.search);
  const sourceOffset = Number(source.get("offset"));
  const [editing, setEditing] = useState(false),
    [selected, setSelected] = useState(source.get("file") ?? ""),
    [offset, setOffset] = useState(
      Number.isInteger(sourceOffset) &&
        sourceOffset >= 0 &&
        sourceOffset <= 1_000_000
        ? sourceOffset
        : 0,
    );
  const [search, setSearch] = useState(""),
    [submitted, setSubmitted] = useState(""),
    [uploadError, setUploadError] = useState("");
  const input = useRef<HTMLInputElement>(null),
    replacing = useRef<string | null>(null);
  const detail = useQuery({
    queryKey: projectQueryKeys.detail(id, user?.id),
    queryFn: () => projectApi.get(id),
    enabled: valid && !!user,
    refetchInterval: (query) =>
      query.state.data?.files.some((f) => f.status === "processing")
        ? 2000
        : false,
  });
  const chosen =
    detail.data?.files.find((f) => f.id === selected) || detail.data?.files[0];
  const fileQuery = useQuery({
    queryKey: projectQueryKeys.file(
      id,
      chosen?.id || "",
      chosen?.id === selected || !selected ? offset : 0,
      user?.id,
    ),
    queryFn: () =>
      projectApi.file(
        id,
        chosen!.id,
        chosen?.id === selected || !selected ? offset : 0,
      ),
    enabled: !!chosen && !!user,
    refetchInterval: (query) =>
      query.state.data?.file.status === "processing" ? 2000 : false,
  });
  const searchQuery = useQuery({
    queryKey: [...projectQueryKeys.detail(id, user?.id), "search", submitted],
    queryFn: () => projectApi.search(id, submitted),
    enabled: valid && !!submitted && !!user,
  });
  const refresh = () =>
    client.invalidateQueries({ queryKey: projectQueryKeys.all });
  const update = useMutation({
    mutationFn: (data: { name: string; description: string }) =>
      projectApi.update(id, data),
    onSuccess: () => {
      setEditing(false);
      void refresh();
    },
  });
  const remove = useMutation({
    mutationFn: () => projectApi.delete(id),
    onSuccess: () => {
      void refresh();
      navigate("/projects");
    },
  });
  const removeFile = useMutation({
    mutationFn: (fileId: string) => projectApi.deleteFile(id, fileId),
    onSuccess: () => {
      setOffset(0);
      void refresh();
    },
  });
  const upload = useMutation({
    mutationFn: async (file: File) => {
      if (replacing.current) await projectApi.deleteFile(id, replacing.current);
      return projectApi.upload(id, file);
    },
    onSuccess: (file) => {
      setSelected(file.id);
      setOffset(0);
    },
    onSettled: () => {
      replacing.current = null;
      void refresh();
    },
  });
  async function selectFile(file?: File) {
    if (!file || !detail.data) return;
    setUploadError("");
    upload.reset();
    const extension = `.${file.name.split(".").pop()?.toLowerCase()}`;
    if (!detail.data.limits.extensions.includes(extension)) {
      setUploadError(
        "지원하지 않는 확장자입니다. PDF, PPTX, MD, TXT, PY, IPYNB 파일을 선택해주세요.",
      );
      return;
    }
    if (!file.size || file.size > detail.data.limits.maxFileBytes) {
      setUploadError("비어 있지 않은 10MB 이하 파일을 선택해주세요.");
      return;
    }
    upload.mutate(file);
  }
  if (!valid || detail.isError)
    return (
      <div role="alert" className="space-y-4">
        <p>
          {!valid
            ? "올바르지 않은 프로젝트 주소입니다."
            : projectError(detail.error)}
        </p>
        <Link href="/projects">
          <Button variant="outline">프로젝트 목록</Button>
        </Link>
      </div>
    );
  if (!detail.data) return <Skeleton className="h-64 w-full" />;
  const { project, files, limits } = detail.data;
  const busy = upload.isPending || removeFile.isPending || remove.isPending;
  return (
    <div className="space-y-6 min-w-0">
      <Link
        href="/projects"
        className="text-sm text-muted-foreground inline-flex items-center"
      >
        <ChevronLeft className="h-4 w-4" />
        프로젝트 목록
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <h1 className="text-3xl font-bold break-all">{project.name}</h1>
          <p className="mt-3 text-muted-foreground whitespace-pre-wrap break-all">
            {project.description || "프로젝트 설명이 없습니다."}
          </p>
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              update.reset();
              setEditing(true);
            }}
          >
            <Pencil className="h-4 w-4 mr-1" />
            수정
          </Button>
          <ConfirmDelete
            label="프로젝트 삭제"
            pending={busy}
            description="프로젝트의 원본 파일과 추출 텍스트가 함께 삭제됩니다. 상세 피드백·프로젝트 검증 면접에 저장한 발췌 사본은 해당 기록에서 별도로 삭제할 수 있습니다."
            onDelete={() => remove.mutate()}
          />
        </div>
      </div>
      {(remove.isError || removeFile.isError) && (
        <p role="alert" className="text-destructive">
          {projectError(remove.error || removeFile.error)}
        </p>
      )}
      <Card>
        <CardHeader>
          <CardTitle>증빙 파일</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-muted-foreground">
            PDF · PPTX · Markdown · 텍스트 · Python · Notebook / 파일당 10MB,
            프로젝트당 {limits.maxFilesPerProject}개
          </p>
          <p className="text-xs text-muted-foreground">
            코드는 실행하지 않습니다. 이미지·스캔 자료의 내용은 추측하지 않으며,
            추가 처리가 필요한 위치를 표시합니다.
          </p>
          <input
            ref={input}
            type="file"
            accept={limits.extensions.join(",")}
            className="hidden"
            aria-label="증빙 파일 선택"
            onChange={(e) => {
              void selectFile(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          <Button
            disabled={busy || files.length >= limits.maxFilesPerProject}
            onClick={() => {
              replacing.current = null;
              input.current?.click();
            }}
          >
            {upload.isPending ? (
              <Loader2 className="h-4 w-4 mr-2 animate-spin" />
            ) : (
              <Upload className="h-4 w-4 mr-2" />
            )}
            {upload.isPending ? "파일 업로드 및 텍스트 추출 중…" : "파일 추가"}
          </Button>
          <span className="text-xs text-muted-foreground ml-3">
            {files.length} / {limits.maxFilesPerProject}개
          </span>
          {(uploadError || upload.isError) && (
            <p role="alert" className="text-sm text-destructive">
              {uploadError || projectError(upload.error)}
            </p>
          )}
          {files.length === 0 && (
            <div className="text-center py-8 text-muted-foreground">
              <FileText className="w-8 h-8 mx-auto mb-3" />
              프로젝트를 설명하는 문서나 코드를 추가해주세요.
            </div>
          )}
          <ul className="divide-y">
            {files.map((file) => (
              <li key={file.id} className="py-4 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <button
                    className="text-left min-w-0 flex-1"
                    onClick={() => {
                      setSelected(file.id);
                      setOffset(0);
                      setSubmitted("");
                    }}
                  >
                    <span
                      className={`font-medium break-all ${chosen?.id === file.id ? "text-primary underline underline-offset-4" : ""}`}
                    >
                      {file.originalName}
                    </span>
                    <span className="block text-xs text-muted-foreground mt-1">
                      {(file.byteSize / 1024).toFixed(1)} KB ·{" "}
                      {file.segmentCount}개 텍스트 조각 ·{" "}
                      {file.extractedChars.toLocaleString()}자
                    </span>
                  </button>
                  <FileStatus file={file} />
                  <div className="flex gap-2">
                    <Button asChild variant="ghost" size="sm">
                      <a href={projectApi.downloadUrl(id, file.id)}>
                        <Download className="w-4 h-4 mr-1" />
                        원본
                      </a>
                    </Button>
                    <ConfirmDelete
                      label="파일 삭제"
                      pending={busy}
                      description="이 파일의 원본과 추출 텍스트가 삭제됩니다. 상세 피드백·프로젝트 검증 면접에 저장한 발췌 사본은 해당 기록에서 별도로 삭제할 수 있습니다."
                      onDelete={() => removeFile.mutate(file.id)}
                    />
                  </div>
                </div>
                {file.errorMessage && (
                  <div className="rounded-md bg-muted p-3 text-sm">
                    <p>{file.errorMessage}</p>
                    <p className="text-xs text-muted-foreground mt-1">
                      처리 코드: {file.errorCode}
                    </p>
                    {file.status === "failed" && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="mt-2"
                        disabled={busy}
                        onClick={() => {
                          replacing.current = file.id;
                          input.current?.click();
                        }}
                      >
                        다시 등록
                      </Button>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
      {files.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>추출 내용 확인</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                setSubmitted(search.trim());
              }}
            >
              <Input
                aria-label="프로젝트 자료 검색"
                placeholder="이 프로젝트의 추출 텍스트 검색"
                value={search}
                maxLength={200}
                onChange={(e) => setSearch(e.target.value)}
              />
              <Button variant="outline" type="submit">
                <Search className="w-4 h-4 mr-1" />
                검색
              </Button>
            </form>
            {submitted ? (
              <div className="space-y-3">
                <div className="flex justify-between gap-3">
                  <p className="text-sm text-muted-foreground">
                    검색 결과 {searchQuery.data?.total ?? 0}개 (최대 50개 표시)
                  </p>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setSubmitted("");
                      setSearch("");
                    }}
                  >
                    선택 파일 보기
                  </Button>
                </div>
                {searchQuery.isLoading && <Skeleton className="h-24" />}
                {searchQuery.isError && (
                  <p role="alert">{projectError(searchQuery.error)}</p>
                )}
                {searchQuery.data?.segments.map((s) => (
                  <Segment key={s.id} segment={s} name={s.originalName} />
                ))}
              </div>
            ) : (
              <div className="space-y-3">
                <p className="font-medium break-all">{chosen?.originalName}</p>
                {fileQuery.isLoading && <Skeleton className="h-24" />}
                {fileQuery.isError && (
                  <p role="alert">{projectError(fileQuery.error)}</p>
                )}
                {fileQuery.data?.segments.length === 0 && (
                  <p className="text-sm text-muted-foreground">
                    표시할 텍스트가 없습니다. 파일의 처리 상태와 오류 안내를
                    확인해주세요.
                  </p>
                )}
                {fileQuery.data?.segments.map((s) => (
                  <Segment key={s.id} segment={s} name={chosen?.originalName} />
                ))}
                {fileQuery.data && fileQuery.data.total > 50 && (
                  <div className="flex items-center gap-3">
                    <Button
                      variant="outline"
                      disabled={offset === 0}
                      onClick={() => setOffset(Math.max(0, offset - 50))}
                    >
                      이전
                    </Button>
                    <span className="text-sm">
                      {offset + 1}–{Math.min(offset + 50, fileQuery.data.total)}{" "}
                      / {fileQuery.data.total}
                    </span>
                    <Button
                      variant="outline"
                      disabled={offset + 50 >= fileQuery.data.total}
                      onClick={() => setOffset(offset + 50)}
                    >
                      다음
                    </Button>
                  </div>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      )}
      <Dialog open={editing} onOpenChange={setEditing}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>프로젝트 수정</DialogTitle>
            <DialogDescription>
              프로젝트 이름과 설명을 수정합니다.
            </DialogDescription>
          </DialogHeader>
          <ProjectForm
            initial={project}
            pending={update.isPending}
            error={update.isError ? projectError(update.error) : undefined}
            onSubmit={(data) => update.mutate(data)}
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}
function Segment({
  segment,
  name,
}: {
  segment: EvidenceSegment;
  name?: string;
}) {
  return (
    <section className="rounded-lg border p-4 min-w-0">
      <p className="text-xs font-medium text-primary mb-3 break-all">
        {evidenceLocation(segment, name)}
      </p>
      <pre className="font-mono text-sm whitespace-pre-wrap break-all leading-relaxed">
        {segment.text}
      </pre>
    </section>
  );
}
