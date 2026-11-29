import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { randomBytes } from "node:crypto";
import path from "node:path";
import { rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { loadLocalEnv } from "./load-local-env.mjs";
import { pdfFixture } from "./evidence-fixtures.mjs";
loadLocalEnv();
const workspace = fileURLToPath(new URL("..", import.meta.url));
const storage = path.resolve(
  process.env.EVIDENCE_STORAGE_DIR ||
    path.join(workspace, ".local/project-evidence"),
);
const base =
  process.env.LOCAL_TEST_BASE_URL ||
  `http://localhost:${process.env.WEB_PORT || 5173}`;
const require = createRequire(
  new URL("../lib/db/package.json", import.meta.url),
);
const { Client } = require("pg"),
  db = new Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
const accounts = [],
  createdResumes = [];
function session() {
  let cookie = "";
  return async (
    route,
    { method = "GET", body, status = 200, raw = false } = {},
  ) => {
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
      signal: AbortSignal.timeout(30000),
    });
    if (response.headers.getSetCookie()[0])
      cookie = response.headers.getSetCookie()[0].split(";")[0];
    const text = await response.text();
    assert.equal(
      response.status,
      status,
      `${method} ${route}: ${text.slice(0, 300)}`,
    );
    if (status === 204) return null;
    assert.match(
      response.headers.get("content-type") || "",
      /application\/json/,
    );
    const data = JSON.parse(text);
    return raw ? { data, headers: response.headers } : data;
  };
}
try {
  const anonymous = session(),
    a = session(),
    b = session();
  await anonymous("/evidence-feedback", { status: 401 });
  for (const [api, suffix] of [
    [a, "a"],
    [b, "b"],
  ]) {
    const user = await api("/auth/register", {
      method: "POST",
      status: 201,
      body: {
        name: "Feedback local QA",
        email: `feedback-qa-${Date.now()}-${suffix}@example.test`,
        password: randomBytes(20).toString("hex"),
      },
    });
    accounts.push({ id: user.id, api, email: user.email });
    assert.equal((await api("/auth/me")).id, user.id);
    assert.equal((await api("/dashboard")).totalAnalyses, 0);
  }
  const config = await a("/evidence-feedback/config");
  assert.equal(typeof config.aiConfigured, "boolean");
  assert.equal("apiKey" in config, false);
  const project = await a("/projects", {
    method: "POST",
    status: 201,
    body: { name: "Python evidence", description: "Local source verification" },
  });
  const foreign = await b("/projects", {
    method: "POST",
    status: 201,
    body: { name: "Other user project" },
  });
  const form = new FormData();
  form.append(
    "file",
    new Blob(
      [
        pdfFixture([
          "Python accuracy 92 percent. Evaluation experiment.",
          "Python latency 12 ms.",
        ]),
      ],
      { type: "application/pdf" },
    ),
    "metrics.pdf",
  );
  const file = await a(`/projects/${project.id}/files`, {
    method: "POST",
    status: 201,
    body: form,
  });
  assert.equal(file.status, "ready");
  // Seed only this temporary user's resume through SQL. Calling the existing
  // resume-create endpoint could automatically trigger paid career analysis.
  const resumeId = (
    await db.query(
      "INSERT INTO resumes(user_id,title,content,cover_letter) VALUES($1,$2,$3,$4) RETURNING id",
      [
        accounts[0].id,
        "QA saved resume",
        "<p>Python 모델을 개발했습니다. 성능을 개선했습니다.</p>",
        "<p>Python 평가 실험을 담당했습니다.</p>",
      ],
    )
  ).rows[0].id;
  createdResumes.push(resumeId);
  const input = {
    source: "manual",
    documentText: "Python 모델을 개발했습니다. 성능을 크게 개선했습니다.",
    projectIds: [project.id],
  };
  const saved = await a("/evidence-feedback", {
    method: "POST",
    status: 201,
    body: input,
  });
  assert.ok(["prepared", "blocked"].includes(saved.status));
  assert.equal(saved.feedback, null);
  assert.equal(saved.documentText, input.documentText);
  assert.ok(saved.units.length > 0 && saved.candidates.length > 0);
  for (const unit of saved.units)
    assert.equal(saved.documentText.slice(unit.start, unit.end), unit.text);
  assert.ok(
    saved.candidates.length <= 16 && saved.retrieval.contextChars <= 16000,
  );
  const read = await a(`/evidence-feedback/${saved.id}`, { raw: true });
  assert.equal(read.headers.get("cache-control"), "private, no-store");
  assert.equal(read.data.feedback, null);
  assert.ok(
    (await a("/evidence-feedback")).analyses.some((row) => row.id === saved.id),
  );
  console.log(
    "PASS: manual document, exact units, limited retrieval, private prepare/save/list/get; no generated fake feedback",
  );

  for (const source of ["resume", "cover_letter", "combined"]) {
    const result = await a("/evidence-feedback", {
      method: "POST",
      status: 201,
      body: { source, resumeId, projectIds: [project.id] },
    });
    assert.equal(result.resumeId, resumeId);
    assert.ok(!result.documentText.includes("<p>"));
    assert.equal(result.feedback, null);
    if (source === "cover_letter")
      assert.match(result.documentText, /평가 실험/);
  }
  const candidate = saved.candidates.find((c) => c.fileId === file.id);
  assert.ok(candidate.location.page > 0);
  const source = await a(
    `/evidence-feedback/${saved.id}/sources/${candidate.segmentId}`,
  );
  assert.equal(source.verification, "available");
  assert.equal(source.sha256, file.sha256);
  assert.ok(source.text.includes(candidate.text));
  const stageOneSearch = await a(`/projects/${project.id}/segments?q=Python`);
  assert.ok(stageOneSearch.segments.some((s) => s.id === candidate.segmentId));
  console.log(
    "PASS: saved resume/cover letter/combined sources, reused stage-one search and live DB-verified PDF citation",
  );

  for (const method of ["GET", "DELETE"])
    await b(`/evidence-feedback/${saved.id}`, { method, status: 404 });
  await b(`/evidence-feedback/${saved.id}/sources/${candidate.segmentId}`, {
    status: 404,
  });
  await b(`/evidence-feedback/${saved.id}/generate`, {
    method: "POST",
    status: 404,
    body: { confirmExternalProcessing: true },
  });
  await a("/evidence-feedback", {
    method: "POST",
    status: 404,
    body: { ...input, projectIds: [foreign.id] },
  });
  await b("/evidence-feedback", {
    method: "POST",
    status: 404,
    body: { source: "resume", resumeId, projectIds: [foreign.id] },
  });
  await a(
    `/evidence-feedback/${saved.id}/sources/00000000-0000-4000-8000-000000000001`,
    { status: 404 },
  );
  console.log(
    "PASS: foreign project/resume/analysis/source/generation/deletion access denied",
  );

  await a("/evidence-feedback", {
    method: "POST",
    status: 400,
    body: { ...input, documentText: "x".repeat(20001) },
  });
  await a("/evidence-feedback", {
    method: "POST",
    status: 400,
    body: { ...input, projectIds: [] },
  });
  await a("/evidence-feedback", {
    method: "POST",
    status: 400,
    body: { ...input, documentText: "문장입니다.\n".repeat(100) },
  });
  const empty = await a("/projects", {
    method: "POST",
    status: 201,
    body: { name: "Empty project" },
  });
  const noEvidence = await a("/evidence-feedback", {
    method: "POST",
    status: 201,
    body: { ...input, projectIds: [empty.id] },
  });
  assert.equal(noEvidence.status, "blocked");
  assert.equal(noEvidence.errorCode, "NO_READABLE_EVIDENCE");
  await a(`/evidence-feedback/${noEvidence.id}/generate`, {
    method: "POST",
    status: 503,
    body: { confirmExternalProcessing: true },
  });
  await a(`/evidence-feedback/${saved.id}/generate`, {
    method: "POST",
    status: 400,
    body: { confirmExternalProcessing: false },
  });
  if (!config.aiConfigured || !config.generationEnabled) {
    await a(`/evidence-feedback/${saved.id}/generate`, {
      method: "POST",
      status: 503,
      body: { confirmExternalProcessing: true },
    });
    assert.equal((await a(`/evidence-feedback/${saved.id}`)).feedback, null);
    console.log(
      "PASS: missing-key/disabled generation is blocked with no paid call or fake result",
    );
  } else
    console.log(
      "SKIP: real provider generation; configured keys are never used by this test",
    );
  console.log(
    "PASS: long document, excessive units, missing project/evidence and explicit consent validation",
  );
  await a(`/projects/${project.id}/files/${file.id}`, {
    method: "DELETE",
    status: 204,
  });
  await a(`/evidence-feedback/${saved.id}/sources/${candidate.segmentId}`, {
    status: 410,
  });
  await a(`/evidence-feedback/${saved.id}`, { method: "DELETE", status: 204 });
  await a(`/evidence-feedback/${saved.id}`, { status: 404 });
  console.log(
    "PASS: deleted sources are not presented as valid current references; history deletion works",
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
      /* SQL cleanup remains scoped to this run. */
    }
    await db.query("DELETE FROM evidence_feedback_analyses WHERE user_id=$1", [
      account.id,
    ]);
    await db.query(
      "DELETE FROM resumes WHERE user_id=$1 AND id=ANY($2::int[])",
      [account.id, createdResumes],
    );
    await db.query("DELETE FROM user_sessions WHERE sess->>'userId'=$1", [
      String(account.id),
    ]);
    await db.query("DELETE FROM users WHERE id=$1 AND email=$2", [
      account.id,
      account.email,
    ]);
    const owned = path.resolve(storage, String(account.id));
    assert.ok(
      owned.startsWith(storage + path.sep) &&
        path.basename(owned) === String(account.id),
    );
    await rm(owned, { recursive: true, force: true });
  }
  await db.end();
}
