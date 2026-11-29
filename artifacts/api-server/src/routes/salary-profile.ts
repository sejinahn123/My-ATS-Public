import { randomUUID } from "node:crypto";
import { Router, type Request, type Response } from "express";
import { and, eq, sql } from "drizzle-orm";
import { analysesTable, companiesTable, db, resumesTable } from "@workspace/db";
import { z } from "zod";
import { requireAuth } from "../middlewares/auth";
import { resumeHtmlToText } from "../lib/resume-text";
import {
  reviewCareerReport,
  reviewRoadmapWithHasa,
  salaryHasaEnabled,
  suggestWithHasa,
} from "../lib/salary-hasa";
import {
  makeCareerDiagnosis,
  applyReportReview,
  type CareerReport,
} from "../lib/career-report";
import {
  findReportEvidence,
  ownsReportProjects,
  reportEvidenceCurrent,
} from "../lib/career-report-evidence";
import { matchNcs } from "../lib/ncs-competencies";
import {
  countWorkMonths,
  selection,
  suggestResumeFacts,
  salaryChoices,
  type SalarySelection,
} from "../lib/salary-statistics";
import {
  addProfileVersion,
  dashboardResult,
  hashInput,
  storedScope,
  storedSelection,
  type CareerState,
  type StoredHasaSuggestion,
} from "../lib/career-dashboard";
import {
  createRoadmapTasks,
  roadmapInput,
  type CareerRoadmap,
  type RoadmapReview,
} from "../lib/career-roadmap";

const router = Router();
const idSchema = z.coerce.number().int().positive().max(2147483647);
const revision = z.number().int().nonnegative().max(2147483647);
const options = z.object({
  analysisId: idSchema.optional(),
  ncsCode: z
    .string()
    .regex(/^\d{8}$/)
    .optional(),
  ncsQuery: z.string().trim().max(60).optional(),
  roadmapId: z.string().uuid().optional(),
});
const saveInput = selection.extend({ expectedRevision: revision.optional() });
const roadmapRequest = z
  .object({
    action: z.literal("roadmap"),
    input: roadmapInput,
    useHasa: z.boolean(),
    confirm: z.boolean(),
    expectedRevision: revision,
  })
  .strict();
const reportRequest = z
  .object({
    action: z.literal("report"),
    refresh: z.boolean().optional(),
    projectIds: z.array(z.number().int().positive().max(2147483647)).max(5),
    useHasa: z.boolean(),
  })
  .strict()
  .refine(
    (input) => new Set(input.projectIds).size === input.projectIds.length,
  );
const candidateRequest = z.object({ confirm: z.literal(true) }).strict();
const taskEdit = z
  .object({
    roadmapId: z.string().uuid(),
    expectedRevision: revision,
    week: z.number().int().min(1).max(8),
    completed: z.boolean(),
    plannedMinutes: z.number().int().multipleOf(15).positive().max(2400),
  })
  .strict();
type Resume = typeof resumesTable.$inferSelect;

class ProfileError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
const needed = () =>
  new ProfileError(
    409,
    "현재 이력서와 확인한 조건을 다시 저장한 뒤 시도해주세요.",
  );
const roadmapChanged = () =>
  new ProfileError(
    409,
    "이력서 또는 리포트가 변경되었습니다. 새로고침한 뒤 다시 시도해 주세요.",
  );
const invalid = () => new ProfileError(400, "요청 조건을 확인해주세요.");

function resumeText(resume: Resume) {
  return resumeHtmlToText(resume.content);
}
function contextFor(resume: Resume, scope: string, job: string) {
  return dashboardResult(
    resumeText(resume),
    job,
    storedSelection(resume.salaryProfiles, scope),
  );
}
function currentRevision(state: CareerState) {
  return state.versions.at(-1)?.revision ?? 0;
}

