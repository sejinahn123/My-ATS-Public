import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  projectApi,
  projectQueryKeys,
  useGetMe,
} from "@workspace/api-client-react";
import { Link, useLocation } from "wouter";
import { FolderOpen, Plus, ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { ProjectForm, projectError } from "@/components/projects/project-form";

export default function ProjectsPage() {
  const { data: user } = useGetMe();
  const query = useQuery({
    queryKey: projectQueryKeys.scope(user?.id),
    queryFn: projectApi.list,
    enabled: !!user,
  });
  const client = useQueryClient();
  const [, navigate] = useLocation();
  const [open, setOpen] = useState(false);
  const create = useMutation({
    mutationFn: projectApi.create,
    onSuccess: (project) => {
      void client.invalidateQueries({ queryKey: projectQueryKeys.all });
      setOpen(false);
      navigate(`/projects/${project.id}`);
    },
  });
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">프로젝트 자료</h1>
          <p className="text-muted-foreground mt-2">
            프로젝트별 증빙을 모으고 추출된 내용과 출처 위치를 확인하세요.
          </p>
        </div>
        <Button
          onClick={() => {
            create.reset();
            setOpen(true);
          }}
          disabled={
            !!query.data &&
            query.data.projects.length >= query.data.limits.maxProjectsPerUser
          }
        >
          <Plus className="w-4 h-4 mr-2" />
          프로젝트 등록
        </Button>
      </div>
      {query.isLoading && <Skeleton className="h-40 w-full" />}
      {query.isError && (
        <div role="alert" className="space-y-3">
          <p>{projectError(query.error)}</p>
          <Button variant="outline" onClick={() => query.refetch()}>
            다시 시도
          </Button>
        </div>
      )}
      {query.data?.projects.length === 0 && (
        <Card>
          <CardContent className="py-16 text-center">
            <FolderOpen className="mx-auto w-10 h-10 text-muted-foreground mb-4" />
            <p className="font-semibold">아직 등록한 프로젝트가 없습니다.</p>
            <p className="text-sm text-muted-foreground mt-2">
              프로젝트를 만들고 발표 자료, 문서, 코드 등을 추가해보세요.
            </p>
          </CardContent>
        </Card>
      )}
      <div className="grid gap-4 md:grid-cols-2">
        {query.data?.projects.map((project) => (
          <Link
            key={project.id}
            href={`/projects/${project.id}`}
            className="block min-w-0"
          >
            <Card className="h-full hover:border-primary transition-colors">
              <CardHeader>
                <CardTitle className="flex items-center justify-between gap-3">
                  <span className="break-all">{project.name}</span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </CardTitle>
                <CardDescription>
                  수정일{" "}
                  {new Date(project.updatedAt).toLocaleDateString("ko-KR")}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <p className="text-sm text-muted-foreground whitespace-pre-wrap break-all line-clamp-3">
                  {project.description || "설명을 추가해주세요."}
                </p>
              </CardContent>
            </Card>
          </Link>
        ))}
      </div>
      {query.data && (
        <p className="text-xs text-muted-foreground">
          프로젝트 {query.data.projects.length} /{" "}
          {query.data.limits.maxProjectsPerUser}개
        </p>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>프로젝트 등록</DialogTitle>
            <DialogDescription>
              이 프로젝트에 속한 증빙 자료를 함께 관리합니다.
            </DialogDescription>
          </DialogHeader>
          <ProjectForm
            pending={create.isPending}
            error={create.isError ? projectError(create.error) : undefined}
            onSubmit={(data) => create.mutate(data)}
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}
