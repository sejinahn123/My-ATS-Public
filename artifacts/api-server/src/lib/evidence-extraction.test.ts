import { describe, expect, it } from "vitest";
import { extractEvidence, EVIDENCE_LIMITS } from "./evidence-extraction";
import {
  pdfFixture,
  pptxFixture,
  zipFixture,
} from "../../../../scripts/evidence-fixtures.mjs";

describe("project evidence text extraction", () => {
  it("preserves page-local reading lines in a multi-page text PDF", async () => {
    const result = await extractEvidence(
      pdfFixture(["First line\nAccuracy 80.95%", "Next page\nRecall 100%"]),
      ".pdf",
    );
    expect(result.segments).toEqual([
      {
        text: "First line\nAccuracy 80.95%",
        location: { kind: "pdf", page: 1, lineStart: 1, lineEnd: 2 },
      },
      {
        text: "Next page\nRecall 100%",
        location: { kind: "pdf", page: 2, lineStart: 1, lineEnd: 2 },
      },
    ]);
  });
  it("accepts a valid raster-only PDF and marks OCR as additional processing", async () => {
    const stream =
      "q 100 0 0 100 50 50 cm BI /W 1 /H 1 /BPC 8 /CS /RGB /F /ASCIIHexDecode ID ff0000> EI Q";
    const objects = [
      "<< /Type /Catalog /Pages 2 0 R >>",
      "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << >> /Contents 4 0 R >>",
      `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    ];
    let body = "%PDF-1.4\n";
    const offsets: number[] = [];
    objects.forEach((object, i) => {
      offsets.push(Buffer.byteLength(body));
      body += `${i + 1} 0 obj\n${object}\nendobj\n`;
    });
    const xref = Buffer.byteLength(body);
    body += `xref\n0 5\n0000000000 65535 f \n${offsets.map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    expect(await extractEvidence(Buffer.from(body), ".pdf")).toMatchObject({
      status: "needs_processing",
      errorCode: "NO_EXTRACTABLE_TEXT",
      segments: [],
    });
  });
  it("preserves literal percentages and URI-looking text in a normal PDF", async () => {
    const text = "Accuracy 80.95% / literal %20 %E4%B8%AD / 100%";
    const result = await extractEvidence(pdfFixture([text]), ".pdf");
    expect(result.status).toBe("ready");
    expect(result.segments).toEqual([
      { text, location: { kind: "pdf", page: 1, lineStart: 1, lineEnd: 1 } },
    ]);
  });
  it("retains page positions around a page needing OCR without reporting a parse failure", async () => {
    const result = await extractEvidence(
      pdfFixture(["Accuracy 80.95%", "", "Recall 100%"]),
      ".pdf",
    );
    expect(result.status).toBe("needs_processing");
    expect(result.errorCode).toBe("PARTIAL_TEXT");
    expect(
      result.segments.map((s) => [
        s.location.page,
        s.location.lineStart,
        s.location.lineEnd,
        s.text,
      ]),
    ).toEqual([
      [1, 1, 1, "Accuracy 80.95%"],
      [3, 1, 1, "Recall 100%"],
    ]);
  });
  it("reports a structurally invalid PDF separately from a valid PDF with no text", async () => {
    await expect(
      extractEvidence(Buffer.from("%PDF-1.4\nnot a document"), ".pdf"),
    ).rejects.toMatchObject({ code: "INVALID_PDF" });
  });
  it("preserves PDF page numbers and page-specific text", async () => {
    const result = await extractEvidence(pdfFixture(), ".pdf");
    expect(result.status).toBe("ready");
    expect(result.segments.map((s) => [s.location.page, s.text])).toEqual([
      [1, "Evidence page one"],
      [2, "Evidence page two"],
    ]);
  });
  it("marks blank and partially readable PDFs without inventing text", async () => {
    const blank = await extractEvidence(pdfFixture([""]), ".pdf");
    expect(blank).toMatchObject({
      status: "needs_processing",
      errorCode: "NO_EXTRACTABLE_TEXT",
      segments: [],
    });
    const partial = await extractEvidence(
      pdfFixture(["Actual text", ""]),
      ".pdf",
    );
    expect(partial).toMatchObject({
      status: "needs_processing",
      errorCode: "PARTIAL_TEXT",
    });
    expect(partial.segments).toHaveLength(1);
  });
  it("uses presentation order rather than numeric slide filenames", async () => {
    const result = await extractEvidence(
      pptxFixture(["First", "Second"], [2, 1]),
      ".pptx",
    );
    expect(result.segments.map((s) => [s.location.slide, s.text])).toEqual([
      [1, "Second"],
      [2, "First"],
    ]);
  });
  it("retains readable slides while flagging an image-only slide", async () => {
    const result = await extractEvidence(
      pptxFixture(["Real evidence", ""]),
      ".pptx",
    );
    expect(result).toMatchObject({
      status: "needs_processing",
      errorCode: "PARTIAL_TEXT",
    });
    expect(result.segments).toHaveLength(1);
  });
  it("preserves blank code lines and line numbers across chunks", async () => {
    const source = Array.from({ length: 125 }, (_, i) =>
      i === 1 ? "" : `line ${i + 1}`,
    ).join("\r\n");
    const result = await extractEvidence(Buffer.from(source), ".py");
    expect(
      result.segments.map((s) => [s.location.lineStart, s.location.lineEnd]),
    ).toEqual([
      [1, 60],
      [61, 120],
      [121, 125],
    ]);
    expect(result.segments[0].text).toContain("line 1\n\nline 3");
  });
  it("reads UTF-8 Markdown and BOM-encoded UTF-16 text as plain text", async () => {
    const markdown = await extractEvidence(
      Buffer.from("# 실험\n<script>alert(1)</script>"),
      ".md",
    );
    expect(markdown.segments[0].text).toContain("<script>");
    const utf16 = Buffer.concat([
      Buffer.from([0xff, 0xfe]),
      Buffer.from("한글 자료", "utf16le"),
    ]);
    expect((await extractEvidence(utf16, ".txt")).segments[0].text).toBe(
      "한글 자료",
    );
  });
  it("keeps Notebook cell numbers/types and ignores execution outputs", async () => {
    const result = await extractEvidence(
      Buffer.from(
        JSON.stringify({
          nbformat: 4,
          cells: [
            { cell_type: "markdown", source: ["# Project\n", "Evidence"] },
            {
              cell_type: "code",
              source: 'raise Exception("never execute")',
              outputs: [{ text: "DO NOT EXTRACT THIS" }],
            },
          ],
        }),
      ),
      ".ipynb",
    );
    expect(
      result.segments.map((s) => [s.location.cell, s.location.cellType]),
    ).toEqual([
      [1, "markdown"],
      [2, "code"],
    ]);
    expect(JSON.stringify(result)).not.toContain("DO NOT EXTRACT THIS");
  });
  it("rejects corrupt Notebook, binary text, unsupported types and invalid UTF-8", async () => {
    await expect(
      extractEvidence(Buffer.from("{bad"), ".ipynb"),
    ).rejects.toMatchObject({ code: "INVALID_NOTEBOOK" });
    await expect(
      extractEvidence(Buffer.from("a\x00b"), ".txt"),
    ).rejects.toMatchObject({ code: "BINARY_TEXT" });
    await expect(
      extractEvidence(Buffer.from([0xff]), ".txt"),
    ).rejects.toMatchObject({ code: "INVALID_ENCODING" });
    await expect(
      extractEvidence(Buffer.from("abc"), ".exe"),
    ).rejects.toMatchObject({ code: "UNSUPPORTED_TYPE" });
  });
  it("rejects overlarge files, expanded ZIP bombs and excessive ZIP entry counts", async () => {
    await expect(
      extractEvidence(Buffer.alloc(EVIDENCE_LIMITS.maxFileBytes + 1), ".txt"),
    ).rejects.toMatchObject({ code: "FILE_TOO_LARGE" });
    await expect(
      extractEvidence(
        zipFixture({
          "ppt/slides/slide1.xml": "x".repeat(8 * 1024 * 1024 + 1),
        }),
        ".pptx",
      ),
    ).rejects.toMatchObject({ code: "ARCHIVE_LIMIT" });
    await expect(
      extractEvidence(
        zipFixture(
          Object.fromEntries(
            Array.from({ length: 513 }, (_, i) => [`entry${i}`, "x"]),
          ),
        ),
        ".pptx",
      ),
    ).rejects.toMatchObject({ code: "ARCHIVE_LIMIT" });
  });
  it("rejects a ZIP disguised as PPTX, external entities and malformed ZIP data", async () => {
    await expect(
      extractEvidence(
        zipFixture({ "[Content_Types].xml": "<Types/>" }),
        ".pptx",
      ),
    ).rejects.toMatchObject({ code: "INVALID_PPTX" });
    await expect(
      extractEvidence(
        zipFixture({
          "[Content_Types].xml":
            '<!DOCTYPE Types [<!ENTITY x SYSTEM "file:///secret">]><Types/>',
        }),
        ".pptx",
      ),
    ).rejects.toMatchObject({ code: "UNSAFE_XML" });
    await expect(
      extractEvidence(Buffer.from("PK broken"), ".pptx"),
    ).rejects.toMatchObject({ code: "INVALID_PPTX" });
  });
});
