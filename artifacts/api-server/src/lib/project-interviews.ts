import { and, eq, inArray, count, desc, asc, gt, sql } from "drizzle-orm";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import {
  db,
  projectInterviewSessionsTable as sessions,
  projectInterviewTurnsTable as turns,
  projectsTable,
  resumesTable,
  companiesTable,
  usersTable,
} from "@workspace/db";
import {
  PROJECT_INTERVIEW_LIMITS,
  InterviewResumeSnapshotSchema,
  InterviewCompanySnapshotSchema,
  EvidenceCandidateSchema,
  RetrievalInfoSchema,
  InterviewQuestionSchema,
  InterviewAnswerFeedbackSchema,
  type ProjectInterviewInput,
  type ProjectInterviewAnswerInput,
  type ProjectInterviewSession,
  type ProjectInterviewTurn,
  type EvidenceCandidate,
  type VerifiedCitation,
} from "@workspace/api-zod";
import { getAIConfig } from "./openai";
import { getProjectInterviewAI } from "./project-interview-ai";
import { resumeHtmlToText } from "./resume-text";
import {
  FeedbackError,
  feedbackKeywords,
  selectFeedbackCandidates,
} from "./evidence-feedback-core";
import {
  feedbackEvidencePool,
  currentOwnedSegments,
} from "./project-evidence-search";
import { evidenceCandidateMatches } from "./evidence-grounding";
import {
  allowedInterviewDecisions,
  validateInterviewResponse,
  PROJECT_INTERVIEW_SYSTEM_PROMPT,
} from "./project-interview-core";

type SessionRow = typeof sessions.$inferSelect;
type TurnRow = typeof turns.$inferSelect;
const notFound = () =>
  new FeedbackError(404, "NOT_FOUND", "면접 또는 자료를 찾을 수 없습니다.");
const stale = () =>
  new FeedbackError(
    409,
    "STALE_REVISION",
    "다른 요청으로 면접이 변경되었습니다. 최신 기록을 확인한 뒤 다시 시도해주세요.",
  );
const parseCandidates = (value: unknown) =>
  z.array(EvidenceCandidateSchema).parse(value);
