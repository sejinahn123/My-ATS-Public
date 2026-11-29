import {
  useGetResume,
  getGetResumeQueryKey,
} from "@workspace/api-client-react";
import { Link } from "wouter";
import { ArrowLeft } from "lucide-react";
import { CareerAnalysisPanel } from "@/components/career-analysis-panel";
import { SalaryProfilePanel } from "@/components/salary-profile-panel";

export default function CareerReportPage({ id }: { id: string }) {
  const resumeId = Number(id);
  const valid =
    Number.isSafeInteger(resumeId) && resumeId > 0 && resumeId <= 2147483647;
  const resume = useGetResume(resumeId, {
    query: {
      enabled: valid,
      retry: false,
      queryKey: getGetResumeQueryKey(resumeId),
    },
  });
  return (
    <div className="min-w-0 space-y-5" data-testid="career-report-page">
      <nav className="flex flex-wrap items-center gap-4 text-sm">
        <Link
          href={valid ? `/resumes?resumeId=${resumeId}` : "/resumes"}
          className="inline-flex items-center gap-2 font-medium text-primary hover:underline"
        >
          <ArrowLeft className="size-4" /> 내 이력서
        </Link>
        {resume.data && (
          <Link
            href={`/resumes/${resumeId}`}
            className="text-muted-foreground hover:underline"
          >
            이력서 보기
          </Link>
        )}
      </nav>
      {!valid || resume.isError ? (
        <p role="alert">이력서를 찾을 수 없습니다.</p>
      ) : resume.data ? (
        <>
          <header className="space-y-1">
            <h1 className="text-3xl font-bold tracking-tight">커리어 리포트</h1>
            <p className="break-words text-sm text-muted-foreground">
              {resume.data.title}
            </p>
          </header>
          <SalaryProfilePanel resumeId={resumeId} detailed />
          <details className="rounded-lg border p-3">
            <summary className="cursor-pointer text-sm font-medium">
              이전 커리어 추천 보기
            </summary>
            <CareerAnalysisPanel resumeId={resumeId} />
          </details>
        </>
      ) : (
        <p role="status">이력서를 불러오는 중입니다.</p>
      )}
    </div>
  );
}
