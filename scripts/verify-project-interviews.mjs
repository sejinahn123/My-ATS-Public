import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { randomBytes, randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadLocalEnv } from "./load-local-env.mjs";
import { pdfFixture, pptxFixture } from "./evidence-fixtures.mjs";
loadLocalEnv();
const root = fileURLToPath(new URL("..", import.meta.url));
const storage = path.resolve(
  process.env.EVIDENCE_STORAGE_DIR ||
    path.join(root, ".local/project-evidence"),
);
const base =
  process.env.LOCAL_TEST_BASE_URL ||
  `http://localhost:${process.env.WEB_PORT || 5173}`;
const require = createRequire(
  new URL("../lib/db/package.json", import.meta.url),
);
const { Client } = require("pg");
const db = new Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
const accounts = [];
function client() {
  let cookie = "";
  return async (
    route,
    { method = "GET", status = 200, body, raw = false } = {},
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
      `${method} ${route}: ${text.slice(0, 200)}`,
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
  const a = client(),
    b = client();
  await client()("/project-interviews", { status: 401 });
  for (const [api, suffix] of [
    [a, "a"],
    [b, "b"],
  ]) {
    const user = await api("/auth/register", {
      method: "POST",
      status: 201,
      body: {
        email: `interview-qa-${randomUUID()}-${suffix}@example.test`,
        name: "Interview local QA",
        password: randomBytes(20).toString("hex"),
      },
    });
    accounts.push({ ...user, api });
  }
  const config = await a("/project-interviews/config");
  assert.equal(typeof config.aiConfigured, "boolean");
  assert.equal("apiKey" in config, false);
  const project = await a("/projects", {
    method: "POST",
    status: 201,
    body: { name: "PaDiM Python evaluation" },
  });
  const foreign = await b("/projects", {
    method: "POST",
    status: 201,
    body: { name: "Other user evidence" },
  });
  const uploaded = [];
  for (const [name, bytes, mime] of [
    [
      "metrics.pdf",
      pdfFixture([
        "Python PaDiM AUROC 92 percent.",
        "Python inference latency 12 ms.",
      ]),
      "application/pdf",
    ],
    [
      "method.pptx",
      pptxFixture([
        "PaDiM Python evaluation experiment.",
        "Python model comparison protocol.",
      ]),
      "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    ],
    [
      "evaluation.py",
      Buffer.from(
        '# Python PaDiM evaluation\nmetric = "AUROC"\n# Never execute uploaded code\n',
      ),
      "text/plain",
    ],
  ]) {
    const form = new FormData();
    form.append("file", new Blob([bytes], { type: mime }), name);
    const file = await a(`/projects/${project.id}/files`, {
      method: "POST",
      status: 201,
      body: form,
    });
    assert.equal(file.status, "ready");
    uploaded.push(file);
  }
  // Direct SQL only for this temporary resume: the legacy resume-create route
  // starts automatic paid career analysis and must not be called by this test.
  const resumeId = (
    await db.query(
      "INSERT INTO resumes(user_id,title,content,cover_letter) VALUES($1,$2,$3,$4) RETURNING id",
      [
        accounts[0].id,
        "QA project interview resume",
        "<p>Python PaDiM 평가 실험을 담당했습니다.</p>",
        "<p>Python 모델의 평가 방법을 구현했습니다.</p>",
      ],
    )
  ).rows[0].id;
  const input = {
    resumeId,
    projectIds: [project.id],
    maxQuestions: 3,
    maxFollowUpDepth: 1,
  };
  let saved = await a("/project-interviews", {
    method: "POST",
    status: 201,
    body: input,
  });
  assert.equal(saved.companySnapshot, null);
  assert.match(saved.resumeSnapshot.text, /평가 실험/);
  assert.ok(!saved.resumeSnapshot.text.includes("<p>"));
  assert.equal(saved.turns.length, 0);
  assert.ok(
    saved.initialCandidates.length > 0 && saved.initialCandidates.length <= 16,
  );
  assert.ok(saved.initialRetrieval.contextChars <= 16000);
  const read = await a(`/project-interviews/${saved.id}`, { raw: true });
  assert.equal(read.headers.get("cache-control"), "private, no-store");
  assert.ok(
    (await a("/project-interviews")).sessions.some((s) => s.id === saved.id),
  );
  for (const file of uploaded) {
    const c = saved.initialCandidates.find((s) => s.fileId === file.id);
    assert.ok(c, `${file.originalName} was retrieved`);
    const source = await a(
      `/project-interviews/${saved.id}/sources/${c.segmentId}?purpose=prepared`,
    );
    assert.equal(source.verification, "available");
    assert.equal(source.sha256, file.sha256);
    if (file.originalName.endsWith(".pdf")) assert.ok(source.location.page > 0);
    if (file.originalName.endsWith(".pptx"))
      assert.ok(source.location.slide > 0);
    assert.ok(
      source.location.lineStart > 0 &&
        source.location.lineEnd >= source.location.lineStart,
    );
  }
  console.log(
    "PASS: saved resume, optional company, projects, bounded PDF/PPTX/code evidence retrieval, source positions, private prepare/list/get; no fake questions",
  );
  const c = saved.initialCandidates[0];
  for (const [route, method, body] of [
    [`/${saved.id}`, "GET"],
    [`/${saved.id}`, "DELETE", { expectedRevision: saved.revision }],
    [`/${saved.id}/end`, "POST", { expectedRevision: saved.revision }],
    [
      `/${saved.id}/advance`,
      "POST",
      { expectedRevision: saved.revision, confirmExternalProcessing: true },
    ],
    [
      `/${saved.id}/turns/${randomUUID()}/answer`,
      "PUT",
      { text: "Answer", expectedRevision: saved.revision },
    ],
    [`/${saved.id}/sources/${c.segmentId}?purpose=prepared`, "GET"],
  ])
    await b(`/project-interviews${route}`, { method, body, status: 404 });
  assert.equal((await b("/project-interviews")).sessions.length, 0);
  await b("/project-interviews", {
    method: "POST",
    body: { ...input, projectIds: [foreign.id] },
    status: 404,
  });
  await a("/project-interviews", {
    method: "POST",
    body: { ...input, projectIds: [foreign.id] },
    status: 409,
  });
  await a("/project-interviews", {
    method: "POST",
    body: { ...input, projectIds: [] },
    status: 400,
  });
  await a("/project-interviews", {
    method: "POST",
    body: { ...input, maxQuestions: 11 },
    status: 400,
  });
  await a("/project-interviews", {
    method: "POST",
    body: { ...input, maxFollowUpDepth: 4 },
    status: 400,
  });
  await a(`/project-interviews/${saved.id}/sources/${randomUUID()}`, {
    status: 404,
  });
  await a(`/project-interviews/${saved.id}/advance`, {
    method: "POST",
    status: 400,
    body: {
      expectedRevision: saved.revision,
      confirmExternalProcessing: false,
    },
  });
  if (!config.aiConfigured || !config.generationEnabled) {
    await a(`/project-interviews/${saved.id}/advance`, {
      method: "POST",
      status: 503,
      body: {
        expectedRevision: saved.revision,
        confirmExternalProcessing: true,
      },
    });
    saved = await a(`/project-interviews/${saved.id}`);
    assert.equal(saved.turns.length, 0);
    assert.equal(saved.status, "blocked");
    console.log(
      "PASS: keyless/disabled first question is blocked; no paid call or fabricated AI result",
    );
  } else
    console.log(
      "SKIP: real AI generation; this script never uses configured provider keys",
    );
  console.log(
    "PASS: foreign resume/project/session/source/answer/generation/end/delete access blocked; bounds, consent and fabricated source rejected",
  );
  await a(`/projects/${project.id}/files/${c.fileId}`, {
    method: "DELETE",
    status: 204,
  });
  await a(`/project-interviews/${saved.id}/sources/${c.segmentId}`, {
    status: 410,
  });
  await a(`/project-interviews/${saved.id}/end`, {
    method: "POST",
    status: 409,
    body: { expectedRevision: saved.revision + 10 },
  });
  const ended = await a(`/project-interviews/${saved.id}/end`, {
    method: "POST",
    body: { expectedRevision: saved.revision },
  });
  assert.equal(ended.status, "ended");
  await a(`/project-interviews/${saved.id}/advance`, {
    method: "POST",
    status: 409,
    body: { expectedRevision: ended.revision, confirmExternalProcessing: true },
  });
  await a(`/project-interviews/${saved.id}`, {
    method: "DELETE",
    status: 204,
    body: { expectedRevision: ended.revision },
  });
  await a(`/project-interviews/${saved.id}`, { status: 404 });
  console.log(
    "PASS: removed source rejected, stale revision blocked, manual end/history/deletion",
  );
  console.log(
    "NOT RUN: live AI question/feedback quality. Adaptive answer branches are covered separately by explicitly mocked-provider DB integration tests.",
  );
} finally {
  for (const account of accounts) {
    try {
      for (const p of (await account.api("/projects")).projects)
        await account.api(`/projects/${p.id}`, {
          method: "DELETE",
          status: 204,
        });
    } catch {
      /* SQL cleanup remains scoped to this run. */
    }
    await db.query("DELETE FROM project_interview_sessions WHERE user_id=$1", [
      account.id,
    ]);
    await db.query("DELETE FROM resumes WHERE user_id=$1", [account.id]);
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
