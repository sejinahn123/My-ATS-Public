import { load } from "cheerio";
import { fromBuffer, type Entry, type ZipFile } from "yauzl";
import path from "node:path";
import type { EvidenceLocation } from "@workspace/db";

export const EVIDENCE_LIMITS = {
  maxFileBytes: 10 * 1024 * 1024,
  maxFilesPerProject: 20,
  maxProjectsPerUser: 50,
  maxExtractedChars: 1_000_000,
  maxSegments: 2000,
  maxPages: 200,
  timeoutMs: 20_000,
  extensions: [".pdf", ".pptx", ".md", ".txt", ".py", ".ipynb"],
};
export type ExtractedSegment = { text: string; location: EvidenceLocation };
export type ExtractionResult = {
  status: "ready" | "needs_processing" | "failed";
  errorCode: string | null;
  errorMessage: string | null;
  segments: ExtractedSegment[];
};
export class EvidenceError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
  }
}
function fail(code: string, message: string): never {
  throw new EvidenceError(code, message);
}

function decodeText(bytes: Buffer): string {
  let encoding = "utf-8";
  if (bytes[0] === 0xff && bytes[1] === 0xfe) encoding = "utf-16le";
  if (bytes[0] === 0xfe && bytes[1] === 0xff) encoding = "utf-16be";
  let text: string;
  try {
    text = new TextDecoder(encoding, { fatal: true }).decode(bytes);
  } catch {
    return fail(
      "INVALID_ENCODING",
      "텍스트 인코딩을 읽을 수 없습니다. UTF-8 또는 BOM이 있는 UTF-16으로 저장해주세요.",
    );
  }
  if (/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(text))
    fail("BINARY_TEXT", "텍스트 파일에 바이너리 데이터가 포함되어 있습니다.");
  return text.replace(/\r\n?/g, "\n");
}

function addText(
  segments: ExtractedSegment[],
  text: string,
  location: Omit<EvidenceLocation, "lineStart" | "lineEnd">,
) {
  if (/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(text))
    fail(
      "INVALID_TEXT",
      "추출된 내용에 지원하지 않는 제어 문자가 있습니다. 파일을 다시 저장해주세요.",
    );
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  let chunk = "",
    start = 1,
    end = 1,
    linesInChunk = 0;
  const flush = () => {
    if (chunk.trim())
      segments.push({
        text: chunk,
        location: { ...location, lineStart: start, lineEnd: end },
      });
    chunk = "";
    linesInChunk = 0;
    if (segments.length > EVIDENCE_LIMITS.maxSegments)
      fail(
        "TOO_MANY_SEGMENTS",
        "텍스트 조각 수가 2,000개를 초과합니다. 자료를 나누어 등록해주세요.",
      );
  };
  lines.forEach((line, i) => {
    const parts = line.match(/[\s\S]{1,4000}/gu) || [""];
    for (const part of parts) {
      if (chunk.length + part.length + 1 > 8000 || linesInChunk >= 60) flush();
      if (!linesInChunk) start = i + 1;
      chunk += (linesInChunk ? "\n" : "") + part;
      end = i + 1;
      linesInChunk++;
    }
  });
  flush();
}

