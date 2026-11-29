import { z } from "zod";

export const FEEDBACK_LIMITS = {
  documentChars: 20000,
  maxUnits: 160,
  maxProjects: 5,
  maxCandidates: 16,
  candidateChars: 1200,
  contextChars: 16000,
  maxItems: 40,
  timeoutMs: 60000,
};
export const FeedbackInputSchema = z
  .object({
    source: z.enum(["resume", "cover_letter", "combined", "manual"]),
    resumeId: z.number().int().positive().max(2147483647).optional(),
    documentText: z
      .string()
      .max(FEEDBACK_LIMITS.documentChars)
      .refine((v) => !v.includes("\0"))
      .optional(),
    projectIds: z
      .array(z.number().int().positive().max(2147483647))
      .min(1)
      .max(FEEDBACK_LIMITS.maxProjects)
      .refine((v) => new Set(v).size === v.length),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.source !== "manual" && !data.resumeId)
      ctx.addIssue({
        code: "custom",
        path: ["resumeId"],
        message: "등록 이력서를 선택해주세요.",
      });
    if (data.source === "manual" && !data.documentText?.trim())
      ctx.addIssue({
        code: "custom",
        path: ["documentText"],
        message: "분석할 원문을 입력해주세요.",
      });
  });
export const DocumentUnitSchema = z.object({
  id: z.string(),
  kind: z.enum(["paragraph", "sentence"]),
  paragraphId: z.string(),
  start: z.number().int().nonnegative(),
  end: z.number().int().positive(),
  text: z.string(),
});
export const FeedbackLocationSchema = z.object({
  kind: z.enum(["pdf", "slide", "code", "text", "notebook"]),
  page: z.number().optional(),
  slide: z.number().optional(),
  cell: z.number().optional(),
  cellType: z.string().optional(),
  lineStart: z.number(),
  lineEnd: z.number(),
});
export const EvidenceCandidateSchema = z.object({
  segmentId: z.string().uuid(),
  projectId: z.number(),
  projectName: z.string(),
  fileId: z.string().uuid(),
  originalName: z.string(),
  sha256: z.string(),
  extractorVersion: z.string(),
  location: FeedbackLocationSchema,
  text: z.string(),
  segmentStart: z.number().int().nonnegative(),
  selection: z.enum(["matched", "project_context"]),
});
export const RetrievalInfoSchema = z.object({
  searchedProjects: z.number(),
  readableFiles: z.number(),
  totalSegments: z.number(),
  selectedSegments: z.number(),
  contextChars: z.number(),
  keywords: z.array(z.string()),
  notes: z.array(z.string()),
});
const Category = z.enum([
  "specificity",
  "role_clarity",
  "evidence_gap",
  "possible_mismatch",
  "supported",
  "missing_detail",
]);
const Assessment = z.enum([
  "not_required",
  "insufficient",
  "needs_confirmation",
  "possible_mismatch",
  "supported",
]);
export const ModelFeedbackItemSchema = z
  .object({
    unitId: z.string().min(1).max(50),
    category: Category,
    assessment: Assessment,
    originalQuote: z
      .string()
      .min(2)
      .max(2000)
      .refine((v) => v.trim().length >= 2),
    explanation: z.string().trim().min(1).max(1200),
    questions: z.array(z.string().min(1).max(400)).min(1).max(4),
    actions: z.array(z.string().min(1).max(400)).min(1).max(4),
    citations: z
      .array(
        z
          .object({
            segmentId: z.string().uuid(),
            quote: z
              .string()
              .min(2)
              .max(600)
              .refine((v) => v.trim().length >= 2),
          })
          .strict(),
      )
      .max(3),
  })
  .strict();
export const ModelFeedbackSchema = z
  .object({
    items: z.array(ModelFeedbackItemSchema).max(FEEDBACK_LIMITS.maxItems),
  })
  .strict();
export const VerifiedCitationSchema = EvidenceCandidateSchema.omit({
  text: true,
  segmentStart: true,
  selection: true,
}).extend({
  quote: z.string(),
  availability: z
    .enum(["available", "unavailable", "changed"])
    .default("available"),
});
export const VerifiedFeedbackItemSchema = ModelFeedbackItemSchema.omit({
  citations: true,
}).extend({
  id: z.string().uuid(),
  start: z.number().int().nonnegative(),
  end: z.number().int().positive(),
  citations: z.array(VerifiedCitationSchema),
});
export const FeedbackStatusSchema = z.enum([
  "prepared",
  "processing",
  "completed",
  "blocked",
  "failed",
]);
export type FeedbackInput = z.infer<typeof FeedbackInputSchema>;
export type DocumentUnit = z.infer<typeof DocumentUnitSchema>;
export type EvidenceCandidate = z.infer<typeof EvidenceCandidateSchema>;
export type RetrievalInfo = z.infer<typeof RetrievalInfoSchema>;
export type VerifiedFeedbackItem = z.infer<typeof VerifiedFeedbackItemSchema>;
export type VerifiedCitation = z.infer<typeof VerifiedCitationSchema>;
export type FeedbackStatus = z.infer<typeof FeedbackStatusSchema>;
export interface EvidenceFeedbackAnalysis {
  id: string;
  title: string;
  resumeId: number | null;
  source: FeedbackInput["source"];
  documentText: string;
  projectIds: number[];
  units: DocumentUnit[];
  candidates: EvidenceCandidate[];
  retrieval: RetrievalInfo;
  status: FeedbackStatus;
  feedback: VerifiedFeedbackItem[] | null;
  errorCode: string | null;
  errorMessage: string | null;
  model: string | null;
  promptVersion: string;
  createdAt: string;
  completedAt: string | null;
}
export type EvidenceFeedbackSummary = Pick<
  EvidenceFeedbackAnalysis,
  "id" | "title" | "source" | "status" | "createdAt" | "errorMessage"
>;
export interface FeedbackConfig {
  aiConfigured: boolean;
  generationEnabled: boolean;
  limits: typeof FEEDBACK_LIMITS;
}
