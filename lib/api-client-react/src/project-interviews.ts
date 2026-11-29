import { customFetch } from "./custom-fetch";
import type {
  ProjectInterviewInput,
  ProjectInterviewAnswerInput,
  ProjectInterviewSession,
  ProjectInterviewSummary,
  ProjectInterviewConfig,
  ProjectInterviewSource,
} from "@workspace/api-zod";
export type {
  ProjectInterviewInput,
  ProjectInterviewAnswerInput,
  ProjectInterviewSession,
  ProjectInterviewTurn,
  ProjectInterviewSummary,
  ProjectInterviewConfig,
  ProjectInterviewQuestion,
  InterviewAnswerFeedback,
  ProjectInterviewSource,
} from "@workspace/api-zod";
export const projectInterviewKeys = {
  all: ["project-interviews"] as const,
  scope: (userId?: number) => ["project-interviews", userId] as const,
  detail: (userId: number | undefined, id: string) =>
    ["project-interviews", userId, id] as const,
};
const json = (method: string, body: unknown) => ({
  method,
  body: JSON.stringify(body),
  headers: { "Content-Type": "application/json" },
});
export const projectInterviewApi = {
  config: () =>
    customFetch<ProjectInterviewConfig>("/api/project-interviews/config"),
  list: (offset = 0) =>
    customFetch<{
      sessions: ProjectInterviewSummary[];
      total: number;
      limit: number;
      offset: number;
    }>(`/api/project-interviews?offset=${offset}`),
  prepare: (body: ProjectInterviewInput) =>
    customFetch<ProjectInterviewSession>(
      "/api/project-interviews",
      json("POST", body),
    ),
  get: (id: string) =>
    customFetch<ProjectInterviewSession>(`/api/project-interviews/${id}`),
  advance: (id: string, revision: number) =>
    customFetch<ProjectInterviewSession>(
      `/api/project-interviews/${id}/advance`,
      json("POST", {
        expectedRevision: revision,
        confirmExternalProcessing: true,
      }),
    ),
  answer: (id: string, turnId: string, body: ProjectInterviewAnswerInput) =>
    customFetch<ProjectInterviewSession>(
      `/api/project-interviews/${id}/turns/${turnId}/answer`,
      json("PUT", body),
    ),
  end: (id: string, revision: number) =>
    customFetch<ProjectInterviewSession>(
      `/api/project-interviews/${id}/end`,
      json("POST", { expectedRevision: revision }),
    ),
  delete: (id: string, revision: number) =>
    customFetch<void>(
      `/api/project-interviews/${id}`,
      json("DELETE", { expectedRevision: revision }),
    ),
  source: (
    id: string,
    segmentId: string,
    purpose: "prepared" | "question" | "feedback",
    turnId?: string,
  ) =>
    customFetch<ProjectInterviewSource>(
      `/api/project-interviews/${id}/sources/${segmentId}?purpose=${purpose}${turnId ? `&turnId=${turnId}` : ""}`,
    ),
};
