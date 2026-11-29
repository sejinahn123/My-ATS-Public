import { evidenceCandidateMatches as matches } from './evidence-grounding';
import { and, eq, inArray, count, desc, notInArray, sql } from "drizzle-orm";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import {
  db,
  evidenceFeedbackAnalysesTable as analyses,
  projectsTable,
  resumesTable,
  usersTable,
} from "@workspace/db";
import {
  DocumentUnitSchema,
  EvidenceCandidateSchema,
  RetrievalInfoSchema,
  VerifiedFeedbackItemSchema,
  FEEDBACK_LIMITS,
  type FeedbackInput,
  type EvidenceFeedbackAnalysis,
  type FeedbackConfig,
  type EvidenceCandidate,
} from "@workspace/api-zod";
import { getAI, getAIConfig } from "./openai";
import { resumeHtmlToText } from "./resume-text";
import {
  feedbackEvidencePool,
  currentOwnedSegments,
} from "./project-evidence-search";
import {
  FeedbackError,
  splitFeedbackDocument,
  feedbackKeywords,
  selectFeedbackCandidates,
  FEEDBACK_SYSTEM_PROMPT,
  validateFeedbackOutput,
} from "./evidence-feedback-core";

const unavailable = () =>
  new FeedbackError(404, "NOT_FOUND", "분석 또는 자료를 찾을 수 없습니다.");
