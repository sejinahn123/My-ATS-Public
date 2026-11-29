import assert from "node:assert/strict";
import { randomBytes, createHash } from "node:crypto";
import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadLocalEnv } from "./load-local-env.mjs";
import { pdfFixture, pptxFixture, zipFixture } from "./evidence-fixtures.mjs";

loadLocalEnv();
const base =
  process.env.LOCAL_TEST_BASE_URL ||
  `http://localhost:${process.env.WEB_PORT || 5173}`;
const root = fileURLToPath(new URL("..", import.meta.url));
const storage = path.resolve(
  process.env.EVIDENCE_STORAGE_DIR ||
    path.join(root, ".local/project-evidence"),
);
const require = createRequire(
  new URL("../lib/db/package.json", import.meta.url),
);
const { Client } = require("pg");
const db = new Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
const accounts = [];
const stamp = Date.now();
function session() {
  let cookie = "";
  async function request(
    route,
    { method = "GET", body, status = 200, raw = false } = {},
  ) {
    const headers = new Headers();
    if (cookie) headers.set("cookie", cookie);
    if (body && !(body instanceof FormData))
      headers.set("content-type", "application/json");
    const response = await fetch(`${base}/api${route}`, {
      method,
      headers,
      body:
        body instanceof FormData
          ? body
          : body
            ? JSON.stringify(body)
            : undefined,
      signal: AbortSignal.timeout(35_000),
    });
    const nextCookie = response.headers.getSetCookie()[0];
    if (nextCookie) cookie = nextCookie.split(";")[0];
    assert.equal(
      response.status,
      status,
      `${method} ${route}: ${response.status === status ? "" : (await response.text()).slice(0, 400)}`,
    );
    if (raw) return response;
    if (status === 204) return null;
    assert.match(
      response.headers.get("content-type") || "",
      /application\/json/,
    );
    return response.json();
  }
  return request;
}
function multipart(name, bytes, type = "application/octet-stream") {
  const form = new FormData();
  form.append("file", new Blob([bytes], { type }), name);
  return form;
}

