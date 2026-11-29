import { parentPort, workerData } from "node:worker_threads";
import { readFile } from "node:fs/promises";
import { extractEvidence, EvidenceError } from "./evidence-extraction";

try {
  const result = await extractEvidence(
    await readFile(workerData.path),
    workerData.extension,
  );
  parentPort?.postMessage(result);
} catch (error) {
  parentPort?.postMessage({
    status: "failed",
    segments: [],
    errorCode: error instanceof EvidenceError ? error.code : "INVALID_DOCUMENT",
    errorMessage:
      error instanceof EvidenceError
        ? error.message
        : "파일 구조를 해석하지 못했습니다. 정상 파일인지 확인하고 다시 등록해주세요.",
  });
}