export async function projectInterviewConfig() {
  const config = await getAIConfig();
  return {
    aiConfigured: !!config.apiKey,
    generationEnabled: process.env.PROJECT_INTERVIEW_AI_DISABLED !== "1",
    limits: PROJECT_INTERVIEW_LIMITS,
  };
}
async function expire(userId: number) {
  await db
    .update(sessions)
    .set({
      status: "failed",
      revision: sql`${sessions.revision} + 1`,
      attemptId: null,
      errorCode: "AI_INTERRUPTED",
      errorMessage:
        "질문 생성 기록이 중단되었습니다. 이미 전송된 요청이 있을 수 있어 자동 재시도하지 않았습니다.",
    })
    .where(
      and(
        eq(sessions.userId, userId),
        eq(sessions.status, "processing"),
        sql`${sessions.startedAt} < now() - interval '2 minutes'`,
      ),
    );
}
async function owned(userId: number, id: string) {
  await expire(userId);
  const [row] = await db
    .select()
    .from(sessions)
    .where(and(eq(sessions.id, id), eq(sessions.userId, userId)));
  if (!row) throw notFound();
  return row;
}
function decodeTurn(row: TurnRow): ProjectInterviewTurn {
  return {
    id: row.id,
    ordinal: row.ordinal,
    depth: row.depth,
    topicRootId: row.topicRootId,
    parentTurnId: row.parentTurnId,
    question: InterviewQuestionSchema.parse(row.question),
    decision: row.decision as ProjectInterviewTurn["decision"],
    transitionReason: row.transitionReason,
    answerText: row.answerText,
    answerRevision: row.answerRevision,
    answerInputMode: "text",
    answerMetadata: z.record(z.unknown()).parse(row.answerMetadata),
    feedback:
      row.feedback === null
        ? null
        : InterviewAnswerFeedbackSchema.parse(row.feedback),
    questionGenerationSource:
      row.questionGenerationSource as ProjectInterviewTurn["questionGenerationSource"],
    feedbackGenerationSource:
      row.feedbackGenerationSource as ProjectInterviewTurn["feedbackGenerationSource"],
    questionModel: row.questionModel,
    feedbackModel: row.feedbackModel,
    createdAt: row.createdAt.toISOString(),
    answeredAt: row.answeredAt?.toISOString() || null,
  };
}
async function turnRows(id: string) {
  return db
    .select()
    .from(turns)
    .where(eq(turns.sessionId, id))
    .orderBy(asc(turns.ordinal));
}
async function serialize(row: SessionRow): Promise<ProjectInterviewSession> {
  const stored = await turnRows(row.id),
    result = stored.map(decodeTurn),
    projectIds = z.array(z.number()).parse(row.projectIds);
  const all = stored.flatMap((turn) => [
    ...parseCandidates(turn.questionCandidates),
    ...(turn.feedbackCandidates
      ? parseCandidates(turn.feedbackCandidates)
      : []),
  ]);
  const current = await currentOwnedSegments(row.userId, projectIds, [
    ...new Set(all.map((c) => c.segmentId)),
  ]);
  const decorate = (
    citations: VerifiedCitation[],
    candidates: EvidenceCandidate[],
  ) => {
    for (const citation of citations) {
      const source = current.find((s) => s.id === citation.segmentId),
        candidate = candidates.find((c) => c.segmentId === citation.segmentId);
      citation.availability = !source
        ? "unavailable"
        : candidate &&
            evidenceCandidateMatches(candidate, source) &&
            source.text.includes(citation.quote)
          ? "available"
          : "changed";
    }
  };
  result.forEach((turn, i) => {
    decorate(
      turn.question.citations,
      parseCandidates(stored[i].questionCandidates),
    );
    if (turn.feedback)
      decorate(
        turn.feedback.citations,
        parseCandidates(stored[i].feedbackCandidates || []),
      );
  });
  return {
    id: row.id,
    revision: row.revision,
    resumeId: row.resumeId,
    companyId: row.companyId,
    resumeSnapshot: InterviewResumeSnapshotSchema.parse(row.resumeSnapshot),
    companySnapshot: InterviewCompanySnapshotSchema.parse(row.companySnapshot),
    projectIds,
    initialCandidates: parseCandidates(row.initialCandidates),
    initialRetrieval: RetrievalInfoSchema.parse(row.initialRetrieval),
    maxQuestions: row.maxQuestions,
    maxFollowUpDepth: row.maxFollowUpDepth,
    status: row.status as ProjectInterviewSession["status"],
    errorCode: row.errorCode,
    errorMessage: row.errorMessage,
    promptVersion: row.promptVersion,
    createdAt: row.createdAt.toISOString(),
    endedAt: row.endedAt?.toISOString() || null,
    turns: result,
  };
}
async function evidenceContext(
  userId: number,
  projectIds: number[],
  query: string,
) {
  const projects = await db
    .select({ id: projectsTable.id })
    .from(projectsTable)
    .where(
      and(
        eq(projectsTable.userId, userId),
        inArray(projectsTable.id, projectIds),
      ),
    );
  if (projects.length !== projectIds.length)
    throw new FeedbackError(
      409,
      "SOURCES_CHANGED",
      "프로젝트가 삭제되거나 소유권이 변경되었습니다. 현재 자료로 새 면접을 준비해주세요.",
    );
  const keywords = feedbackKeywords(query);
  let pool: Awaited<ReturnType<typeof feedbackEvidencePool>>;
  try {
    pool = await feedbackEvidencePool(userId, projectIds, keywords);
  } catch (error) {
    if (
      (error as { cause?: { code?: string }; code?: string }).code ===
        "57014" ||
      (error as { cause?: { code?: string } }).cause?.code === "57014"
    )
      throw new FeedbackError(
        503,
        "SEARCH_TIMEOUT",
        "자료 검색 시간이 초과되었습니다. 선택한 프로젝트 범위를 줄여주세요.",
      );
    throw error;
  }
  const candidates = selectFeedbackCandidates(pool, keywords);
  return {
    candidates,
    retrieval: {
      searchedProjects: projects.length,
      readableFiles: pool.readableFiles,
      totalSegments: pool.totalSegments,
      selectedSegments: candidates.length,
      contextChars: candidates.reduce((n, c) => n + c.text.length, 0),
      keywords,
      notes: [
        "현재 답변과 관련된 발췌 및 프로젝트 표본만 사용합니다. 전체 자료 검토나 경력 진위 판정을 의미하지 않습니다.",
        ...(!candidates.some((c) => c.selection === "matched")
          ? ["관련 단어 일치가 없어 프로젝트 표본만 선택했습니다."]
          : []),
      ],
    },
  };
}
export async function prepareProjectInterview(
  userId: number,
  input: ProjectInterviewInput,
) {
  const [[resume], companyRows] = await Promise.all([
    db
      .select()
      .from(resumesTable)
      .where(
        and(
          eq(resumesTable.id, input.resumeId),
          eq(resumesTable.userId, userId),
        ),
      ),
    input.companyId
      ? db
          .select()
          .from(companiesTable)
          .where(
            and(
              eq(companiesTable.id, input.companyId),
              eq(companiesTable.userId, userId),
            ),
          )
      : Promise.resolve([]),
  ]);
  if (!resume || (input.companyId && !companyRows.length)) throw notFound();
  if (resume.localOnly) throw new FeedbackError(409, "LOCAL_ONLY_RESUME", "로컬 전용 이력서는 외부 AI 프로젝트 면접에 사용할 수 없습니다.");
  const text = [
    resumeHtmlToText(resume.content),
    resumeHtmlToText(resume.coverLetter),
  ]
    .filter(Boolean)
    .join("\n\n");
  if (!text)
    throw new FeedbackError(
      400,
      "EMPTY_RESUME",
      "이력서 또는 자기소개서 내용을 먼저 작성해주세요.",
    );
  if (text.length > PROJECT_INTERVIEW_LIMITS.resumeChars)
    throw new FeedbackError(
      400,
      "RESUME_TOO_LONG",
      "면접용 이력서·자소서 합계는 최대 20,000자입니다. 내용을 나누어 준비해주세요.",
    );
  const company = companyRows[0],
    job = resumeHtmlToText(company?.jobDescription),
    talent = resumeHtmlToText(company?.talentProfile);
  const companySnapshot = company
    ? {
        name: company.name,
        jobDescription: job.slice(0, 5000),
        talentProfile: talent.slice(0, 2000),
        contextLimited: job.length > 5000 || talent.length > 2000,
      }
    : null;
  const context = await evidenceContext(userId, input.projectIds, text),
    config = await projectInterviewConfig();
  const code = !context.candidates.length
    ? "NO_READABLE_EVIDENCE"
    : !config.generationEnabled
      ? "AI_DISABLED"
      : !config.aiConfigured
        ? "AI_NOT_CONFIGURED"
        : null;
  const message =
    code === "NO_READABLE_EVIDENCE"
      ? "선택한 프로젝트에 읽을 수 있는 텍스트가 없습니다. 자료 등록과 추출 상태를 확인해주세요."
      : code
        ? "AI 미설정 또는 생성 비활성화 상태입니다. 면접 준비만 저장했으며 질문을 생성하지 않았습니다."
        : null;
  const row = await db.transaction(async (tx) => {
    await tx
      .select({ id: usersTable.id })
      .from(usersTable)
      .where(eq(usersTable.id, userId))
      .for("update");
    const [total] = await tx
      .select({ count: count() })
      .from(sessions)
      .where(eq(sessions.userId, userId));
    if (total.count >= PROJECT_INTERVIEW_LIMITS.maxSessions)
      throw new FeedbackError(
        409,
        "SESSION_LIMIT",
        "프로젝트 검증 면접은 최대 50개입니다. 이전 기록을 삭제해주세요.",
      );
    const [saved] = await tx
      .insert(sessions)
      .values({
        userId,
        resumeId: resume.id,
        companyId: company?.id || null,
        resumeSnapshot: { title: resume.title, text },
        companySnapshot,
        projectIds: input.projectIds,
        initialCandidates: context.candidates,
        initialRetrieval: context.retrieval,
        maxQuestions: input.maxQuestions,
        maxFollowUpDepth: input.maxFollowUpDepth,
        status: code ? "blocked" : "prepared",
        errorCode: code,
        errorMessage: message,
      })
      .returning();
    return saved;
  });
  return serialize(row);
}
export async function getProjectInterview(userId: number, id: string) {
  return serialize(await owned(userId, id));
}
export async function listProjectInterviews(
  userId: number,
  limit: number,
  offset: number,
) {
  await expire(userId);
  const [{ total }] = await db
    .select({ total: count() })
    .from(sessions)
    .where(eq(sessions.userId, userId));
  const rows = await db
    .select({
      id: sessions.id,
      status: sessions.status,
      maxQuestions: sessions.maxQuestions,
      createdAt: sessions.createdAt,
      endedAt: sessions.endedAt,
      errorMessage: sessions.errorMessage,
      title: sql<string>`${sessions.resumeSnapshot}->>'title'`,
      questionCount: sql<number>`(select count(*)::int from project_interview_turns where session_id=${sessions.id})`,
    })
    .from(sessions)
    .where(eq(sessions.userId, userId))
    .orderBy(desc(sessions.createdAt), sessions.id)
    .limit(limit)
    .offset(offset);
  return { sessions: rows, total, limit, offset };
}
export async function saveProjectInterviewAnswer(
  userId: number,
  id: string,
  turnId: string,
  input: ProjectInterviewAnswerInput,
) {
  await owned(userId, id);
  const saved = await db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(sessions)
      .where(and(eq(sessions.id, id), eq(sessions.userId, userId)))
      .for("update");
    if (!row) throw notFound();
    if (row.revision !== input.expectedRevision) throw stale();
    if (row.status === "ended")
      throw new FeedbackError(
        409,
        "SESSION_ENDED",
        "종료한 면접은 읽기 전용입니다. 새 면접을 시작해주세요.",
      );
    const history = await tx
        .select()
        .from(turns)
        .where(eq(turns.sessionId, id))
        .orderBy(turns.ordinal),
      current = history.find((t) => t.id === turnId);
    if (!current) throw notFound();
    if (current.answerText === input.text) return row;
    const following = history.filter((t) => t.ordinal > current.ordinal);
    if (
      (following.length || current.feedback || row.status === "processing") &&
      !input.discardFollowing
    )
      throw new FeedbackError(
        409,
        "DEPENDENT_TURNS",
        "답변을 수정하면 해당 피드백과 이후 질문·답변이 무효화됩니다. 삭제 확인 후 다시 요청해주세요.",
      );
    const chars =
      history
        .filter((t) => t.ordinal < current.ordinal)
        .reduce((n, t) => n + (t.answerText?.length || 0), 0) +
      input.text.length;
    if (chars > PROJECT_INTERVIEW_LIMITS.conversationChars)
      throw new FeedbackError(
        400,
        "CONVERSATION_TOO_LONG",
        "답변 합계는 최대 24,000자입니다. 앞선 답변을 줄이거나 면접을 종료해주세요.",
      );
    const invalidated = [
      ...z.array(z.string()).parse(current.invalidatedNextQuestions),
      ...following
        .slice(0, 1)
        .map((t) => InterviewQuestionSchema.parse(t.question).text),
    ].slice(-10);
    if (following.length)
      await tx
        .delete(turns)
        .where(
          and(eq(turns.sessionId, id), gt(turns.ordinal, current.ordinal)),
        );
    await tx
      .update(turns)
      .set({
        answerText: input.text,
        answerRevision: current.answerRevision + 1,
        answerInputMode: "text",
        answerMetadata: {},
        answeredAt: new Date(),
        feedback: null,
        feedbackCandidates: null,
        feedbackGenerationSource: null,
        feedbackModel: null,
        invalidatedNextQuestions: invalidated,
      })
      .where(and(eq(turns.id, turnId), eq(turns.sessionId, id)));
    const [updated] = await tx
      .update(sessions)
      .set({
        revision: row.revision + 1,
        status: "active",
        attemptId: null,
        errorCode: null,
        errorMessage: null,
        endedAt: null,
      })
      .where(eq(sessions.id, id))
      .returning();
    return updated;
  });
  return serialize(saved);
}
let activeGenerations = 0;
export async function advanceProjectInterview(
  userId: number,
  id: string,
  expectedRevision: number,
) {
  const existing = await owned(userId, id);
  if (existing.revision !== expectedRevision) throw stale();
  if (["ended", "completed", "processing"].includes(existing.status))
    throw new FeedbackError(
      409,
      "SESSION_NOT_READY",
      "종료되었거나 이미 생성 중인 면접입니다. 중복 AI 요청은 보내지 않았습니다.",
    );
  const rows = await turnRows(id),
    history = rows.map(decodeTurn),
    current = history.at(-1);
  if (current && (!current.answerText || current.feedback))
    throw new FeedbackError(
      409,
      "ANSWER_REQUIRED",
      "현재 질문에 답변을 저장한 뒤 다음 질문을 요청해주세요.",
    );
  const config = await projectInterviewConfig();
  if (!config.aiConfigured || !config.generationEnabled) {
    await db
      .update(sessions)
      .set({
        status: "blocked",
        revision: sql`${sessions.revision} + 1`,
        errorCode: !config.generationEnabled
          ? "AI_DISABLED"
          : "AI_NOT_CONFIGURED",
        errorMessage:
          "AI 미설정 또는 생성 비활성화로 질문·피드백을 생성하지 않았습니다.",
      })
      .where(
        and(
          eq(sessions.id, id),
          eq(sessions.userId, userId),
          eq(sessions.revision, expectedRevision),
          sql`${sessions.status} not in ('ended','completed','processing')`,
        ),
      );
    throw new FeedbackError(
      503,
      !config.generationEnabled ? "AI_DISABLED" : "AI_NOT_CONFIGURED",
      "AI 미설정 또는 생성 비활성화 상태입니다. 저장된 답변은 유지됩니다.",
    );
  }
  if (activeGenerations >= 2)
    throw new FeedbackError(
      429,
      "AI_BUSY",
      "다른 프로젝트 면접을 처리 중입니다. 잠시 후 다시 시도해주세요.",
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
        .from(sessions)
        .where(
          and(eq(sessions.userId, userId), eq(sessions.status, "processing")),
        );
      if (running.count)
        throw new FeedbackError(
          409,
          "AI_IN_PROGRESS",
          "이미 생성 중인 프로젝트 검증 면접이 있습니다.",
        );
      const [row] = await tx
        .update(sessions)
        .set({
          status: "processing",
          attemptId,
          startedAt: new Date(),
          errorCode: null,
          errorMessage: null,
        })
        .where(
          and(
            eq(sessions.id, id),
            eq(sessions.userId, userId),
            eq(sessions.revision, expectedRevision),
            sql`${sessions.status} not in ('processing','ended','completed')`,
          ),
        )
        .returning({ id: sessions.id });
      if (!row) throw stale();
      claimed = true;
    });
    const resume = InterviewResumeSnapshotSchema.parse(existing.resumeSnapshot),
      company = InterviewCompanySnapshotSchema.parse(existing.companySnapshot),
      projectIds = z.array(z.number()).parse(existing.projectIds);
    const query = current
      ? `${current.answerText}\n${current.answerText}\n${current.question.text}\n${resume.text.slice(0, 1500)}`
      : resume.text;
    const context = await evidenceContext(userId, projectIds, query);
    if (!context.candidates.length)
      throw new FeedbackError(
        503,
        "NO_READABLE_EVIDENCE",
        "현재 프로젝트에서 읽을 수 있는 근거가 없습니다. 자료 등록과 추출 상태를 확인해주세요.",
      );
    const invalidated = rows.length
      ? z.array(z.string()).parse(rows.at(-1)!.invalidatedNextQuestions)
      : [];
    const ai = await getProjectInterviewAI();
    const payload = {
      resume: resume.text,
      company,
      history: history.map((turn) => ({
        id: turn.id,
        ordinal: turn.ordinal,
        question: turn.question.text,
        intent: turn.question.intent,
        topic: turn.question.topic,
        depth: turn.depth,
        answer: turn.answerText,
        answerRevision: turn.answerRevision,
      })),
      latestAnswer: current?.answerText || null,
      evidence: context.candidates,
      retrievalLimitations: context.retrieval.notes,
      allowedDecisions: allowedInterviewDecisions(
        history,
        existing.maxQuestions,
        existing.maxFollowUpDepth,
      ),
      maxQuestions: existing.maxQuestions,
      maxFollowUpDepth: existing.maxFollowUpDepth,
      avoidQuestions: [
        ...history.map((turn) => turn.question.text),
        ...invalidated,
      ],
    };
    const response = await ai.openai.chat.completions.create(
      {
        model: ai.model,
        store: false,
        response_format: { type: "json_object" },
        max_completion_tokens: 4500,
        messages: [
          { role: "system", content: PROJECT_INTERVIEW_SYSTEM_PROMPT },
          { role: "user", content: JSON.stringify(payload) },
        ],
      },
      { timeout: PROJECT_INTERVIEW_LIMITS.timeoutMs, maxRetries: 0 },
    );
    const choice = response.choices[0];
    if (!choice || choice.finish_reason !== "stop" || !choice.message.content)
      throw new FeedbackError(
        502,
        "INCOMPLETE_AI_RESPONSE",
        "AI 응답이 완성되지 않았습니다. 가짜 질문이나 피드백을 저장하지 않았습니다.",
      );
    let raw: unknown;
    try {
      raw = JSON.parse(choice.message.content);
    } catch {
      throw new FeedbackError(
        502,
        "INVALID_AI_RESPONSE",
        "AI가 올바른 JSON을 반환하지 않았습니다.",
      );
    }
    const result = validateInterviewResponse(raw, {
      history,
      candidates: context.candidates,
      maxQuestions: existing.maxQuestions,
      maxDepth: existing.maxFollowUpDepth,
      resumeText: resume.text,
      companyText: company
        ? `${company.name}\n${company.jobDescription}\n${company.talentProfile}`
        : "",
      invalidatedQuestions: invalidated,
    });
    const saved = await db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(sessions)
        .where(and(eq(sessions.id, id), eq(sessions.userId, userId)))
        .for("update");
      if (
        !row ||
        row.status !== "processing" ||
        row.revision !== expectedRevision ||
        row.attemptId !== attemptId
      )
        throw stale();
      const locked = await tx
        .select({ id: projectsTable.id })
        .from(projectsTable)
        .where(
          and(
            eq(projectsTable.userId, userId),
            inArray(projectsTable.id, projectIds),
          ),
        )
        .for("share");
      if (locked.length !== projectIds.length)
        throw new FeedbackError(
          409,
          "SOURCES_CHANGED",
          "생성 중 프로젝트 소유권 또는 자료가 변경되었습니다.",
        );
      const live = await currentOwnedSegments(
        userId,
        projectIds,
        context.candidates.map((c) => c.segmentId),
        tx,
      );
      if (
        context.candidates.some(
          (c) =>
            !evidenceCandidateMatches(
              c,
              live.find((s) => s.id === c.segmentId),
            ),
        )
      )
        throw new FeedbackError(
          409,
          "SOURCES_CHANGED",
          "생성 중 근거가 삭제되거나 변경되어 결과를 저장하지 않았습니다.",
        );
      if (current && result.feedback)
        await tx
          .update(turns)
          .set({
            feedback: result.feedback,
            feedbackCandidates: context.candidates,
            feedbackGenerationSource: ai.origin,
            feedbackModel: ai.model,
          })
          .where(
            and(
              eq(turns.id, current.id),
              eq(turns.sessionId, id),
              eq(turns.answerRevision, current.answerRevision),
            ),
          );
      if (result.question) {
        const questionId = randomUUID(),
          depth = result.decision === "follow_up" ? current!.depth + 1 : 0;
        await tx
          .insert(turns)
          .values({
            id: questionId,
            sessionId: id,
            ordinal: history.length + 1,
            depth,
            topicRootId:
              result.decision === "follow_up"
                ? current!.topicRootId
                : questionId,
            parentTurnId: result.decision === "follow_up" ? current!.id : null,
            question: result.question,
            decision: result.decision,
            transitionReason: result.transitionReason,
            questionCandidates: context.candidates,
            questionGenerationSource: ai.origin,
            questionModel: ai.model,
          });
      }
      const [updated] = await tx
        .update(sessions)
        .set({
          status: result.decision === "finish" ? "completed" : "active",
          revision: row.revision + 1,
          attemptId: null,
          errorCode: null,
          errorMessage: null,
          endedAt: result.decision === "finish" ? new Date() : null,
        })
        .where(eq(sessions.id, id))
        .returning();
      return updated;
    });
    return serialize(saved);
  } catch (error) {
    const code = (error as { status?: number })?.status;
    const failure =
      error instanceof FeedbackError
        ? error
        : new FeedbackError(
            502,
            code === 401 || code === 403
              ? "AI_AUTH_ERROR"
              : code === 429
                ? "AI_RATE_LIMIT"
                : "AI_REQUEST_FAILED",
            "AI 요청이 실패하거나 제한 시간을 초과했습니다. 질문·답변은 유지되며 자동 재시도하지 않았습니다.",
          );
    if (claimed)
      await db
        .update(sessions)
        .set({
          status:
            failure.code === "NO_READABLE_EVIDENCE" ? "blocked" : "failed",
          revision: sql`${sessions.revision} + 1`,
          attemptId: null,
          errorCode: failure.code,
          errorMessage: failure.message,
        })
        .where(
          and(
            eq(sessions.id, id),
            eq(sessions.userId, userId),
            eq(sessions.status, "processing"),
            eq(sessions.revision, expectedRevision),
            eq(sessions.attemptId, attemptId),
          ),
        );
    throw failure;
  } finally {
    activeGenerations--;
  }
}
export async function endProjectInterview(
  userId: number,
  id: string,
  expectedRevision: number,
) {
  await owned(userId, id);
  const row = await db.transaction(async (tx) => {
    const [current] = await tx
      .select()
      .from(sessions)
      .where(and(eq(sessions.id, id), eq(sessions.userId, userId)))
      .for("update");
    if (!current) throw notFound();
    if (current.revision !== expectedRevision) throw stale();
    if (["ended", "completed"].includes(current.status)) return current;
    const [saved] = await tx
      .update(sessions)
      .set({
        status: "ended",
        revision: current.revision + 1,
        attemptId: null,
        endedAt: new Date(),
        errorCode: null,
        errorMessage: null,
      })
      .where(eq(sessions.id, id))
      .returning();
    return saved;
  });
  return serialize(row);
}
export async function deleteProjectInterview(
  userId: number,
  id: string,
  expectedRevision: number,
) {
  const existing = await owned(userId, id);
  if (existing.revision !== expectedRevision) throw stale();
  if (existing.status === "processing")
    throw new FeedbackError(
      409,
      "AI_IN_PROGRESS",
      "생성 중에는 기록을 삭제할 수 없습니다. 면접을 종료한 뒤 삭제해주세요.",
    );
  const [row] = await db
    .delete(sessions)
    .where(
      and(
        eq(sessions.id, id),
        eq(sessions.userId, userId),
        eq(sessions.revision, expectedRevision),
        sql`${sessions.status} <> 'processing'`,
      ),
    )
    .returning({ id: sessions.id });
  if (!row) throw stale();
}
export async function projectInterviewSource(
  userId: number,
  id: string,
  segmentId: string,
  purpose: "prepared" | "question" | "feedback",
  turnId?: string,
) {
  const row = await owned(userId, id);
  let candidates = parseCandidates(row.initialCandidates);
  if (purpose !== "prepared") {
    if (!turnId)
      throw new FeedbackError(
        400,
        "TURN_REQUIRED",
        "질문 또는 답변의 출처 확인에는 대화 ID가 필요합니다.",
      );
    const [turn] = await db
      .select()
      .from(turns)
      .where(and(eq(turns.id, turnId), eq(turns.sessionId, id)));
    if (!turn) throw notFound();
    candidates = parseCandidates(
      (purpose === "question"
        ? turn.questionCandidates
        : turn.feedbackCandidates) || [],
    );
  }
  const candidate = candidates.find((c) => c.segmentId === segmentId);
  if (!candidate) throw notFound();
  const [current] = await currentOwnedSegments(
    userId,
    z.array(z.number()).parse(row.projectIds),
    [segmentId],
  );
  if (!evidenceCandidateMatches(candidate, current))
    throw new FeedbackError(
      410,
      "SOURCE_UNAVAILABLE",
      "원본 근거가 삭제되거나 변경되어 현재 출처를 확인할 수 없습니다.",
    );
  return {
    ...current,
    segmentId: current.id,
    verification: "available" as const,
  };
}
