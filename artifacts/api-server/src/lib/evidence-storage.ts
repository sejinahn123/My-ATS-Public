import path from "node:path";
import { fileURLToPath } from "node:url";
import { mkdir, writeFile, rename, rm } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { Worker } from "node:worker_threads";
import { EVIDENCE_LIMITS, type ExtractionResult } from "./evidence-extraction";

// The API entry lives in artifacts/api-server/dist. No static route
// exposes this directory. Only server-generated IDs become path components.
export const evidenceRoot = path.resolve(
  process.env.EVIDENCE_STORAGE_DIR ||
    fileURLToPath(
      new URL("../../../.local/project-evidence/", import.meta.url),
    ),
);
export function evidencePath(
  userId: number,
  projectId: number,
  fileId?: string,
) {
  const result = path.resolve(
    evidenceRoot,
    String(userId),
    String(projectId),
    ...(fileId ? [fileId] : []),
  );
  if (!result.startsWith(evidenceRoot + path.sep))
    throw new Error("Invalid evidence path");
  return result;
}
export async function saveEvidence(
  userId: number,
  projectId: number,
  fileId: string,
  bytes: Buffer,
) {
  const filename = evidencePath(userId, projectId, fileId);
  await mkdir(path.dirname(filename), { recursive: true });
  await writeFile(filename, bytes, { flag: "wx", mode: 0o600 });
  return filename;
}
export async function stageRemoval(filename: string) {
  const staged = `${filename}.deleting-${randomUUID()}`;
  try {
    await rename(filename, staged);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
  return {
    restore: () => rename(staged, filename),
    finish: () => rm(staged, { recursive: true, force: true }),
  };
}
export function runEvidenceExtraction(
  filename: string,
  extension: string,
): Promise<ExtractionResult> {
  return new Promise((resolve) => {
    const worker = new Worker(
      new URL("./lib/evidence-extractor-worker.mjs", import.meta.url),
      {
        workerData: { path: filename, extension },
        resourceLimits: { maxOldGenerationSizeMb: 128, stackSizeMb: 4 },
      },
    );
    let complete = false;
    const finish = (result: ExtractionResult) => {
      if (complete) return;
      complete = true;
      clearTimeout(timer);
      void worker.terminate();
      resolve(result);
    };
    const timer = setTimeout(
      () =>
        finish({
          status: "failed",
          segments: [],
          errorCode: "EXTRACTION_TIMEOUT",
          errorMessage:
            "텍스트 추출 시간이 20초를 초과했습니다. 자료를 나누거나 다시 저장해 등록해주세요.",
        }),
      EVIDENCE_LIMITS.timeoutMs,
    );
    worker.once("message", finish);
    worker.once("error", () =>
      finish({
        status: "failed",
        segments: [],
        errorCode: "EXTRACTION_ERROR",
        errorMessage:
          "추출 작업이 중단되었습니다. 복잡하거나 손상된 파일인지 확인해주세요.",
      }),
    );
    worker.once("exit", () => {
      if (!complete)
        finish({
          status: "failed",
          segments: [],
          errorCode: "EXTRACTION_INTERRUPTED",
          errorMessage:
            "추출 작업이 완료되지 않았습니다. 파일을 다시 등록해주세요.",
        });
    });
  });
}