// Entries are read in memory, never extracted to filesystem paths. Both declared
// and actual decompressed sizes are bounded to reject malformed/hostile ZIPs.
export async function readPptxArchive(
  buffer: Buffer,
): Promise<Map<string, Buffer>> {
  return new Promise((resolve, reject) => {
    fromBuffer(
      buffer,
      { lazyEntries: true, validateEntrySizes: true },
      (error, zip?: ZipFile) => {
        if (error || !zip) {
          reject(
            new EvidenceError(
              "INVALID_PPTX",
              "PPTX ZIP 구조가 손상되었습니다.",
            ),
          );
          return;
        }
        const files = new Map<string, Buffer>();
        const names = new Set<string>();
        let total = 0,
          count = 0,
          finished = false;
        const stop = (err: unknown) => {
          if (finished) return;
          finished = true;
          zip.close();
          reject(
            err instanceof EvidenceError
              ? err
              : new EvidenceError(
                  "INVALID_PPTX",
                  "PPTX 압축 내용을 읽지 못했습니다.",
                ),
          );
        };
        zip.on("error", stop);
        zip.on("end", () => {
          if (!finished) {
            finished = true;
            resolve(files);
          }
        });
        zip.on("entry", (entry: Entry) => {
          count++;
          total += entry.uncompressedSize;
          if (
            count > 512 ||
            total > 32 * 1024 * 1024 ||
            entry.uncompressedSize > 8 * 1024 * 1024
          ) {
            stop(
              new EvidenceError(
                "ARCHIVE_LIMIT",
                "PPTX 압축 해제 크기(전체 32MB·항목 8MB) 또는 항목 수(512개) 제한을 초과했습니다.",
              ),
            );
            return;
          }
          if (
            entry.generalPurposeBitFlag & 1 ||
            names.has(entry.fileName) ||
            /(^\/|\\|(^|\/)\.\.($|\/))/.test(entry.fileName)
          ) {
            stop(
              new EvidenceError(
                "UNSAFE_ARCHIVE",
                "암호화되었거나 안전하지 않은 PPTX 압축 구조입니다.",
              ),
            );
            return;
          }
          names.add(entry.fileName);
          if (
            !/^(\[Content_Types\]\.xml|ppt\/presentation\.xml|ppt\/_rels\/presentation\.xml\.rels|ppt\/slides\/slide\d+\.xml)$/.test(
              entry.fileName,
            )
          ) {
            zip.readEntry();
            return;
          }
          zip.openReadStream(entry, (err, stream) => {
            if (err || !stream) {
              stop(err);
              return;
            }
            let size = 0;
            const chunks: Buffer[] = [];
            stream.on("error", stop);
            stream.on("data", (data: Buffer) => {
              size += data.length;
              if (size > 8 * 1024 * 1024) {
                stream.destroy();
                stop(
                  new EvidenceError(
                    "ARCHIVE_LIMIT",
                    "PPTX 압축 해제 크기 제한을 초과했습니다.",
                  ),
                );
              } else chunks.push(data);
            });
            stream.on("end", () => {
              if (!finished) {
                files.set(entry.fileName, Buffer.concat(chunks));
                zip.readEntry();
              }
            });
          });
        });
        zip.readEntry();
      },
    );
  });
}

function xml(buffer: Buffer | undefined) {
  if (!buffer)
    return fail("INVALID_PPTX", "PPTX의 필수 문서 또는 슬라이드가 없습니다.");
  const text = decodeText(buffer);
  if (/<!DOCTYPE|<!ENTITY/i.test(text))
    fail("UNSAFE_XML", "외부 엔티티가 있는 XML은 지원하지 않습니다.");
  return load(text, { xml: true });
}

async function pptx(buffer: Buffer, segments: ExtractedSegment[]) {
  const files = await readPptxArchive(buffer);
  const contentTypes = xml(files.get("[Content_Types].xml"));
  if (
    !contentTypes("Override")
      .toArray()
      .some(
        (node) =>
          contentTypes(node).attr("ContentType") ===
          "application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml",
      )
  ) {
    fail(
      "INVALID_PPTX",
      "일반 PPTX 프레젠테이션 파일이 아닙니다. 매크로 포함 형식은 지원하지 않습니다.",
    );
  }
  const presentation = xml(files.get("ppt/presentation.xml"));
  const rels = xml(files.get("ppt/_rels/presentation.xml.rels"));
  const slides = presentation("p\\:sldId").toArray();
  if (!slides.length) fail("INVALID_PPTX", "PPTX에 슬라이드 목록이 없습니다.");
  if (slides.length > EVIDENCE_LIMITS.maxPages)
    fail("PAGE_LIMIT", "슬라이드는 최대 200장까지 지원합니다.");
  let blank = 0;
  slides.forEach((node, index) => {
    const id = presentation(node).attr("r:id");
    const rel = rels("Relationship")
      .toArray()
      .find((n) => rels(n).attr("Id") === id);
    if (
      !rel ||
      rels(rel).attr("TargetMode") === "External" ||
      !rels(rel).attr("Type")?.endsWith("/slide")
    )
      fail("INVALID_PPTX", "슬라이드 참조가 올바르지 않습니다.");
    const target = rels(rel).attr("Target") || "";
    const key = target.startsWith("/")
      ? target.slice(1)
      : path.posix.normalize(`ppt/${target}`);
    if (!/^ppt\/slides\/slide\d+\.xml$/.test(key))
      fail("INVALID_PPTX", "슬라이드 경로가 올바르지 않습니다.");
    const $ = xml(files.get(key));
    const text = $("a\\:p")
      .toArray()
      .map((p) =>
        $(p)
          .find("a\\:t")
          .toArray()
          .map((t) => $(t).text())
          .join(""),
      )
      .join("\n");
    if (!text.trim()) blank++;
    addText(segments, text, { kind: "slide", slide: index + 1 });
  });
  return blank;
}

