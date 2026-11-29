import { and, eq, inArray } from "drizzle-orm";
import { db, projectsTable } from "@workspace/db";
import {
  currentOwnedSegments,
  feedbackEvidencePool,
} from "./project-evidence-search";
import { reportLines, type ReportEvidence } from "./career-report";

export async function ownsReportProjects(userId: number, ids: number[]) {
  if (!ids.length) return true;
  const rows = await db
    .select({ id: projectsTable.id })
    .from(projectsTable)
    .where(
      and(eq(projectsTable.userId, userId), inArray(projectsTable.id, ids)),
    );
  return rows.length === ids.length;
}

export async function findReportEvidence(
  userId: number,
  ids: number[],
  text: string,
): Promise<ReportEvidence[]> {
  if (!ids.length) return [];
  const sourceLines = reportLines(text);
  const phrases = sourceLines
    .flatMap((resume) =>
      resume.quote
        .split(/[.;!?｜|•]/u)
        .map((value) => value.trim())
        .filter(
          (quote) =>
            quote.length >= 18 &&
            quote.length <= 180 &&
            /업무|프로젝트|과제|보고서|구현|개발|기획|운영|실험|분석|데이터|테스트|검증|설계|수립|기술영업|프리세일즈/u.test(
              quote,
            ),
        )
        .map((quote) => ({ quote, resume })),
    )
    .slice(0, 55);
  if (!phrases.length) return [];
  const words = [
    ...new Set(
      phrases.flatMap(({ quote }) =>
        (quote.match(/[\p{L}\p{N}]{3,}/gu) ?? []).filter(
          (word: string) => word.length <= 28,
        ),
      ),
    ),
  ].slice(0, 18);
  const pool = await feedbackEvidencePool(userId, ids, words);
  const sources = new Map<string, ReportEvidence>();
  for (const segment of [...pool.matched, ...pool.contextual]) {
    if (sources.has(segment.id)) continue;
    const match = phrases.find(({ quote }) => segment.text.includes(quote));
    if (!match) continue;
    const { quote, resume } = match;
    sources.set(segment.id, {
      segmentId: segment.id,
      projectId: segment.projectId,
      fileId: segment.fileId,
      originalName: segment.originalName,
      sha256: segment.sha256,
      ordinal: segment.ordinal,
      start: segment.text.indexOf(quote),
      quote,
      location: segment.location,
      resume,
    });
    if (sources.size === 4) break;
  }
  return [...sources.values()];
}

export async function reportEvidenceCurrent(
  userId: number,
  projectIds: number[],
  evidence: ReportEvidence[],
) {
  if (!evidence.length) return true;
  const current = await currentOwnedSegments(
    userId,
    projectIds,
    evidence.map((source) => source.segmentId),
  );
  return evidence.every((source) => {
    const row = current.find((item) => item.id === source.segmentId);
    return (
      row?.fileId === source.fileId &&
      row.projectId === source.projectId &&
      row.ordinal === source.ordinal &&
      row.sha256 === source.sha256 &&
      row.originalName === source.originalName &&
      row.text.slice(source.start, source.start + source.quote.length) ===
        source.quote &&
      Object.entries(source.location).every(
        ([key, value]) =>
          row.location[key as keyof typeof row.location] === value,
      )
    );
  });
}