try {
  const anonymous = session(),
    a = session(),
    b = session();
  await anonymous("/projects", { status: 401 });
  for (const [api, suffix] of [
    [a, "a"],
    [b, "b"],
  ]) {
    const email = `evidence-qa-${stamp}-${suffix}@example.test`;
    const user = await api("/auth/register", {
      method: "POST",
      status: 201,
      body: {
        email,
        password: randomBytes(20).toString("hex"),
        name: "Evidence QA",
      },
    });
    accounts.push({ id: user.id, email, api });
    assert.equal((await api("/auth/me")).id, user.id);
    assert.equal((await api("/dashboard")).totalResumes, 0);
    for (const route of ["/resumes", "/companies", "/analyses", "/interviews"])
      assert.deepEqual(await api(route), []);
  }
  await a("/projects", {
    method: "POST",
    status: 400,
    body: { name: " ", description: "" },
  });
  const p = await a("/projects", {
    method: "POST",
    status: 201,
    body: { name: "Evidence project", description: "Original description" },
  });
  const p2 = await b("/projects", {
    method: "POST",
    status: 201,
    body: { name: "Other project", description: "" },
  });
  await a(`/projects/${p.id}`, {
    method: "PATCH",
    body: {
      name: "Updated project",
      description: "Updated evidence description",
    },
  });
  assert.equal((await a(`/projects/${p.id}`)).project.name, "Updated project");
  assert.deepEqual(
    (await b("/projects")).projects.map((row) => row.id),
    [p2.id],
  );
  console.log(
    "PASS: authentication, existing read-only API regression, project create/list/update",
  );

  const upload = (name, bytes, type, status = 201) =>
    a(`/projects/${p.id}/files`, {
      method: "POST",
      body: multipart(name, bytes, type),
      status,
    });
  const getFile = (file) => a(`/projects/${p.id}/files/${file.id}`);
  const pdfBytes = pdfFixture(),
    pdf = await upload("pages.pdf", pdfBytes, "application/pdf");
  assert.equal(pdf.status, "ready");
  assert.deepEqual(
    (await getFile(pdf)).segments.map((s) => [s.location.page, s.text]),
    [
      [1, "Evidence page one"],
      [2, "Evidence page two"],
    ],
  );
  const slide = await upload(
    "slides.pptx",
    pptxFixture(["Alpha evidence", "Beta evidence"], [2, 1]),
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  );
  assert.deepEqual(
    (await getFile(slide)).segments.map((s) => [s.location.slide, s.text]),
    [
      [1, "Beta evidence"],
      [2, "Alpha evidence"],
    ],
  );
  const marker = path.join(root, "tmp", `evidence-must-not-execute-${stamp}`);
  const source = [
    `open(${JSON.stringify(marker)}, 'w').write('executed')`,
    ...Array.from({ length: 124 }, (_, i) => `# source line ${i + 2}`),
  ].join("\r\n");
  const code = await upload("source.py", Buffer.from(source), "text/x-python");
  const codeResult = await getFile(code);
  assert.deepEqual(
    codeResult.segments.map((s) => [s.location.lineStart, s.location.lineEnd]),
    [
      [1, 60],
      [61, 120],
      [121, 125],
    ],
  );
  const notebook = await upload(
    "analysis.ipynb",
    Buffer.from(
      JSON.stringify({
        nbformat: 4,
        cells: [
          {
            cell_type: "markdown",
            source: ["# Notebook evidence\n", "Actual source"],
          },
          {
            cell_type: "code",
            source,
            outputs: [{ text: "OUTPUT_MUST_NOT_BE_EXTRACTED" }],
          },
        ],
      }),
    ),
    "application/json",
  );
  const notebookText = await getFile(notebook);
  assert.equal(notebookText.segments[0].location.cell, 1);
  assert.equal(notebookText.segments[1].location.cell, 2);
  assert.ok(
    !JSON.stringify(notebookText).includes("OUTPUT_MUST_NOT_BE_EXTRACTED"),
  );
  assert.ok(!existsSync(marker), "Uploaded code was executed");
  const markdown = await upload(
    "자료.md",
    Buffer.from("# 프로젝트\n<script>window.evidenceExecuted=true</script>"),
    "text/markdown",
  );
  assert.match((await getFile(markdown)).segments[0].text, /프로젝트/);
  const plain = await upload(
    "notes.txt",
    Buffer.from("first line\n\nthird line"),
    "text/plain",
  );
  assert.deepEqual((await getFile(plain)).segments[0].location, {
    kind: "text",
    lineStart: 1,
    lineEnd: 3,
  });
  console.log(
    "PASS: PDF/PPTX/Python/Notebook/Markdown/text extraction, page/slide/cell/line references, no code execution",
  );

  const raw = await a(`/projects/${p.id}/files/${pdf.id}/download`, {
    raw: true,
  });
  assert.match(raw.headers.get("content-disposition"), /^attachment;/);
  assert.equal(raw.headers.get("x-content-type-options"), "nosniff");
  assert.equal(
    createHash("sha256")
      .update(Buffer.from(await raw.arrayBuffer()))
      .digest("hex"),
    pdf.sha256,
  );
  assert.ok(
    existsSync(
      path.join(storage, String(accounts[0].id), String(p.id), pdf.id),
    ),
  );
  const page = await a(`/projects/${p.id}/files/${code.id}?limit=2&offset=2`);
  assert.equal(page.total, 3);
  assert.equal(page.segments[0].location.lineStart, 121);
  assert.equal(
    (await a(`/projects/${p.id}/segments?q=Beta`)).segments[0].originalName,
    "slides.pptx",
  );
  assert.equal(
    (await a(`/projects/${p.id}/segments?q=${encodeURIComponent("%")}`)).total,
    0,
  );
  console.log(
    "PASS: authenticated raw download, exact file hash, persistent local storage, segment search and pagination",
  );

  for (const route of [
    `/projects/${p.id}`,
    `/projects/${p.id}/files/${pdf.id}`,
    `/projects/${p.id}/files/${pdf.id}/download`,
    `/projects/${p.id}/segments`,
  ])
    await b(route, { status: 404 });
  for (const method of ["PATCH", "DELETE"])
    await b(`/projects/${p.id}`, {
      method,
      body: method === "PATCH" ? { name: "unauthorized" } : undefined,
      status: 404,
    });
  await b(`/projects/${p.id}/files`, {
    method: "POST",
    body: multipart("blocked.txt", Buffer.from("blocked")),
    status: 404,
  });
  await b(`/projects/${p.id}/files/${pdf.id}`, {
    method: "DELETE",
    status: 404,
  });
  await b(`/projects/${p2.id}/files/${pdf.id}/download`, { status: 404 });
  assert.equal(
    (await b(`/projects/${p2.id}/segments?fileId=${pdf.id}`)).total,
    0,
  );
  console.log(
    "PASS: cross-user project/file/content/download/update/delete/upload access blocked",
  );

  await upload(
    "bad.exe",
    Buffer.from("hello"),
    "application/octet-stream",
    415,
  );
  await upload(
    "fake.pdf",
    Buffer.from("this is not a PDF"),
    "application/pdf",
    415,
  );
  await upload("wrong.pdf", pdfBytes, "text/plain", 415);
  await upload("empty.txt", Buffer.alloc(0), "text/plain", 400);
  await upload(
    "large.txt",
    Buffer.alloc(10 * 1024 * 1024 + 1, 97),
    "text/plain",
    413,
  );
  const multiple = multipart("one.txt", Buffer.from("one"));
  multiple.append("file", new Blob(["two"]), "two.txt");
  await a(`/projects/${p.id}/files`, {
    method: "POST",
    body: multiple,
    status: 400,
  });
  await a(`/projects/${p.id}/segments?limit=101`, { status: 400 });
  const broken = await upload(
    "broken.ipynb",
    Buffer.from("{broken"),
    "application/json",
  );
  assert.equal(broken.status, "failed");
  assert.equal(broken.errorCode, "INVALID_NOTEBOOK");
  const binary = await upload(
    "binary.txt",
    Buffer.from("abc\0def"),
    "text/plain",
  );
  assert.equal(binary.errorCode, "BINARY_TEXT");
  const bomb = await upload(
    "bomb.pptx",
    zipFixture({ "ppt/slides/slide1.xml": "x".repeat(8 * 1024 * 1024 + 1) }),
    "application/zip",
  );
  assert.equal(bomb.errorCode, "ARCHIVE_LIMIT");
  const blank = await upload(
    "image-only.pdf",
    pdfFixture([""]),
    "application/pdf",
  );
  assert.equal(blank.status, "needs_processing");
  assert.equal(blank.segmentCount, 0);
  console.log(
    "PASS: extension/MIME/signature/size/count validation, concrete failed statuses, ZIP bomb and image-only detection",
  );

  await a(`/projects/${p.id}/files/${broken.id}`, {
    method: "DELETE",
    status: 204,
  });
  const retry = await upload(
    "fixed.ipynb",
    Buffer.from(
      JSON.stringify({
        nbformat: 4,
        cells: [{ cell_type: "code", source: 'print("read only")' }],
      }),
    ),
    "application/json",
  );
  assert.equal(retry.status, "ready");
  await db.query(
    "UPDATE project_evidence_files SET status='processing', created_at=now()-interval '3 minutes' WHERE id=$1",
    [retry.id],
  );
  assert.equal(
    (await a(`/projects/${p.id}`)).files.find((f) => f.id === retry.id)
      .errorCode,
    "EXTRACTION_INTERRUPTED",
  );
  let fileCount = (await a(`/projects/${p.id}`)).files.length;
  while (fileCount < 19) {
    await upload(
      `limit-${fileCount}.txt`,
      Buffer.from(`evidence ${fileCount}`),
      "text/plain",
    );
    fileCount++;
  }
  const simultaneous = await Promise.allSettled([
    upload("final-a.txt", Buffer.from("a"), "text/plain"),
    upload("final-b.txt", Buffer.from("b"), "text/plain"),
  ]);
  assert.equal(simultaneous.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(
    simultaneous.find((r) => r.status === "rejected").reason.actual,
    409,
  );
  assert.equal((await a(`/projects/${p.id}`)).files.length, 20);
  await upload("limit-exceeded.txt", Buffer.from("no"), "text/plain", 409);
  console.log(
    "PASS: re-registration, interrupted extraction recovery and concurrent file count limit",
  );

  await a(`/projects/${p.id}/files/${pdf.id}`, {
    method: "DELETE",
    status: 204,
  });
  await a(`/projects/${p.id}/files/${pdf.id}`, { status: 404 });
  assert.equal(
    (
      await db.query(
        "SELECT count(*)::int AS count FROM project_evidence_segments WHERE file_id=$1",
        [pdf.id],
      )
    ).rows[0].count,
    0,
  );
  assert.ok(
    !existsSync(
      path.join(storage, String(accounts[0].id), String(p.id), pdf.id),
    ),
  );
  await a(`/projects/${p.id}`, { method: "DELETE", status: 204 });
  assert.ok(
    !existsSync(path.join(storage, String(accounts[0].id), String(p.id))),
  );
  assert.deepEqual((await a("/projects")).projects, []);
  assert.equal(
    (
      await db.query(
        "SELECT count(*)::int AS count FROM project_evidence_files WHERE project_id=$1",
        [p.id],
      )
    ).rows[0].count,
    0,
  );
  console.log(
    "PASS: file/project deletion removes raw files and cascades extracted segments",
  );
} finally {
  for (const account of accounts) {
    try {
      for (const project of (await account.api("/projects")).projects)
        await account.api(`/projects/${project.id}`, {
          method: "DELETE",
          status: 204,
        });
    } catch {
      /* DB and scoped filesystem cleanup below also handle interrupted runs. */
    }
    await db.query("DELETE FROM user_sessions WHERE sess->>'userId'=$1", [
      String(account.id),
    ]);
    await db.query("DELETE FROM users WHERE id=$1 AND email=$2", [
      account.id,
      account.email,
    ]);
    const folder = path.resolve(storage, String(account.id));
    assert.ok(
      folder.startsWith(storage + path.sep) &&
        path.basename(folder) === String(account.id),
    );
    await rm(folder, { recursive: true, force: true });
  }
  await db.end();
}