async function pdf(buffer: Buffer, segments: ExtractedSegment[]) {
  const { default: PDFParser } = await import("pdf2json");
  const data = await new Promise<import("pdf2json").Output>(
    (resolve, reject) => {
      const parser = new PDFParser();
      parser.once("pdfParser_dataError", () => {
        parser.destroy();
        reject(
          new EvidenceError(
            "INVALID_PDF",
            "PDF가 손상되었거나 암호화되어 내용을 읽을 수 없습니다.",
          ),
        );
      });
      parser.once("pdfParser_dataReady", (result) => {
        parser.destroy();
        resolve(result);
      });
      const owned = Buffer.alloc(buffer.length);
      buffer.copy(owned);
      parser.parseBuffer(owned);
    },
  );
  if (data.Pages.length > EVIDENCE_LIMITS.maxPages)
    fail("PAGE_LIMIT", "PDF는 최대 200페이지까지 지원합니다.");
  let blank = 0;
  data.Pages.forEach((page, index) => {
    const text = [...page.Texts]
      .sort((a, b) => a.y - b.y || a.x - b.x)
      // pdf2json 4 returns plain Unicode, not URI-encoded strings. Decoding
      // corrupts literal %xx text and throws on ordinary percentages like 80.95%.
      .map((item) => item.R.map((run) => run.T).join(""))
      .join("\n");
    if (!text.trim()) blank++;
    addText(segments, text, { kind: "pdf", page: index + 1 });
  });
  return blank;
}

export async function extractEvidence(
  bytes: Buffer,
  extension: string,
): Promise<ExtractionResult> {
  const segments: ExtractedSegment[] = [];
  let blank = 0;
  if (bytes.length > EVIDENCE_LIMITS.maxFileBytes)
    fail("FILE_TOO_LARGE", "파일 크기는 최대 10MB입니다.");
  if (extension === ".pdf") blank = await pdf(bytes, segments);
  else if (extension === ".pptx") blank = await pptx(bytes, segments);
  else if (extension === ".ipynb") {
    let notebook;
    try {
      notebook = JSON.parse(decodeText(bytes));
    } catch (error) {
      if (error instanceof EvidenceError) throw error;
      return fail(
        "INVALID_NOTEBOOK",
        "Notebook JSON 형식이 올바르지 않습니다.",
      );
    }
    if (
      notebook?.nbformat !== 4 ||
      !Array.isArray(notebook.cells) ||
      notebook.cells.length > 1000
    )
      fail(
        "INVALID_NOTEBOOK",
        "nbformat 4, 최대 1,000개 셀의 Notebook만 지원합니다.",
      );
    notebook.cells.forEach(
      (cell: { cell_type?: string; source?: unknown }, index: number) => {
        if (
          !cell ||
          !["code", "markdown", "raw"].includes(cell.cell_type || "")
        )
          fail(
            "INVALID_NOTEBOOK",
            `${index + 1}번 셀 형식이 올바르지 않습니다.`,
          );
        const source =
          typeof cell.source === "string"
            ? cell.source
            : Array.isArray(cell.source) &&
                cell.source.every((v) => typeof v === "string")
              ? cell.source.join("")
              : null;
        if (source === null)
          fail(
            "INVALID_NOTEBOOK",
            `${index + 1}번 셀의 source를 읽을 수 없습니다.`,
          );
        addText(segments, source, {
          kind: "notebook",
          cell: index + 1,
          cellType: cell.cell_type,
        });
      },
    );
  } else if ([".txt", ".md", ".py"].includes(extension)) {
    const text = decodeText(bytes);
    if (text.length > EVIDENCE_LIMITS.maxExtractedChars)
      fail(
        "TEXT_LIMIT",
        "추출 텍스트는 최대 100만 자입니다. 자료를 나누어 등록해주세요.",
      );
    addText(segments, text, { kind: extension === ".py" ? "code" : "text" });
  } else fail("UNSUPPORTED_TYPE", "지원하지 않는 파일 형식입니다.");
  if (
    segments.reduce((n, s) => n + s.text.length, 0) >
    EVIDENCE_LIMITS.maxExtractedChars
  )
    fail("TEXT_LIMIT", "추출 텍스트는 최대 100만 자입니다.");
  const needsProcessing = blank > 0 || segments.length === 0;
  return {
    status: needsProcessing ? "needs_processing" : "ready",
    segments,
    errorCode: needsProcessing
      ? segments.length
        ? "PARTIAL_TEXT"
        : "NO_EXTRACTABLE_TEXT"
      : null,
    errorMessage: needsProcessing
      ? segments.length
        ? `${blank}개 페이지/슬라이드에 추출 가능한 텍스트가 없습니다. 이미지 내용은 추가 처리가 필요합니다.`
        : "추출 가능한 텍스트가 없습니다. 이미지 또는 스캔 자료는 추가 처리가 필요합니다."
      : null,
  };
}
