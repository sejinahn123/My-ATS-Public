import {
  beforeAll,
  beforeEach,
  afterAll,
  afterEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import express from "express";
import request from "supertest";
import { randomUUID, createHash } from "node:crypto";
import { pool } from "@workspace/db";
import router from "./evidence-feedback";

const mocks = vi.hoisted(() => ({ configured: true, complete: vi.fn() }));
vi.mock("../lib/openai", () => ({
  getAIConfig: async () => ({
    apiKey: mocks.configured ? "test-only-not-a-real-key" : "",
    model: "mock-model",
  }),
  getAI: async () => ({
    model: "mock-model",
    openai: { chat: { completions: { create: mocks.complete } } },
  }),
}));
const app = express();
app.use(express.json());
// This test-only session adapter is never mounted in the production app.
app.use((req, _res, next) => {
  req.session = {
    userId: Number(req.headers["x-test-user"]) || undefined,
  } as typeof req.session;
  next();
});
app.use("/api", router);
let owner: number,
  other: number,
  projectId: number,
  foreignProject: number,
  resumeId: number,
  segmentId: string;
const qaIds: number[] = [];
const a = () => request(app);
const body = () => ({
  source: "manual",
  documentText: "Python 모델을 개발했습니다. 성능을 개선했습니다.",
  projectIds: [projectId],
});
async function prepare(data: object = body()) {
  return a()
    .post("/api/evidence-feedback")
    .set("x-test-user", String(owner))
    .send(data)
    .expect(201);
}
async function get(id: string, userId = owner) {
  return a()
    .get(`/api/evidence-feedback/${id}`)
    .set("x-test-user", String(userId));
}
async function generate(id: string) {
  return a()
    .post(`/api/evidence-feedback/${id}/generate`)
    .set("x-test-user", String(owner))
    .send({ confirmExternalProcessing: true });
}
function modelResponse(payload: unknown) {
  return {
    choices: [
      { finish_reason: "stop", message: { content: JSON.stringify(payload) } },
    ],
  };
}
function validResponse(saved: {
  units: { id: string; kind: string; text: string }[];
  candidates: { segmentId: string; text: string }[];
}) {
  const unit = saved.units.find(
    (u) => u.kind === "sentence" && u.text.includes("성능"),
  )!;
  return modelResponse({
    items: [
      {
        unitId: unit.id,
        category: "missing_detail",
        assessment: "needs_confirmation",
        originalQuote: unit.text,
        explanation:
          "자료의 정확도 92%와 평가 방법을 확인하고 본인의 역할을 보완해주세요.",
        questions: ["어떤 평가 작업을 직접 수행했나요?"],
        actions: ["직접 수행한 평가 방법을 확인한 뒤 원문에 추가해주세요."],
        citations: [
          {
            segmentId: saved.candidates[0].segmentId,
            quote: "정확도는 92%입니다.",
          },
        ],
      },
    ],
  });
}
beforeAll(async () => {
  for (const name of ["owner", "other"]) {
    const row = await pool.query(
      "INSERT INTO users(email,password_hash,name) VALUES($1,$2,$3) RETURNING id",
      [`feedback-unit-${randomUUID()}@example.test`, "not-a-login-hash", name],
    );
    qaIds.push(row.rows[0].id);
  }
  [owner, other] = qaIds;
  projectId = (
    await pool.query(
      "INSERT INTO projects(user_id,name) VALUES($1,$2) RETURNING id",
      [owner, "Test evidence"],
    )
  ).rows[0].id;
  foreignProject = (
    await pool.query(
      "INSERT INTO projects(user_id,name) VALUES($1,$2) RETURNING id",
      [other, "Other user evidence"],
    )
  ).rows[0].id;
  resumeId = (
    await pool.query(
      "INSERT INTO resumes(user_id,title,content,cover_letter) VALUES($1,$2,$3,$4) RETURNING id",
      [
        owner,
        "Saved resume",
        "<p>Python 모델을 개발했습니다. 성능을 개선했습니다.</p>",
        "<p>Python 평가 실험에 참여했습니다.</p>",
      ],
    )
  ).rows[0].id;
  const fileId = randomUUID(),
    text = "Python 모델의 정확도는 92%입니다. 교차 검증을 수행했습니다.";
  await pool.query(
    "INSERT INTO project_evidence_files(id,project_id,original_name,extension,mime_type,byte_size,sha256,status,segment_count,extracted_chars) VALUES($1,$2,'results.pdf','.pdf','application/pdf',100,$3,'ready',1,$4)",
    [
      fileId,
      projectId,
      createHash("sha256").update(text).digest("hex"),
      text.length,
    ],
  );
  segmentId = randomUUID();
  await pool.query(
    "INSERT INTO project_evidence_segments(id,file_id,ordinal,text,location) VALUES($1,$2,1,$3,$4)",
    [
      segmentId,
      fileId,
      text,
      JSON.stringify({ kind: "pdf", page: 2, lineStart: 1, lineEnd: 2 }),
    ],
  );
});
beforeEach(() => {
  mocks.configured = true;
  mocks.complete.mockReset();
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await pool.query(
    "DELETE FROM evidence_feedback_analyses WHERE user_id=ANY($1::int[])",
    [qaIds],
  );
});
afterAll(async () => {
  await pool.query("DELETE FROM resumes WHERE user_id=ANY($1::int[])", [qaIds]);
  await pool.query("DELETE FROM users WHERE id=ANY($1::int[])", [qaIds]);
});

describe("evidence feedback API with real DB and mocked AI (no paid calls)", () => {
  it("requires authentication and explicit external-processing confirmation", async () => {
    await a().get("/api/evidence-feedback").expect(401);
    const saved = await prepare();
    await a()
      .post(`/api/evidence-feedback/${saved.body.id}/generate`)
      .set("x-test-user", String(owner))
      .send({})
      .expect(400);
    expect(mocks.complete).not.toHaveBeenCalled();
  });
  it("stores manual originals, units and limited search results without calling AI", async () => {
    const saved = await prepare();
    expect(saved.body.status).toBe("prepared");
    expect(saved.body.feedback).toBeNull();
    expect(saved.body.candidates[0].segmentId).toBe(segmentId);
    const read = await get(saved.body.id);
    expect(read.body.documentText).toBe(body().documentText);
    const list = await a()
      .get("/api/evidence-feedback")
      .set("x-test-user", String(owner))
      .expect(200);
    expect(list.body.analyses[0].id).toBe(saved.body.id);
    expect(read.headers["cache-control"]).toBe("private, no-store");
    expect(mocks.complete).not.toHaveBeenCalled();
  });
  it.each(["resume", "cover_letter", "combined"])(
    "loads and snapshots saved %s text",
    async (source) => {
      const saved = await prepare({
        source,
        resumeId,
        projectIds: [projectId],
      });
      expect(saved.body.documentText).not.toContain("<p>");
      expect(saved.body.resumeId).toBe(resumeId);
      expect(saved.body.units.length).toBeGreaterThan(0);
      if (source === "cover_letter")
        expect(saved.body.documentText).toContain("평가 실험");
    },
  );
  it("blocks foreign projects/resumes and all cross-user analysis/source access", async () => {
    await a()
      .post("/api/evidence-feedback")
      .set("x-test-user", String(owner))
      .send({ ...body(), projectIds: [foreignProject] })
      .expect(404);
    await a()
      .post("/api/evidence-feedback")
      .set("x-test-user", String(other))
      .send({ source: "resume", resumeId, projectIds: [foreignProject] })
      .expect(404);
    const saved = await prepare();
    await get(saved.body.id, other).then((r) => expect(r.status).toBe(404));
    await a()
      .post(`/api/evidence-feedback/${saved.body.id}/generate`)
      .set("x-test-user", String(other))
      .send({ confirmExternalProcessing: true })
      .expect(404);
    await a()
      .get(`/api/evidence-feedback/${saved.body.id}/sources/${segmentId}`)
      .set("x-test-user", String(other))
      .expect(404);
    await a()
      .delete(`/api/evidence-feedback/${saved.body.id}`)
      .set("x-test-user", String(other))
      .expect(404);
    expect(mocks.complete).not.toHaveBeenCalled();
  });
  it("keeps a truthful blocked record when the key is missing or generation disabled", async () => {
    mocks.configured = false;
    const saved = await prepare();
    expect(saved.body.status).toBe("blocked");
    expect(saved.body.errorCode).toBe("AI_NOT_CONFIGURED");
    await generate(saved.body.id).then((r) => expect(r.status).toBe(503));
    expect((await get(saved.body.id)).body.feedback).toBeNull();
    mocks.configured = true;
    vi.stubEnv("EVIDENCE_FEEDBACK_AI_DISABLED", "1");
    expect((await prepare()).body.errorCode).toBe("AI_DISABLED");
    expect(mocks.complete).not.toHaveBeenCalled();
  });
  it("handles no readable evidence and rejects overly long input without truncation", async () => {
    const empty = (
      await pool.query(
        "INSERT INTO projects(user_id,name) VALUES($1,$2) RETURNING id",
        [owner, "Empty"],
      )
    ).rows[0].id;
    const saved = await prepare({ ...body(), projectIds: [empty] });
    expect(saved.body.errorCode).toBe("NO_READABLE_EVIDENCE");
    await generate(saved.body.id).then((r) => expect(r.status).toBe(503));
    await a()
      .post("/api/evidence-feedback")
      .set("x-test-user", String(owner))
      .send({ ...body(), documentText: "a".repeat(20001) })
      .expect(400);
    expect(mocks.complete).not.toHaveBeenCalled();
  });
  it("validates a mock response, stores feedback and serves only a DB-verified source", async () => {
    const saved = await prepare();
    mocks.complete.mockResolvedValue(validResponse(saved.body));
    const result = await generate(saved.body.id);
    expect(result.status).toBe(200);
    expect(result.body.status).toBe("completed");
    expect(result.body.feedback[0].citations[0].location.page).toBe(2);
    expect((await get(saved.body.id)).body.feedback[0].originalQuote).toContain(
      "성능",
    );
    await a()
      .get(`/api/evidence-feedback/${saved.body.id}/sources/${segmentId}`)
      .set("x-test-user", String(owner))
      .expect(200);
    await a()
      .get(`/api/evidence-feedback/${saved.body.id}/sources/${randomUUID()}`)
      .set("x-test-user", String(owner))
      .expect(404);
    const [payload, options] = mocks.complete.mock.calls[0];
    expect(payload.store).toBe(false);
    expect(payload.messages[1].content).toContain('성능을 개선했습니다.');
    expect(payload).not.toHaveProperty("tools");
    expect(options.maxRetries).toBe(0);
    expect(result.body.feedback[0]).not.toHaveProperty("score");
  });
  it("rejects fabricated IDs and keeps failed output out of the saved feedback", async () => {
    const saved = await prepare();
    const payload = validResponse(saved.body);
    const data = JSON.parse(payload.choices[0].message.content);
    data.items[0].citations[0].segmentId = randomUUID();
    mocks.complete.mockResolvedValue(modelResponse(data));
    const result = await generate(saved.body.id);
    expect(result.status).toBe(502);
    const stored = await get(saved.body.id);
    expect(stored.body.status).toBe("failed");
    expect(stored.body.feedback).toBeNull();
    expect(stored.body.errorCode).toBe("INVALID_AI_RESPONSE");
  });
  it("rechecks source ownership after the model response and refuses changed evidence", async () => {
    const saved = await prepare();
    mocks.complete.mockImplementation(async () => {
      await pool.query("UPDATE projects SET user_id=$1 WHERE id=$2", [
        other,
        projectId,
      ]);
      return validResponse(saved.body);
    });
    try {
      expect((await generate(saved.body.id)).status).toBe(409);
      expect((await get(saved.body.id)).body.feedback).toBeNull();
    } finally {
      await pool.query("UPDATE projects SET user_id=$1 WHERE id=$2", [
        owner,
        projectId,
      ]);
    }
  });
  it("blocks duplicate concurrent generation and completed-record recharging", async () => {
    const saved = await prepare();
    let finish!: (value: unknown) => void;
    mocks.complete.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const pending = generate(saved.body.id);
    await vi.waitFor(() => expect(mocks.complete).toHaveBeenCalledOnce());
    expect((await generate(saved.body.id)).status).toBe(409);
    finish(validResponse(saved.body));
    expect((await pending).status).toBe(200);
    expect((await generate(saved.body.id)).status).toBe(409);
    expect(mocks.complete).toHaveBeenCalledOnce();
  });
  it("records provider errors without exposing raw secrets or successful fake results", async () => {
    const saved = await prepare();
    mocks.complete.mockRejectedValue({
      status: 401,
      message: "private-provider-payload",
    });
    const result = await generate(saved.body.id);
    expect(result.status).toBe(502);
    expect(JSON.stringify(result.body)).not.toContain(
      "private-provider-payload",
    );
    const stored = await get(saved.body.id);
    expect(stored.body.errorCode).toBe("AI_AUTH_ERROR");
    expect(stored.body.feedback).toBeNull();
  });
  it("marks a changed source as unavailable after completion and supports record deletion", async () => {
    const saved = await prepare();
    mocks.complete.mockResolvedValue(validResponse(saved.body));
    await generate(saved.body.id);
    await pool.query(
      "UPDATE project_evidence_segments SET text=text || ' changed' WHERE id=$1",
      [segmentId],
    );
    try {
      // An appended suffix outside the saved excerpt does not invalidate the
      // quote itself; an actual in-excerpt change must invalidate it.
      await pool.query(
        "UPDATE project_evidence_segments SET text=replace(text,'92','93') WHERE id=$1",
        [segmentId],
      );
      const read = await get(saved.body.id);
      expect(read.body.feedback[0].citations[0].availability).toBe("changed");
      await a()
        .get(`/api/evidence-feedback/${saved.body.id}/sources/${segmentId}`)
        .set("x-test-user", String(owner))
        .expect(410);
    } finally {
      await pool.query(
        "UPDATE project_evidence_segments SET text=$1 WHERE id=$2",
        [
          "Python 모델의 정확도는 92%입니다. 교차 검증을 수행했습니다.",
          segmentId,
        ],
      );
    }
    await a()
      .delete(`/api/evidence-feedback/${saved.body.id}`)
      .set("x-test-user", String(owner))
      .expect(204);
    expect((await get(saved.body.id)).status).toBe(404);
  });
});