type Row = typeof analyses.$inferSelect;
type CurrentSegment = Awaited<ReturnType<typeof currentOwnedSegments>>[number];
export async function feedbackConfig(): Promise<FeedbackConfig> {
  const config = await getAIConfig();
  return {
    aiConfigured: !!config.apiKey,
    generationEnabled: process.env.EVIDENCE_FEEDBACK_AI_DISABLED !== "1",
    limits: FEEDBACK_LIMITS,
  };
}
async function expired(userId: number) {
  await db
    .update(analyses)
    .set({
      status: "failed",
      feedback: null,
      errorCode: "AI_INTERRUPTED",
      errorMessage:
        "AI 처리 기록이 중단되었습니다. 이미 전송된 요청이 있을 수 있어 자동 재시도하지 않습니다.",
      completedAt: new Date(),
    })
    .where(
      and(
        eq(analyses.userId, userId),
        eq(analyses.status, "processing"),
        sql`${analyses.startedAt} < now() - interval '2 minutes'`,
      ),
    );
}
async function ownedAnalysis(userId: number, id: string) {
  await expired(userId);
  const [row] = await db
    .select()
    .from(analyses)
    .where(and(eq(analyses.id, id), eq(analyses.userId, userId)));
  if (!row) throw unavailable();
  return row;
}
function snapshot(row: Row) {
  return {
    projectIds: z.array(z.number()).parse(row.projectIds),
    units: z.array(DocumentUnitSchema).parse(row.units),
    candidates: z.array(EvidenceCandidateSchema).parse(row.candidates),
    retrieval: RetrievalInfoSchema.parse(row.retrieval),
  };
}
async function serialize(row: Row): Promise<EvidenceFeedbackAnalysis> {
  const saved = snapshot(row);
  const feedback =
    row.feedback === null
      ? null
      : z.array(VerifiedFeedbackItemSchema).parse(row.feedback);
  if (feedback) {
    const sources = await currentOwnedSegments(row.userId, saved.projectIds, [
      ...new Set(
        feedback.flatMap((item) => item.citations.map((c) => c.segmentId)),
      ),
    ]);
    for (const item of feedback)
      for (const citation of item.citations) {
        const source = sources.find((s) => s.id === citation.segmentId);
        const candidate = saved.candidates.find(
          (c) => c.segmentId === citation.segmentId,
        );
        citation.availability = !source
          ? "unavailable"
          : candidate &&
              matches(candidate, source) &&
              source.text.includes(citation.quote)
            ? "available"
            : "changed";
      }
  }
  return {
    id: row.id,
    title: row.title,
    resumeId: row.resumeId,
    source: row.source as FeedbackInput["source"],
    documentText: row.documentText,
    ...saved,
    status: row.status as EvidenceFeedbackAnalysis["status"],
    feedback,
    errorCode: row.errorCode,
    errorMessage: row.errorMessage,
    model: row.model,
    promptVersion: row.promptVersion,
    createdAt: row.createdAt.toISOString(),
    completedAt: row.completedAt?.toISOString() || null,
  };
}
export async function prepareEvidenceFeedback(
  userId: number,
  input: FeedbackInput,
) {
  let resume: typeof resumesTable.$inferSelect | undefined;
  if (input.resumeId) {
    [resume] = await db
      .select()
      .from(resumesTable)
      .where(
        and(
          eq(resumesTable.id, input.resumeId),
          eq(resumesTable.userId, userId),
        ),
      );
    if (!resume) throw unavailable();
    if (resume.localOnly) throw new FeedbackError(409, "LOCAL_ONLY_RESUME", "로컬 전용 이력서는 외부 AI 상세 피드백에 사용할 수 없습니다.");
  }
  const owned = await db
    .select({ id: projectsTable.id })
    .from(projectsTable)
    .where(
      and(
        eq(projectsTable.userId, userId),
        inArray(projectsTable.id, input.projectIds),
      ),
    );
  if (owned.length !== input.projectIds.length) throw unavailable();
  const raw =
    input.source === "manual"
      ? input.documentText!
      : input.source === "resume"
        ? resumeHtmlToText(resume?.content)
        : input.source === "cover_letter"
          ? resumeHtmlToText(resume?.coverLetter)
          : [
              resumeHtmlToText(resume?.content),
              resumeHtmlToText(resume?.coverLetter),
            ]
              .filter(Boolean)
              .join("\n\n");
  const { text, units } = splitFeedbackDocument(raw);
  const keywords = feedbackKeywords(text);
  let pool: Awaited<ReturnType<typeof feedbackEvidencePool>>;
  try {
    pool = await feedbackEvidencePool(userId, input.projectIds, keywords);
  } catch (error) {
    if (
      (error as { code?: string; cause?: { code?: string } }).code ===
        "57014" ||
      (error as { cause?: { code?: string } }).cause?.code === "57014"
    )
      throw new FeedbackError(
        503,
        "EVIDENCE_SEARCH_TIMEOUT",
        "자료 검색 제한 시간을 초과했습니다. 프로젝트 선택 범위를 줄여 다시 시도해주세요.",
      );
    throw error;
  }
  const candidates = selectFeedbackCandidates(pool, keywords);
  const config = await feedbackConfig();
  const noEvidence = !candidates.length;
  const blocked =
    !config.generationEnabled || !config.aiConfigured || noEvidence;
  const notes = [
    "검색된 발췌만 비교하므로 전체 프로젝트 자료 검토 또는 경력 진위 판정을 의미하지 않습니다.",
  ];
  if (pool.totalSegments > candidates.length)
    notes.push(
      "관련 단어 검색과 프로젝트별 표본을 사용했습니다. 선택되지 않은 자료에 추가 근거가 있을 수 있습니다.",
    );
  if (!candidates.some((c) => c.selection === "matched"))
    notes.push(
      "문서와 단어가 일치하는 구간이 없어 프로젝트 표본만 준비했습니다. 관련 자료를 추가하거나 프로젝트 선택을 확인해주세요.",
    );
  const errorCode = noEvidence
    ? "NO_READABLE_EVIDENCE"
    : !config.generationEnabled
      ? "AI_DISABLED"
      : !config.aiConfigured
        ? "AI_NOT_CONFIGURED"
        : null;
  const errorMessage = noEvidence
    ? "선택한 프로젝트에 추출된 텍스트가 없습니다. 자료를 등록하거나 추출 상태를 확인해주세요."
    : !config.generationEnabled
      ? "이 서버에서는 상세 피드백 AI 호출이 비활성화되어 있습니다. 문서와 검색 결과만 저장했습니다."
      : !config.aiConfigured
        ? "AI API 키가 설정되지 않았습니다. 문서 분할·근거 검색은 저장했으며 AI 피드백은 생성하지 않았습니다."
        : null;
  const row = await db.transaction(async (tx) => {
    await tx
      .select({ id: usersTable.id })
      .from(usersTable)
      .where(eq(usersTable.id, userId))
      .for("update");
    const [total] = await tx
      .select({ count: count() })
      .from(analyses)
      .where(eq(analyses.userId, userId));
    if (total.count >= 100)
      throw new FeedbackError(
        409,
        "HISTORY_LIMIT",
        "상세 피드백 기록은 최대 100개입니다. 이전 기록을 삭제해주세요.",
      );
    const [saved] = await tx
      .insert(analyses)
      .values({
        userId,
        resumeId: resume?.id ?? null,
        source: input.source,
        title:
          input.source === "manual"
            ? text.slice(0, 60)
            : `${resume!.title} · ${input.source === "resume" ? "이력서" : input.source === "cover_letter" ? "자기소개서" : "이력서·자기소개서"}`,
        documentText: text,
        projectIds: input.projectIds,
        units,
        candidates,
        retrieval: {
          searchedProjects: owned.length,
          readableFiles: pool.readableFiles,
          totalSegments: pool.totalSegments,
          selectedSegments: candidates.length,
          contextChars: candidates.reduce((n, c) => n + c.text.length, 0),
          keywords,
          notes,
        },
        status: blocked ? "blocked" : "prepared",
        errorCode,
        errorMessage,
      })
      .returning();
    return saved;
  });
  return serialize(row);
}
export async function getEvidenceFeedback(userId: number, id: string) {
  return serialize(await ownedAnalysis(userId, id));
}
export async function listEvidenceFeedback(
  userId: number,
  limit: number,
  offset: number,
) {
  await expired(userId);
  const [{ total }] = await db
    .select({ total: count() })
    .from(analyses)
    .where(eq(analyses.userId, userId));
  const rows = await db
    .select({
      id: analyses.id,
      title: analyses.title,
      source: analyses.source,
      status: analyses.status,
      createdAt: analyses.createdAt,
      errorMessage: analyses.errorMessage,
    })
    .from(analyses)
    .where(eq(analyses.userId, userId))
    .orderBy(desc(analyses.createdAt), analyses.id)
    .limit(limit)
    .offset(offset);
  return { analyses: rows, total, limit, offset };
}
async function verifyCandidates(
  userId: number,
  saved: ReturnType<typeof snapshot>,
  connection: Pick<typeof db, "select"> = db,
) {
  const rows = await currentOwnedSegments(
    userId,
    saved.projectIds,
    saved.candidates.map((c) => c.segmentId),
    connection,
  );
  if (
    saved.candidates.some(
      (candidate) =>
        !matches(
          candidate,
          rows.find((r) => r.id === candidate.segmentId),
        ),
    )
  ) {
    throw new FeedbackError(
      409,
      "SOURCES_CHANGED",
      "증빙이 삭제되거나 변경되었습니다. 현재 자료로 새 분석을 준비해주세요.",
    );
  }
}
let activeGenerations = 0;
export async function generateEvidenceFeedback(userId: number, id: string) {
  const existing = await ownedAnalysis(userId, id);
  if (["processing", "completed"].includes(existing.status))
    throw new FeedbackError(
      409,
      "ALREADY_STARTED",
      "진행 중이거나 완료된 분석입니다. 중복 AI 요청을 보내지 않았습니다.",
    );
  const saved = snapshot(existing),
    config = await feedbackConfig();
  if (
    !saved.candidates.length ||
    !config.aiConfigured ||
    !config.generationEnabled
  ) {
    const code = !saved.candidates.length
      ? "NO_READABLE_EVIDENCE"
      : !config.generationEnabled
        ? "AI_DISABLED"
        : "AI_NOT_CONFIGURED";
    const message =
      code === "NO_READABLE_EVIDENCE"
        ? "읽을 수 있는 증빙이 없어 AI를 호출하지 않았습니다."
        : code === "AI_DISABLED"
          ? "이 서버의 상세 피드백 AI 호출이 비활성화되어 있습니다."
          : "AI API 키가 설정되지 않아 피드백을 생성하지 않았습니다.";
    await db
      .update(analyses)
      .set({
        status: "blocked",
        errorCode: code,
        errorMessage: message,
        feedback: null,
      })
      .where(
        and(
          eq(analyses.id, id),
          eq(analyses.userId, userId),
          notInArray(analyses.status, ["processing", "completed"]),
        ),
      );
    throw new FeedbackError(503, code, message);
  }
  if (activeGenerations >= 2)
    throw new FeedbackError(
      429,
      "AI_BUSY",
      "다른 상세 피드백을 처리 중입니다. 잠시 후 다시 시도해주세요.",
    );
  activeGenerations++;
  const attemptId = randomUUID();
  let claimed = false;
  try {
    await db.transaction(async (tx) => {
      await tx
        .select({ id: usersTable.id })
        .from(usersTable)
        .where(eq(usersTable.id, userId))
        .for("update");
      const [running] = await tx
        .select({ count: count() })
        .from(analyses)
        .where(
          and(eq(analyses.userId, userId), eq(analyses.status, "processing")),
        );
      if (running.count)
        throw new FeedbackError(
          409,
          "AI_IN_PROGRESS",
          "이미 처리 중인 상세 피드백이 있습니다.",
        );
      const [updated] = await tx
        .update(analyses)
        .set({
          status: "processing",
          attemptId,
          startedAt: new Date(),
          completedAt: null,
          errorCode: null,
          errorMessage: null,
          feedback: null,
        })
        .where(
          and(
            eq(analyses.id, id),
            eq(analyses.userId, userId),
            notInArray(analyses.status, ["processing", "completed"]),
          ),
        )
        .returning({ id: analyses.id });
      if (!updated)
        throw new FeedbackError(
          409,
          "ALREADY_STARTED",
          "다른 요청이 이미 이 분석을 처리했습니다.",
        );
      claimed = true;
    });
    await verifyCandidates(userId, saved);
    const { openai, model } = await getAI();
    const response = await openai.chat.completions.create(
      {
        model,
        store: false,
        response_format: { type: "json_object" },
        max_completion_tokens: 6500,
        messages: [
          { role: "system", content: FEEDBACK_SYSTEM_PROMPT },
          {
            role: "user",
            content: JSON.stringify({
              document: existing.documentText,
              // Sentence text makes ID selection reliable for the model;
              // paragraph text already exists in document, so omit that copy.
              units: saved.units.map(({ text, ...unit }) => ({
                ...unit,
                ...(unit.kind === "sentence" ? { text } : {}),
              })),
              evidence: saved.candidates,
              retrievalLimitations: saved.retrieval.notes,
            }),
          },
        ],
      },
      { timeout: FEEDBACK_LIMITS.timeoutMs, maxRetries: 0 },
    );
    const message = response.choices[0];
    if (
      !message ||
      message.finish_reason !== "stop" ||
      !message.message.content
    )
      throw new FeedbackError(
        502,
        "INCOMPLETE_AI_RESPONSE",
        "AI 응답이 완성되지 않았습니다. 결과를 성공으로 저장하지 않았습니다.",
      );
    let raw: unknown;
    try {
      raw = JSON.parse(message.message.content);
    } catch {
      throw new FeedbackError(
        502,
        "INVALID_AI_RESPONSE",
        "AI가 올바른 JSON을 반환하지 않았습니다.",
      );
    }
    const feedback = validateFeedbackOutput(
      raw,
      existing.documentText,
      saved.units,
      saved.candidates,
    );
    // Re-read current ownership/content after generation; never accept only
    // model IDs or a stale pre-request snapshot as proof of a valid citation.
    const row = await db.transaction(async (tx) => {
      // Stage-one file/project deletion takes a project update lock. Hold a
      // shared project lock from final validation through result persistence.
      const locked = await tx
        .select({ id: projectsTable.id })
        .from(projectsTable)
        .where(
          and(
            eq(projectsTable.userId, userId),
            inArray(projectsTable.id, saved.projectIds),
          ),
        )
        .for("share");
      if (locked.length !== saved.projectIds.length)
        throw new FeedbackError(
          409,
          "SOURCES_CHANGED",
          "증빙 소유권이 변경되었습니다. 현재 자료로 새 분석을 준비해주세요.",
        );
      await verifyCandidates(userId, saved, tx);
      const [row] = await tx
        .update(analyses)
        .set({
          status: "completed",
          feedback,
          model,
          completedAt: new Date(),
          errorCode: null,
          errorMessage: null,
        })
        .where(
          and(
            eq(analyses.id, id),
            eq(analyses.userId, userId),
            eq(analyses.status, "processing"),
            eq(analyses.attemptId, attemptId),
          ),
        )
        .returning();
      return row;
    });
    if (!row)
      throw new FeedbackError(
        409,
        "ANALYSIS_CHANGED",
        "분석 상태가 변경되어 응답을 저장하지 않았습니다.",
      );
    return serialize(row);
  } catch (error) {
    const status = (error as { status?: number })?.status;
    const failure =
      error instanceof FeedbackError
        ? error
        : new FeedbackError(
            502,
            status === 401 || status === 403
              ? "AI_AUTH_ERROR"
              : status === 429
                ? "AI_RATE_LIMIT"
                : "AI_REQUEST_FAILED",
            status === 401 || status === 403
              ? "AI 인증에 실패했습니다. 관리자 설정을 확인해주세요."
              : status === 429
                ? "AI 공급자의 요청 한도에 도달했습니다. 자동 재시도하지 않았습니다."
                : "AI 요청이 실패하거나 제한 시간을 초과했습니다. 피드백은 생성 완료로 표시하지 않았습니다.",
          );
    if (claimed)
      await db
        .update(analyses)
        .set({
          status: "failed",
          feedback: null,
          errorCode: failure.code,
          errorMessage: failure.message,
          completedAt: new Date(),
        })
        .where(
          and(
            eq(analyses.id, id),
            eq(analyses.userId, userId),
            eq(analyses.status, "processing"),
            eq(analyses.attemptId, attemptId),
          ),
        );
    throw failure;
  } finally {
    activeGenerations--;
  }
}
export async function evidenceFeedbackSource(
  userId: number,
  id: string,
  segmentId: string,
) {
  const row = await ownedAnalysis(userId, id),
    saved = snapshot(row);
  const candidate = saved.candidates.find(
    (source) => source.segmentId === segmentId,
  );
  if (!candidate) throw unavailable();
  const [current] = await currentOwnedSegments(userId, saved.projectIds, [
    segmentId,
  ]);
  if (!current || !matches(candidate, current))
    throw new FeedbackError(
      410,
      "SOURCE_UNAVAILABLE",
      "원본 증빙이 삭제되거나 변경되어 현재 출처를 확인할 수 없습니다.",
    );
  return {
    ...current,
    segmentId: current.id,
    verification: "available" as const,
    excerptStart: candidate.segmentStart,
  };
}
export async function deleteEvidenceFeedback(userId: number, id: string) {
  const row = await ownedAnalysis(userId, id);
  if (row.status === "processing")
    throw new FeedbackError(
      409,
      "AI_IN_PROGRESS",
      "AI 처리 중에는 기록을 삭제할 수 없습니다.",
    );
  const [removed] = await db
    .delete(analyses)
    .where(
      and(
        eq(analyses.id, id),
        eq(analyses.userId, userId),
        notInArray(analyses.status, ["processing"]),
      ),
    )
    .returning({ id: analyses.id });
  if (!removed)
    throw new FeedbackError(
      409,
      "ANALYSIS_CHANGED",
      "분석 상태가 변경되었습니다. 다시 조회해주세요.",
    );
}
