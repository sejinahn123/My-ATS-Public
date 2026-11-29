import { z } from "zod";
import {
  EvidenceCandidateSchema,
  VerifiedCitationSchema,
  ModelFeedbackItemSchema,
  RetrievalInfoSchema,
  type EvidenceCandidate,
  type VerifiedCitation,
  type RetrievalInfo,
} from "./evidence-feedback";

export const PROJECT_INTERVIEW_LIMITS = {
  maxProjects: 5,
  maxQuestions: 10,
  maxFollowUpDepth: 3,
  resumeChars: 20000,
  answerChars: 4000,
  conversationChars: 24000,
  maxSessions: 50,
  timeoutMs: 60000,
};
export const InterviewTopicSchema = z.enum([
  "role",
  "technology",
  "implementation",
  "problem_solving",
  "evaluation",
  "results",
  "limitations",
]);
export const ProjectInterviewInputSchema = z
  .object({
    resumeId: z.number().int().positive().max(2147483647),
    companyId: z.number().int().positive().max(2147483647).optional(),
    projectIds: z
      .array(z.number().int().positive().max(2147483647))
      .min(1)
      .max(5)
      .refine((ids) => new Set(ids).size === ids.length),
    maxQuestions: z.number().int().min(3).max(10).default(6),
    maxFollowUpDepth: z.number().int().min(0).max(3).default(2),
  })
  .strict();
export const ProjectInterviewAnswerSchema = z
  .object({
    text: z
      .string()
      .trim()
      .min(1)
      .max(4000)
      .refine((text) => !text.includes("\0")),
    expectedRevision: z.number().int().nonnegative(),
    discardFollowing: z.boolean().default(false),
    inputMode: z.literal("text").default("text"),
  })
  .strict();
const citations = ModelFeedbackItemSchema.shape.citations;
const meaningful = (max: number) => z.string().trim().min(2).max(max);
export const ModelInterviewQuestionSchema = z
  .object({
    text: meaningful(800),
    intent: meaningful(600),
    topic: InterviewTopicSchema,
    basedOnAnswerQuote: meaningful(600).nullable(),
    citations: citations.refine((v) => v.length > 0),
  })
  .strict();
export const ModelInterviewFeedbackSchema = z
  .object({
    answerQuote: meaningful(600),
    addressed: z.enum(["addressed", "partial", "unclear"]),
    strengths: z.array(meaningful(600)).max(4),
    specificsToClarify: z.array(meaningful(600)).max(4),
    evidenceAssessment: z.enum([
      "insufficient",
      "needs_confirmation",
      "possible_mismatch",
      "supported",
    ]),
    explanation: meaningful(1200),
    suggestions: z.array(meaningful(600)).min(1).max(4),
    citations,
    inconsistencies: z
      .array(
        z
          .object({
            previousTurnId: z.string().uuid(),
            previousQuote: meaningful(600),
            currentQuote: meaningful(600),
            explanation: meaningful(600),
          })
          .strict(),
      )
      .max(3),
  })
  .strict();
export const ModelInterviewResponseSchema = z
  .object({
    decision: z.enum(["first", "follow_up", "new_topic", "finish"]),
    transitionReason: meaningful(800),
    question: ModelInterviewQuestionSchema.nullable(),
    feedback: ModelInterviewFeedbackSchema.nullable(),
  })
  .strict();
export const InterviewQuestionSchema = ModelInterviewQuestionSchema.omit({
  citations: true,
}).extend({ citations: z.array(VerifiedCitationSchema) });
export const InterviewAnswerFeedbackSchema = ModelInterviewFeedbackSchema.omit({
  citations: true,
}).extend({
  citations: z.array(VerifiedCitationSchema),
  questionIntent: z.string(),
});
export const InterviewResumeSnapshotSchema = z.object({
  title: z.string(),
  text: z.string(),
});
export const InterviewCompanySnapshotSchema = z
  .object({
    name: z.string(),
    jobDescription: z.string(),
    talentProfile: z.string(),
    contextLimited: z.boolean(),
  })
  .nullable();
export type ProjectInterviewInput = z.infer<typeof ProjectInterviewInputSchema>;
export type ProjectInterviewAnswerInput = z.infer<
  typeof ProjectInterviewAnswerSchema
>;
export type ProjectInterviewQuestion = z.infer<typeof InterviewQuestionSchema>;
export type InterviewAnswerFeedback = z.infer<
  typeof InterviewAnswerFeedbackSchema
>;
export type InterviewTopic = z.infer<typeof InterviewTopicSchema>;
export type InterviewGenerationSource = "provider" | "test_mock";
export type ProjectInterviewStatus =
  | "prepared"
  | "blocked"
  | "active"
  | "processing"
  | "completed"
  | "ended"
  | "failed";
export interface ProjectInterviewTurn {
  id: string;
  ordinal: number;
  depth: number;
  topicRootId: string;
  parentTurnId: string | null;
  question: ProjectInterviewQuestion;
  transitionReason: string;
  decision: "first" | "follow_up" | "new_topic";
  answerText: string | null;
  answerRevision: number;
  answerInputMode: "text";
  answerMetadata: Record<string, unknown>;
  feedback: InterviewAnswerFeedback | null;
  questionGenerationSource: InterviewGenerationSource;
  feedbackGenerationSource: InterviewGenerationSource | null;
  questionModel: string;
  feedbackModel: string | null;
  createdAt: string;
  answeredAt: string | null;
}
export interface ProjectInterviewSession {
  id: string;
  revision: number;
  resumeId: number | null;
  companyId: number | null;
  resumeSnapshot: z.infer<typeof InterviewResumeSnapshotSchema>;
  companySnapshot: z.infer<typeof InterviewCompanySnapshotSchema>;
  projectIds: number[];
  initialCandidates: EvidenceCandidate[];
  initialRetrieval: RetrievalInfo;
  maxQuestions: number;
  maxFollowUpDepth: number;
  status: ProjectInterviewStatus;
  errorCode: string | null;
  errorMessage: string | null;
  promptVersion: string;
  createdAt: string;
  endedAt: string | null;
  turns: ProjectInterviewTurn[];
}
export type ProjectInterviewSummary = Pick<
  ProjectInterviewSession,
  "id" | "status" | "maxQuestions" | "createdAt" | "endedAt" | "errorMessage"
> & { title: string; questionCount: number };
export type ProjectInterviewSource = Omit<
  EvidenceCandidate,
  "segmentStart" | "selection"
> & {
  id: string;
  ordinal: number;
  verification: "available";
};
export interface ProjectInterviewConfig {
  aiConfigured: boolean;
  generationEnabled: boolean;
  limits: typeof PROJECT_INTERVIEW_LIMITS;
}
