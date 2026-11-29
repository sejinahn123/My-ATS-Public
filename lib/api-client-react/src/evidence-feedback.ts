import { customFetch } from "./custom-fetch";
import type {
  FeedbackInput,
  FeedbackConfig,
  EvidenceFeedbackAnalysis,
  EvidenceFeedbackSummary,
  EvidenceCandidate,
} from "@workspace/api-zod";
export type {
  FeedbackInput,
  FeedbackConfig,
  EvidenceFeedbackAnalysis,
  EvidenceFeedbackSummary,
  EvidenceCandidate,
  DocumentUnit,
  VerifiedFeedbackItem,
  VerifiedCitation,
} from "@workspace/api-zod";
export const feedbackKeys = {
  all: ["evidence-feedback"] as const,
  scope: (userId?: number) => ["evidence-feedback", userId] as const,
  detail: (userId: number | undefined, id: string) =>
    ["evidence-feedback", userId, id] as const,
};
const json = (method: string, body: unknown) => ({
  method,
  body: JSON.stringify(body),
  headers: { "Content-Type": "application/json" },
});
export const feedbackApi = {
  config: () => customFetch<FeedbackConfig>("/api/evidence-feedback/config"),
  list: (offset = 0) =>
    customFetch<{
      analyses: EvidenceFeedbackSummary[];
      total: number;
      limit: number;
      offset: number;
    }>(`/api/evidence-feedback?offset=${offset}`),
  prepare: (input: FeedbackInput) =>
    customFetch<EvidenceFeedbackAnalysis>(
      "/api/evidence-feedback",
      json("POST", input),
    ),
  get: (id: string) =>
    customFetch<EvidenceFeedbackAnalysis>(`/api/evidence-feedback/${id}`),
  generate: (id: string) =>
    customFetch<EvidenceFeedbackAnalysis>(
      `/api/evidence-feedback/${id}/generate`,
      json("POST", { confirmExternalProcessing: true }),
    ),
  delete: (id: string) =>
    customFetch<void>(`/api/evidence-feedback/${id}`, { method: "DELETE" }),
  source: (id: string, segmentId: string) =>
    customFetch<
      Omit<EvidenceCandidate, "selection" | "segmentStart"> & {
        id: string;
        ordinal: number;
        verification: "available";
        excerptStart: number;
      }
    >(`/api/evidence-feedback/${id}/sources/${segmentId}`),
};