function resolveSuggestion(
  suggestion: StoredHasaSuggestion,
  facts: ReturnType<typeof suggestResumeFacts>,
  cached: boolean,
) {
  return {
    role:
      suggestion.roleIndex === null
        ? null
        : (facts.roles[suggestion.roleIndex] ?? null),
    periods: suggestion.periodIndexes
      .map((index) => facts.periods[index])
      .filter(Boolean),
    method: "hasa" as const,
    cached,
  };
}
function providerFailure(reason: string) {
  if (reason === "rate_limit")
    throw new ProfileError(
      429,
      "Hasa 요청 한도에 도달했습니다. 잠시 후 시도해주세요.",
    );
  if (reason === "timeout")
    throw new ProfileError(504, "Hasa 응답 시간이 초과되었습니다.");
  if (reason === "invalid_response")
    throw new ProfileError(
      502,
      "Hasa 응답 형식 또는 후보 출처를 검증하지 못했습니다.",
    );
  throw new ProfileError(503, "Hasa 설정 또는 연결을 확인해주세요.");
}
const pendingHasa = new Set<number>();
async function withHasa<T>(userId: number, action: () => Promise<T>) {
  if (!salaryHasaEnabled())
    throw new ProfileError(503, "Hasa 검토가 비활성화되어 있습니다.");
  if (pendingHasa.has(userId))
    throw new ProfileError(429, "이전 Hasa 요청을 처리 중입니다.");
  pendingHasa.add(userId);
  try {
    return await action();
  } finally {
    pendingHasa.delete(userId);
  }
}

