import { customFetch } from "./custom-fetch";

export interface Project {
  id: number;
  userId: number;
  name: string;
  description: string;
  createdAt: string;
  updatedAt: string;
}
export interface EvidenceLimits {
  maxFileBytes: number;
  maxFilesPerProject: number;
  maxProjectsPerUser: number;
  maxExtractedChars: number;
  maxSegments: number;
  maxPages: number;
  timeoutMs: number;
  extensions: string[];
}
export interface EvidenceFile {
  id: string;
  projectId: number;
  originalName: string;
  extension: string;
  mimeType: string;
  byteSize: number;
  sha256: string;
  status: "processing" | "ready" | "needs_processing" | "failed";
  errorCode: string | null;
  errorMessage: string | null;
  extractorVersion: string;
  extractedChars: number;
  segmentCount: number;
  createdAt: string;
  processedAt: string | null;
}
export interface EvidenceSegment {
  id: string;
  fileId: string;
  ordinal: number;
  text: string;
  location: {
    kind: "pdf" | "slide" | "code" | "text" | "notebook";
    page?: number;
    slide?: number;
    cell?: number;
    cellType?: string;
    lineStart: number;
    lineEnd: number;
  };
}
export interface EvidenceSearchSegment extends EvidenceSegment {
  originalName: string;
  sha256: string;
  extractorVersion: string;
}
export const projectQueryKeys = {
  all: ["projects"] as const,
  scope: (userId?: number) => ["projects", userId] as const,
  detail: (id: number, userId?: number) => ["projects", userId, id] as const,
  file: (id: number, fileId: string, offset: number, userId?: number) =>
    ["projects", userId, id, "files", fileId, offset] as const,
};
const url = (id: number) => `/api/projects/${id}`;
const json = (method: string, data: unknown) => ({
  method,
  body: JSON.stringify(data),
  headers: { "Content-Type": "application/json" },
});
export const projectApi = {
  list: () =>
    customFetch<{ projects: Project[]; limits: EvidenceLimits }>(
      "/api/projects",
    ),
  create: (data: { name: string; description: string }) =>
    customFetch<Project>("/api/projects", json("POST", data)),
  get: (id: number) =>
    customFetch<{
      project: Project;
      files: EvidenceFile[];
      limits: EvidenceLimits;
    }>(url(id)),
  update: (id: number, data: { name: string; description: string }) =>
    customFetch<Project>(url(id), json("PATCH", data)),
  delete: (id: number) => customFetch<void>(url(id), { method: "DELETE" }),
  upload: (id: number, file: File) => {
    const body = new FormData();
    body.append("file", file);
    return customFetch<EvidenceFile>(`${url(id)}/files`, {
      method: "POST",
      body,
    });
  },
  file: (id: number, fileId: string, offset = 0) =>
    customFetch<{
      file: EvidenceFile;
      segments: EvidenceSegment[];
      total: number;
      limit: number;
      offset: number;
    }>(`${url(id)}/files/${fileId}?offset=${offset}`),
  deleteFile: (id: number, fileId: string) =>
    customFetch<void>(`${url(id)}/files/${fileId}`, { method: "DELETE" }),
  downloadUrl: (id: number, fileId: string) =>
    `${url(id)}/files/${fileId}/download`,
  search: (id: number, q: string) =>
    customFetch<{
      segments: EvidenceSearchSegment[];
      total: number;
      limit: number;
      offset: number;
    }>(`${url(id)}/segments?q=${encodeURIComponent(q)}`),
};
