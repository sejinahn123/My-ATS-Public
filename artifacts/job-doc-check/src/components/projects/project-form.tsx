import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

export function ProjectForm({
  initial,
  pending,
  error,
  onSubmit,
}: {
  initial?: { name: string; description: string };
  pending: boolean;
  error?: string;
  onSubmit: (data: { name: string; description: string }) => void;
}) {
  const [name, setName] = useState(initial?.name || "");
  const [description, setDescription] = useState(initial?.description || "");
  function submit(event: FormEvent) {
    event.preventDefault();
    if (name.trim())
      onSubmit({ name: name.trim(), description: description.trim() });
  }
  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="project-name">프로젝트 이름</Label>
        <Input
          id="project-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
          maxLength={200}
          placeholder="예: 데이터 분석 대시보드"
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="project-description">설명</Label>
        <Textarea
          id="project-description"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          maxLength={10000}
          rows={5}
          placeholder="프로젝트 목표, 담당 역할과 주요 결과를 작성해주세요."
        />
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Button type="submit" disabled={pending || !name.trim()}>
        {pending ? "저장 중…" : "저장"}
      </Button>
    </form>
  );
}
export function projectError(error: unknown) {
  const message = (error as { data?: { error?: string } } | null)?.data?.error;
  return (
    message ||
    "요청을 처리하지 못했습니다. 서버 연결을 확인하고 다시 시도해주세요."
  );
}