async function salaryProfile(req: Request, res: Response) {
  res.set("Cache-Control", "private, no-store");
  const resumeId = idSchema.safeParse(req.params.id);
  const query = options.safeParse(req.query);
  if (!resumeId.success || !query.success) throw invalid();
  const { analysisId, ncsCode, ncsQuery, roadmapId } = query.data;
  const userId = req.session.userId!;
  const ownedResume = and(
    eq(resumesTable.id, resumeId.data),
    eq(resumesTable.userId, userId),
  );
  const [resume] = await db.select().from(resumesTable).where(ownedResume);
  if (!resume) throw new ProfileError(404, "이력서를 찾을 수 없습니다.");
  let job = "";
  const scope = String(analysisId ?? "career");
  if (analysisId) {
    const [analysis] = await db
      .select({ description: companiesTable.jobDescription })
      .from(analysesTable)
      .innerJoin(
        companiesTable,
        and(
          eq(companiesTable.id, analysesTable.companyId),
          eq(companiesTable.userId, userId),
        ),
      )
      .where(
        and(
          eq(analysesTable.id, analysisId),
          eq(analysesTable.userId, userId),
          eq(analysesTable.resumeId, resume.id),
        ),
      );
    if (!analysis) throw new ProfileError(404, "심사 기록을 찾을 수 없습니다.");
    job = resumeHtmlToText(analysis.description);
  }

  async function write(
    update: (
      record: Resume,
      state: CareerState,
    ) => { state: CareerState; selection?: SalarySelection },
  ) {
    return db.transaction(async (tx) => {
      const [record] = await tx
        .select()
        .from(resumesTable)
        .where(ownedResume)
        .for("update");
      if (!record) throw new ProfileError(404, "이력서를 찾을 수 없습니다.");
      const updated = update(
        record,
        storedScope(record.careerDashboard, scope),
      );
      await tx
        .update(resumesTable)
        .set({
          careerDashboard: sql`jsonb_set(${resumesTable.careerDashboard}, ARRAY[${scope}]::text[], ${JSON.stringify(updated.state)}::jsonb)`,
          ...(updated.selection
            ? {
                salaryProfiles: sql`jsonb_set(${resumesTable.salaryProfiles}, ARRAY[${scope}]::text[], ${JSON.stringify(updated.selection)}::jsonb)`,
              }
            : {}),
        })
        .where(ownedResume);
      return updated.state;
    });
  }

  let state = storedScope(resume.careerDashboard, scope);
  let selected = storedSelection(resume.salaryProfiles, scope);
  const text = resumeText(resume);
  const facts = suggestResumeFacts(text, job);
  const result = dashboardResult(text, job, selected);
  const reportVersion = (snapshot: typeof result) =>
    hashInput(["career-report-v2", snapshot.context, snapshot.asOf]);
  async function activeReport(snapshot: typeof result, saved?: CareerReport) {
    if (!saved || saved.context !== reportVersion(snapshot)) return null;
    if (
      !(await ownsReportProjects(userId, saved.projectIds)) ||
      !(await reportEvidenceCurrent(userId, saved.projectIds, saved.evidence))
    )
      return null;
    return saved;
  }
  const suggestionKey = hashInput(["hasa-facts-v1", text, job, result.asOf]);

  if (req.method === "PATCH") {
    const parsed = taskEdit.safeParse(req.body);
    if (!parsed.success) throw invalid();
    const {
      roadmapId: id,
      expectedRevision,
      week,
      completed,
      plannedMinutes,
    } = parsed.data;
    state = await write((record, old) => {
      const plan = old.roadmaps.find((item) => item.id === id);
      if (!plan) throw new ProfileError(404, "로드맵을 찾을 수 없습니다.");
      if (
        plan.context !== contextFor(record, scope, job).context ||
        plan.profileRevision !== currentRevision(old) ||
        (plan.reportKey !== undefined && plan.reportKey !== old.report?.key) ||
        plan.editRevision !== expectedRevision
      )
        throw needed();
      if (plannedMinutes > plan.input.weeklyMinutes)
        throw new ProfileError(400, "주당 가능 시간을 넘을 수 없습니다.");
      return {
        state: {
          ...old,
          roadmaps: old.roadmaps.map((item) =>
            item.id === id
              ? {
                  ...item,
                  editRevision: item.editRevision + 1,
                  tasks: item.tasks.map((task) =>
                    task.week === week
                      ? { ...task, completed, plannedMinutes }
                      : task,
                  ),
                }
              : item,
          ),
        },
      };
    });
    res.json(state.roadmaps.find((item) => item.id === id));
    return;
  }

  if (req.method === "POST") {
    if (req.body?.action === "report") {
      const parsed = reportRequest.safeParse(req.body);
      if (!parsed.success) throw invalid();
      if (text.trim().length < 8)
        throw new ProfileError(422, "분석할 수 있는 이력서 내용이 부족합니다.");
      const projectIds = [...parsed.data.projectIds].sort((a, b) => a - b);
      if (!(await ownsReportProjects(userId, projectIds)))
        throw new ProfileError(404, "첨부할 프로젝트를 찾을 수 없습니다.");

      const context = reportVersion(result);
      const evidence = await findReportEvidence(userId, projectIds, text);
      const diagnosis = makeCareerDiagnosis(
        text,
        job ? suggestResumeFacts(text) : facts,
        selected,
        result.ncs,
        result.asOf,
        evidence,
      );
      const useHasa = parsed.data.useHasa && diagnosis.findings.length > 0;
      const contentKey = hashInput([
        context,
        projectIds,
        evidence.map((item) => [
          item.segmentId,
          item.sha256,
          item.quote,
          item.location,
        ]),
        useHasa,
      ]);
      const cachedReport =
        state.report?.contentKey === contentKey ? state.report : undefined;
      if (cachedReport && !parsed.data.refresh) {
        res.json(cachedReport);
        return;
      }

      const generate = async () => {
        let report: CareerReport = {
          key: "",
          version: 0,
          contentKey,
          context,
          createdAt: new Date().toISOString(),
          target: selected?.targetRole || null,
          projectIds,
          evidence,
          diagnosis,
          method: "document",
        };
        if (useHasa && cachedReport?.review) {
          report = {
            ...report,
            method: "hasa",
            review: cachedReport.review,
            diagnosis: applyReportReview(diagnosis, cachedReport.review),
          };
        } else if (useHasa) {
          const answer = await reviewCareerReport(
            diagnosis,
            result.ncs,
            evidence.length > 0,
          );
          if (answer.status !== "suggested")
            throw providerFailure(answer.reason);
          report = {
            ...report,
            diagnosis: applyReportReview(diagnosis, answer.value),
            method: "hasa",
            review: answer.value,
          };
        }
        if (
          !(await ownsReportProjects(userId, projectIds)) ||
          !(await reportEvidenceCurrent(userId, projectIds, evidence))
        )
          throw needed();
        const saved = await write((record, old) => {
          if (reportVersion(contextFor(record, scope, job)) !== context)
            throw needed();
          if (!parsed.data.refresh && old.report?.contentKey === contentKey)
            return { state: old };
          const version = (old.report?.version ?? (old.report ? 1 : 0)) + 1;
          return {
            state: {
              ...old,
              report: {
                ...report,
                version,
                key: hashInput([contentKey, version]),
              },
            },
          };
        });
        return saved.report!;
      };
      res.json(
        useHasa && !cachedReport?.review
          ? await withHasa(userId, generate)
          : await generate(),
      );
      return;
    }
    if (req.body?.action === "roadmap") {
      const parsed = roadmapRequest.safeParse(req.body);
      if (!parsed.success) throw invalid();
      const { input, useHasa, confirm, expectedRevision } = parsed.data;
      if (expectedRevision !== currentRevision(state)) throw roadmapChanged();
      const method = useHasa ? "hasa_choices" : "rules";
      const savedTarget = selected?.targetRole;
      const sameTarget = input.targetRole === savedTarget;
      const planNcs = sameTarget
        ? result.ncs
        : matchNcs(text, input.targetRole);
      const report =
        !savedTarget || sameTarget
          ? await activeReport(result, state.report)
          : null;
      const same = (plan: CareerRoadmap) =>
        plan.context === result.context &&
        plan.profileRevision === expectedRevision &&
        hashInput(plan.input) === hashInput(input) &&
        plan.method === method &&
        plan.reportKey === report?.key;
      const saved = state.roadmaps.filter(same).at(-1);
      if (saved) {
        res.json(saved);
        return;
      }
      let review: RoadmapReview | undefined;
      if (useHasa) {
        if (!confirm) throw invalid();
        const idea = await withHasa(userId, () =>
          reviewRoadmapWithHasa(input, planNcs, facts),
        );
        if (idea.status !== "suggested") throw providerFailure(idea.reason);
        review = idea.value;
      }
      let created: CareerRoadmap | undefined;
      await write((record, old) => {
        if (
          contextFor(record, scope, job).context !== result.context ||
          currentRevision(old) !== expectedRevision ||
          (report && old.report?.key !== report.key)
        )
          throw roadmapChanged();
        created = old.roadmaps.filter(same).at(-1);
        if (created) return { state: old };
        created = {
          id: randomUUID(),
          context: result.context,
          profileRevision: expectedRevision,
          createdAt: new Date().toISOString(),
          editRevision: 0,
          input,
          method,
          ...(report ? { reportKey: report.key } : {}),
          tasks: createRoadmapTasks(
            input,
            planNcs,
            review,
            report?.diagnosis.findings,
          ),
        };
        return { state: { ...old, roadmaps: [...old.roadmaps, created] } };
      });
      res.json(created);
      return;
    }
    if (!candidateRequest.safeParse(req.body).success) throw invalid();
    if (!salaryHasaEnabled())
      throw new ProfileError(503, "Hasa 검토가 비활성화되어 있습니다.");
    if (state.suggestion?.inputHash === suggestionKey) {
      res.json(resolveSuggestion(state.suggestion, facts, true));
      return;
    }
    const candidate = await withHasa(userId, () =>
      suggestWithHasa(facts, result.asOf),
    );
    if (candidate.status !== "suggested")
      throw providerFailure(candidate.reason);
    const suggestion = {
      inputHash: suggestionKey,
      roleIndex: candidate.roleIndex,
      periodIndexes: candidate.periodIndexes,
    };
    await write((record, old) => {
      if (resumeText(record) !== text) throw needed();
      return { state: { ...old, suggestion } };
    });
    res.json(resolveSuggestion(suggestion, facts, false));
    return;
  }

  let dashboard = result;
  if (req.method === "PUT") {
    const parsed = saveInput.safeParse(req.body);
    if (!parsed.success) throw invalid();
    const { expectedRevision, ...input } = parsed.data;
    if (!result.table)
      throw new ProfileError(
        503,
        "2025년 공식 임금 데이터를 읽을 수 없습니다.",
      );
    selected = input;
    dashboard = dashboardResult(text, job, selected);
    if (!dashboard.table?.rows.some((row) => row.code === input.occupationCode))
      throw invalid();
    if (input.ncsCode && dashboard.ncs.status !== "matched") throw invalid();
    state = await write((record, old) => {
      if (
        (expectedRevision !== undefined &&
          currentRevision(old) !== expectedRevision) ||
        resumeText(record) !== text
      )
        throw needed();
      return {
        state: addProfileVersion(old, input, dashboard),
        selection: input,
      };
    });
  }

  const previewCode = ncsCode ?? (ncsQuery ? undefined : selected?.ncsCode);
  const ncs =
    ncsCode || ncsQuery
      ? matchNcs(text, selected?.targetRole || job, previewCode, ncsQuery)
      : dashboard.ncs;
  const last = state.versions.at(-1);
  const occupations = [
    ...new Map(
      dashboard.table?.rows.map((row) => [
        row.code,
        { code: row.code, label: row.label },
      ]),
    ).values(),
  ];
  const plan = roadmapId
    ? state.roadmaps.find((item) => item.id === roadmapId)
    : state.roadmaps.at(-1);
  if (roadmapId && !plan)
    throw new ProfileError(404, "로드맵을 찾을 수 없습니다.");
  const versionCurrent = last?.context === dashboard.context;
  const report = await activeReport(dashboard, state.report);
  const stale = (item: CareerRoadmap) =>
    item.context !== dashboard.context ||
    item.profileRevision !== currentRevision(state) ||
    (item.reportKey !== undefined && item.reportKey !== report?.key);
  const estimate =
    last && !versionCurrent && req.method !== "PUT"
      ? { status: "unavailable" as const, reason: "profile_stale" }
      : versionCurrent
        ? last.estimate
        : dashboard.estimate;
  const suggestions = salaryChoices(
    facts,
    selected,
    dashboard.table,
    dashboard.asOf,
  );
  const confirmedCareer =
    selected && selected.entryLevel === (selected.periods.length === 0)
      ? countWorkMonths(selected.periods, dashboard.asOf)
      : null;
  res.json({
    asOf: dashboard.asOf,
    occupations,
    salaryCandidates: suggestions.candidates,
    proposedCareer: suggestions.proposedCareer,
    confirmedCareer: confirmedCareer?.ok ? confirmedCareer : null,
    facts,
    selected,
    ncs,
    estimate,
    desiredSalary: resume.desiredSalary,
    hasaEnabled: salaryHasaEnabled(),
    aiSuggestion:
      state.suggestion?.inputHash === suggestionKey && salaryHasaEnabled()
        ? resolveSuggestion(state.suggestion, facts, true)
        : null,
    report,
    reportNeedsRefresh: !!state.report && !report,
    revision: currentRevision(state),
    versionCurrent,
    versions: [...state.versions].reverse().map((version) => ({
      revision: version.revision,
      createdAt: version.createdAt,
      selected: version.selected,
      ncsCode: version.ncsCode,
      estimate:
        version.estimate.status === "estimated"
          ? {
              status: "estimated",
              annualWon: version.estimate.annualWon,
              cell: version.estimate.cell,
              source: version.estimate.source,
              months: version.estimate.months,
            }
          : version.estimate,
    })),
    roadmap: plan ? { ...plan, stale: stale(plan) } : null,
    roadmaps: [...state.roadmaps].reverse().map((item) => ({
      id: item.id,
      createdAt: item.createdAt,
      revision: item.profileRevision,
      stale: stale(item),
      targetRole: item.input.targetRole,
    })),
  });
}

for (const method of ["get", "put", "post", "patch"] as const) {
  router[method](
    "/resumes/:id/salary-profile",
    requireAuth,
    async (req, res) => {
      try {
        await salaryProfile(req, res);
      } catch (error) {
        if (error instanceof ProfileError) {
          res.status(error.status).json({ error: error.message });
          return;
        }
        req.log?.error("Career dashboard request failed");
        res.status(500).json({
          error: "커리어 분석 정보를 저장하거나 불러오지 못했습니다.",
        });
      }
    },
  );
}
export default router;
