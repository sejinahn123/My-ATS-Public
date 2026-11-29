import {
  beforeAll,
  beforeEach,
  afterEach,
  afterAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import express from "express";
import request from "supertest";
import { randomUUID, createHash } from "node:crypto";
import { pool } from "@workspace/db";
import router from "./project-interviews";
const mocks = vi.hoisted(() => ({ configured: true, create: vi.fn() }));
vi.mock("../lib/openai", () => ({
  getAIConfig: async () => ({
    apiKey: mocks.configured ? "test-only-never-used-as-a-key" : "",
    model: "test-model",
  }),
}));
vi.mock("../lib/project-interview-ai", () => ({
  getProjectInterviewAI: async () => ({
    model: "test-model",
    origin: "test_mock",
    openai: { chat: { completions: { create: mocks.create } } },
  }),
}));
const app = express();
app.use(express.json());
app.use((req, _res, next) => {
  req.session = {
    userId: Number(req.headers["x-test-user"]) || undefined,
  } as typeof req.session;
  next();
});
app.use("/api", router);
let owner: number,
  other: number,
  resumeId: number,
  foreignResume: number,
  projectId: number,
  foreignProject: number,
  companyId: number,
  segmentId: string;
const qaIds: number[] = [];
const rawSource = "PaDiM 모델의 AUROC는 92%입니다. 교차 검증으로 평가했습니다.";
const req = () => request(app);
async function prepare(options: object = {}) {
  return req()
    .post("/api/project-interviews")
    .set("x-test-user", String(owner))
    .send({
      resumeId,
      projectIds: [projectId],
      maxQuestions: 3,
      maxFollowUpDepth: 1,
      ...options,
    });
}
async function get(id: string, user = owner) {
  return req()
    .get(`/api/project-interviews/${id}`)
    .set("x-test-user", String(user));
}
async function advance(s: { id: string; revision: number }) {
  return req()
    .post(`/api/project-interviews/${s.id}/advance`)
    .set("x-test-user", String(owner))
    .send({ expectedRevision: s.revision, confirmExternalProcessing: true });
}
async function answer(
  s: { id: string; revision: number; turns: { id: string }[] },
  text: string,
  turnId = s.turns.at(-1)!.id,
  discardFollowing = false,
) {
  return req()
    .put(`/api/project-interviews/${s.id}/turns/${turnId}/answer`)
    .set("x-test-user", String(owner))
    .send({
      text,
      expectedRevision: s.revision,
      discardFollowing,
      inputMode: "text",
    });
}
function provider(payload: { messages: { content: string }[] }) {
  const data = JSON.parse(payload.messages[1].content),
    latest = data.history.at(-1),
    quote = latest?.answer?.slice(0, 300) || null;
  const citations = [
    { segmentId: data.evidence[0].segmentId, quote: "AUROC는 92%입니다." },
  ];
  const feedback = latest
    ? {
        answerQuote: quote,
        addressed: quote.includes("교차") ? "addressed" : "partial",
        strengths: ["선택 이유를 자신의 말로 설명했습니다."],
        specificsToClarify: ["실제 비교 실험의 방법을 확인해주세요."],
        evidenceAssessment: "needs_confirmation",
        explanation:
          "자료의 AUROC 92%와 본인이 수행한 평가를 추가 확인해야 합니다.",
        suggestions: ["평가 지표와 직접 수행한 단계를 설명해주세요."],
        citations,
        inconsistencies: [],
      }
    : null;
  const decision = !latest
    ? "first"
    : data.allowedDecisions.includes("finish")
      ? "finish"
      : data.allowedDecisions.includes("follow_up") && !quote.includes("교차")
        ? "follow_up"
        : "new_topic";
  const topic =
    !latest || decision === "follow_up"
      ? "technology"
      : latest.topic === "technology"
        ? "implementation"
        : latest.topic === "implementation"
          ? "evaluation"
          : "technology";
  const text = !latest
    ? "PaDiM 모델을 선택한 이유는 무엇인가요?"
    : decision === "follow_up"
      ? "어떤 평가 지표와 비교 실험으로 성능을 판단했나요?"
      : `“${quote}”에서 본인이 직접 수행한 구현 방법을 더 설명해 주세요.`;
  return {
    choices: [
      {
        finish_reason: "stop",
        message: {
          content: JSON.stringify({
            decision,
            transitionReason: latest
              ? "답변 내용에 맞춰 구체적인 설명을 확인합니다."
              : "프로젝트의 기술 선택 기준을 확인합니다.",
            feedback,
            question:
              decision === "finish"
                ? null
                : {
                    text,
                    intent: "선택 기준과 본인의 작업을 확인합니다.",
                    topic,
                    basedOnAnswerQuote: quote,
                    citations,
                  },
          }),
        },
      },
    ],
  };
}
beforeAll(async () => {
  for (const name of ["owner", "other"])
    qaIds.push(
      (
        await pool.query(
          "INSERT INTO users(email,password_hash,name) VALUES($1,$2,$3) RETURNING id",
          [
            `interview-unit-${randomUUID()}@example.test`,
            "not-a-login-hash",
            name,
          ],
        )
      ).rows[0].id,
    );
  [owner, other] = qaIds;
  for (const [userId, target] of [
    [owner, "owner"],
    [other, "other"],
  ] as const) {
    const r = (
      await pool.query(
        "INSERT INTO resumes(user_id,title,content) VALUES($1,$2,$3) RETURNING id",
        [
          userId,
          target,
          "<p>PaDiM 모델을 개발했습니다. 평가 방법을 설명하겠습니다.</p>",
        ],
      )
    ).rows[0].id;
    const p = (
      await pool.query(
        "INSERT INTO projects(user_id,name) VALUES($1,$2) RETURNING id",
        [userId, `${target} project`],
      )
    ).rows[0].id;
    if (userId === owner) {
      resumeId = r;
      projectId = p;
    } else {
      foreignResume = r;
      foreignProject = p;
    }
  }
  companyId = (
    await pool.query(
      "INSERT INTO companies(user_id,name,job_description) VALUES($1,$2,$3) RETURNING id",
      [owner, "Exact Company", "모델 개발 및 평가"],
    )
  ).rows[0].id;
  const fileId = randomUUID();
  segmentId = randomUUID();
  await pool.query(
    "INSERT INTO project_evidence_files(id,project_id,original_name,extension,mime_type,byte_size,sha256,status,segment_count,extracted_chars) VALUES($1,$2,'evaluation.pdf','.pdf','application/pdf',100,$3,'ready',1,$4)",
    [
      fileId,
      projectId,
      createHash("sha256").update(rawSource).digest("hex"),
      rawSource.length,
    ],
  );
  await pool.query(
    "INSERT INTO project_evidence_segments(id,file_id,ordinal,text,location) VALUES($1,$2,1,$3,$4)",
    [
      segmentId,
      fileId,
      rawSource,
      JSON.stringify({ kind: "pdf", page: 2, lineStart: 1, lineEnd: 2 }),
    ],
  );
});
beforeEach(() => {
  mocks.configured = true;
  mocks.create.mockReset();
  mocks.create.mockImplementation(provider);
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await pool.query(
    "DELETE FROM project_interview_sessions WHERE user_id=ANY($1::int[])",
    [qaIds],
  );
});
afterAll(async () => {
  await pool.query("DELETE FROM companies WHERE user_id=ANY($1::int[])", [
    qaIds,
  ]);
  await pool.query("DELETE FROM resumes WHERE user_id=ANY($1::int[])", [qaIds]);
  await pool.query("DELETE FROM users WHERE id=ANY($1::int[])", [qaIds]);
});

describe("adaptive project interview API: actual DB and explicitly labelled test mocks", () => {
  it("prepares without AI, supports optional company, and stores private snapshots", async () => {
    const emptyCompany = await prepare();
    expect(emptyCompany.status).toBe(201);
    expect(emptyCompany.body.companySnapshot).toBeNull();
    expect(emptyCompany.body.turns).toEqual([]);
    const withCompany = await prepare({ companyId });
    expect(withCompany.body.companySnapshot.name).toBe("Exact Company");
    expect(withCompany.body.initialCandidates[0].segmentId).toBe(segmentId);
    expect(mocks.create).not.toHaveBeenCalled();
    expect((await get(withCompany.body.id)).headers["cache-control"]).toBe(
      "private, no-store",
    );
  });
  it("blocks missing keys and disabled generation without fabricating questions", async () => {
    mocks.configured = false;
    const s = (await prepare()).body;
    expect(s.status).toBe("blocked");
    expect((await advance(s)).status).toBe(503);
    expect((await get(s.id)).body.turns).toEqual([]);
    mocks.configured = true;
    vi.stubEnv("PROJECT_INTERVIEW_AI_DISABLED", "1");
    expect((await prepare()).body.errorCode).toBe("AI_DISABLED");
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it("requires authentication, owned resume/company/projects and explicit AI consent", async () => {
    await req().get("/api/project-interviews").expect(401);
    expect((await prepare({ resumeId: foreignResume })).status).toBe(404);
    expect((await prepare({ projectIds: [foreignProject] })).status).toBe(409);
    expect((await prepare({ companyId: 2147483647 })).status).toBe(404);
    const s = (await prepare()).body;
    await req()
      .post(`/api/project-interviews/${s.id}/advance`)
      .set("x-test-user", String(owner))
      .send({ expectedRevision: s.revision })
      .expect(400);
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it("blocks projects without readable evidence and empty or excessive resumes", async () => {
    const emptyProject = (
      await pool.query(
        "INSERT INTO projects(user_id,name) VALUES($1,$2) RETURNING id",
        [owner, "No readable sources"],
      )
    ).rows[0].id;
    const s = (await prepare({ projectIds: [emptyProject] })).body;
    expect(s.errorCode).toBe("NO_READABLE_EVIDENCE");
    expect((await advance(s)).status).toBe(503);
    expect(mocks.create).not.toHaveBeenCalled();
    const original = (
      await pool.query("SELECT content FROM resumes WHERE id=$1", [resumeId])
    ).rows[0].content;
    try {
      await pool.query("UPDATE resumes SET content=$1 WHERE id=$2", [
        "x".repeat(20001),
        resumeId,
      ]);
      expect((await prepare()).body.code).toBe("RESUME_TOO_LONG");
      await pool.query("UPDATE resumes SET content=$1 WHERE id=$2", [
        "<p></p>",
        resumeId,
      ]);
      expect((await prepare()).body.code).toBe("EMPTY_RESUME");
    } finally {
      await pool.query("UPDATE resumes SET content=$1 WHERE id=$2", [
        original,
        resumeId,
      ]);
    }
  });
  it("generates one real-source-bound mock question and stores answers without calling AI", async () => {
    let s = (await prepare()).body;
    s = (await advance(s)).body;
    expect(s.turns).toHaveLength(1);
    expect(s.turns[0].questionGenerationSource).toBe("test_mock");
    expect(s.turns[0].question.citations[0].location.page).toBe(2);
    s = (await answer(s, "성능이 가장 좋아서 선택했습니다.")).body;
    expect(s.turns[0].answerRevision).toBe(1);
    expect(s.turns[0].feedback).toBeNull();
    expect(mocks.create).toHaveBeenCalledOnce();
    mocks.configured = false;
    const stored = await answer(
      s,
      "비교 평가의 구체적인 방법을 확인하겠습니다.",
    );
    expect(stored.status).toBe(200);
    expect(stored.body.turns[0].answerText).toContain("비교 평가");
    expect((await advance(stored.body)).status).toBe(503);
    expect(mocks.create).toHaveBeenCalledOnce();
  });
  it("uses actual answers to branch, invalidates downstream turns and changes follow-ups after editing", async () => {
    let s = (await advance((await prepare()).body)).body;
    const firstId = s.turns[0].id;
    s = (await answer(s, "성능이 가장 좋아서 선택했습니다.")).body;
    s = (await advance(s)).body;
    const oldQuestion = s.turns[1].question.text;
    expect(s.turns[1].decision).toBe("follow_up");
    expect(s.turns[1].depth).toBe(1);
    expect(s.turns[0].feedback.specificsToClarify.length).toBeGreaterThan(0);
    expect(
      (await answer(s, "교차 검증으로 AUROC 92%를 확인했습니다.", firstId))
        .status,
    ).toBe(409);
    s = (
      await answer(s, "교차 검증으로 AUROC 92%를 확인했습니다.", firstId, true)
    ).body;
    expect(s.turns).toHaveLength(1);
    expect(s.turns[0].feedback).toBeNull();
    expect(s.turns[0].answerRevision).toBe(2);
    s = (await advance(s)).body;
    expect(s.turns[1].decision).toBe("new_topic");
    expect(s.turns[1].question.text).not.toBe(oldQuestion);
    const input = JSON.parse(
      mocks.create.mock.calls.at(-1)![0].messages[1].content,
    );
    expect(input.latestAnswer).toBe("교차 검증으로 AUROC 92%를 확인했습니다.");
    expect(input.history).toHaveLength(1);
    expect(input.avoidQuestions).toContain(oldQuestion);
  });
  it("enforces follow-up depth and total questions and stores final answer feedback", async () => {
    let s = (await advance((await prepare()).body)).body;
    s = (
      await advance((await answer(s, "성능이 가장 좋아서 선택했습니다.")).body)
    ).body;
    expect(s.turns[1].depth).toBe(1);
    s = (
      await advance((await answer(s, "비교 방법을 추가 확인하겠습니다.")).body)
    ).body;
    expect(s.turns[2].decision).toBe("new_topic");
    expect(s.turns[2].depth).toBe(0);
    s = (
      await advance(
        (await answer(s, "전처리와 평가를 직접 구현했습니다.")).body,
      )
    ).body;
    expect(s.status).toBe("completed");
    expect(s.turns).toHaveLength(3);
    expect(s.turns[2].feedback).not.toBeNull();
    expect(s.endedAt).not.toBeNull();
    const calls = mocks.create.mock.calls.length;
    expect((await advance(s)).status).toBe(409);
    expect(mocks.create).toHaveBeenCalledTimes(calls);
  });
  it("rejects stale versions, unrelated turns, excessive answers and voice-mode input", async () => {
    let s = (await advance((await prepare()).body)).body;
    expect((await answer(s, "a".repeat(4001))).status).toBe(400);
    expect((await answer(s, "실제 답변", randomUUID())).status).toBe(404);
    await req()
      .put(`/api/project-interviews/${s.id}/turns/${s.turns[0].id}/answer`)
      .set("x-test-user", String(owner))
      .send({
        text: "실제 답변",
        expectedRevision: s.revision,
        inputMode: "voice",
      })
      .expect(400);
    const previous = s;
    s = (await answer(s, "저장한 답변입니다.")).body;
    expect((await answer(previous, "오래된 화면의 답변")).status).toBe(409);
    expect((await get(s.id)).body.turns[0].answerText).toBe(
      "저장한 답변입니다.",
    );
  });
  it("bounds the total conversation and preserves the previous valid history", async () => {
    let s = (
      await advance(
        (await prepare({ maxQuestions: 10, maxFollowUpDepth: 0 })).body,
      )
    ).body;
    for (const prefix of ["가", "나", "다", "라", "마", "바"]) {
      const text = `${prefix} 교차 검증을 수행했습니다. `.padEnd(4000, prefix);
      const saved = await answer(s, text);
      expect(saved.status).toBe(200);
      const next = await advance(saved.body);
      expect(next.status, JSON.stringify(next.body)).toBe(200);
      s = next.body;
    }
    expect(s.turns).toHaveLength(7);
    const excessive = await answer(s, "추가 답변입니다.");
    expect(excessive.status).toBe(400);
    expect(excessive.body.code).toBe("CONVERSATION_TOO_LONG");
    expect((await get(s.id)).body.turns[6].answerText).toBeNull();
  });
  it("sanitizes provider failures while retaining the answer for an explicit retry", async () => {
    let s = (await advance((await prepare()).body)).body;
    s = (await answer(s, "선택 이유를 설명했습니다.")).body;
    mocks.create.mockRejectedValue(
      new Error("PRIVATE_PROVIDER_ERROR_WITH_SOURCE_OR_KEY"),
    );
    const failed = await advance(s);
    expect(failed.status).toBe(502);
    expect(JSON.stringify(failed.body)).not.toContain("PRIVATE_PROVIDER");
    const stored = (await get(s.id)).body;
    expect(stored.status).toBe("failed");
    expect(stored.turns).toHaveLength(1);
    expect(stored.turns[0].answerText).toBe("선택 이유를 설명했습니다.");
    expect(stored.turns[0].feedback).toBeNull();
  });
  it("rejects unchanged follow-ups after editing and saves neither new feedback nor a question", async () => {
    let s = (await advance((await prepare()).body)).body;
    s = (await advance((await answer(s, "성능이 좋아서 선택했습니다.")).body))
      .body;
    s = (await answer(s, "다른 실험을 수행했습니다.", s.turns[0].id, true))
      .body;
    expect((await advance(s)).status).toBe(502);
    const stored = (await get(s.id)).body;
    expect(stored.turns).toHaveLength(1);
    expect(stored.turns[0].feedback).toBeNull();
  });
  it("marks changed historical citations and rejects a changed file after generation", async () => {
    const file = (
      await pool.query(
        "SELECT f.id,f.sha256 FROM project_evidence_files f JOIN project_evidence_segments s ON s.file_id=f.id WHERE s.id=$1",
        [segmentId],
      )
    ).rows[0];
    const s = (await advance((await prepare()).body)).body;
    try {
      await pool.query(
        "UPDATE project_evidence_files SET sha256=$1 WHERE id=$2",
        ["a".repeat(64), file.id],
      );
      expect(
        (await get(s.id)).body.turns[0].question.citations[0].availability,
      ).toBe("changed");
      await req()
        .get(
          `/api/project-interviews/${s.id}/sources/${segmentId}?purpose=question&turnId=${s.turns[0].id}`,
        )
        .set("x-test-user", String(owner))
        .expect(410);
      await pool.query(
        "UPDATE project_evidence_files SET sha256=$1 WHERE id=$2",
        [file.sha256, file.id],
      );
      const prepared = (await prepare()).body;
      mocks.create.mockImplementation(async (payload) => {
        await pool.query(
          "UPDATE project_evidence_files SET sha256=$1 WHERE id=$2",
          ["b".repeat(64), file.id],
        );
        return provider(payload);
      });
      expect((await advance(prepared)).status).toBe(409);
      expect((await get(prepared.id)).body.turns).toEqual([]);
    } finally {
      await pool.query(
        "UPDATE project_evidence_files SET sha256=$1 WHERE id=$2",
        [file.sha256, file.id],
      );
    }
  });
  it("rejects fabricated sources and does not save an invalid next question or feedback", async () => {
    const s = (await prepare()).body;
    mocks.create.mockImplementation((payload) => {
      const result = provider(payload);
      const data = JSON.parse(result.choices[0].message.content);
      data.question.citations[0].segmentId = randomUUID();
      result.choices[0].message.content = JSON.stringify(data);
      return result;
    });
    expect((await advance(s)).status).toBe(502);
    const stored = (await get(s.id)).body;
    expect(stored.status).toBe("failed");
    expect(stored.turns).toEqual([]);
  });
  it("rechecks ownership after generation and refuses changed source bindings", async () => {
    const s = (await prepare()).body;
    mocks.create.mockImplementation(async (payload) => {
      await pool.query("UPDATE projects SET user_id=$1 WHERE id=$2", [
        other,
        projectId,
      ]);
      return provider(payload);
    });
    try {
      expect((await advance(s)).status).toBe(409);
      expect((await get(s.id)).body.turns).toEqual([]);
    } finally {
      await pool.query("UPDATE projects SET user_id=$1 WHERE id=$2", [
        owner,
        projectId,
      ]);
    }
  });
  it("blocks cross-user history, answer, generation, source, end and delete access", async () => {
    let s = (await advance((await prepare()).body)).body;
    expect((await get(s.id, other)).status).toBe(404);
    for (const [method, url, body] of [
      [
        "post",
        `/api/project-interviews/${s.id}/advance`,
        { expectedRevision: s.revision, confirmExternalProcessing: true },
      ],
      [
        "put",
        `/api/project-interviews/${s.id}/turns/${s.turns[0].id}/answer`,
        { text: "다른 사용자 답변", expectedRevision: s.revision },
      ],
      [
        "post",
        `/api/project-interviews/${s.id}/end`,
        { expectedRevision: s.revision },
      ],
      [
        "delete",
        `/api/project-interviews/${s.id}`,
        { expectedRevision: s.revision },
      ],
    ] as const)
      await req()
        [method](url)
        .set("x-test-user", String(other))
        .send(body)
        .expect(404);
    await req()
      .get(
        `/api/project-interviews/${s.id}/sources/${segmentId}?purpose=question&turnId=${s.turns[0].id}`,
      )
      .set("x-test-user", String(other))
      .expect(404);
    const list = await req()
      .get("/api/project-interviews")
      .set("x-test-user", String(other))
      .expect(200);
    expect(list.body.sessions).toEqual([]);
  });
  it("persists source verification, read-only termination, history listing and cascading deletion", async () => {
    let s = (await advance((await prepare()).body)).body;
    await req()
      .get(
        `/api/project-interviews/${s.id}/sources/${segmentId}?purpose=question&turnId=${s.turns[0].id}`,
      )
      .set("x-test-user", String(owner))
      .expect(200);
    await req()
      .get(
        `/api/project-interviews/${s.id}/sources/${randomUUID()}?purpose=question&turnId=${s.turns[0].id}`,
      )
      .set("x-test-user", String(owner))
      .expect(404);
    s = (
      await req()
        .post(`/api/project-interviews/${s.id}/end`)
        .set("x-test-user", String(owner))
        .send({ expectedRevision: s.revision })
        .expect(200)
    ).body;
    expect(s.status).toBe("ended");
    expect((await answer(s, "종료 후 답변")).status).toBe(409);
    const list = await req()
      .get("/api/project-interviews")
      .set("x-test-user", String(owner))
      .expect(200);
    expect(list.body.sessions[0].id).toBe(s.id);
    await req()
      .delete(`/api/project-interviews/${s.id}`)
      .set("x-test-user", String(owner))
      .send({ expectedRevision: s.revision })
      .expect(204);
    expect((await get(s.id)).status).toBe(404);
    expect(
      (
        await pool.query(
          "SELECT count(*)::int AS count FROM project_interview_turns WHERE session_id=$1",
          [s.id],
        )
      ).rows[0].count,
    ).toBe(0);
  });
  it("discards a late AI response when its answer was changed during generation", async () => {
    let s = (await advance((await prepare()).body)).body;
    s = (await answer(s, "성능이 가장 좋아서 선택했습니다.")).body;
    let finish!: (value: unknown) => void;
    mocks.create.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const pending = advance(s);
    await vi.waitFor(() => expect(finish).toBeTypeOf("function"), {
      timeout: 5000,
    });
    const changed = await answer(
      s,
      "교차 검증으로 AUROC 92%를 확인했습니다.",
      s.turns[0].id,
      true,
    );
    expect(changed.status).toBe(200);
    const payload = mocks.create.mock.calls.at(-1)![0];
    finish(provider(payload));
    expect((await pending).status).toBe(409);
    const stored = (await get(s.id)).body;
    expect(stored.turns).toHaveLength(1);
    expect(stored.turns[0].answerText).toContain("교차 검증");
    expect(stored.turns[0].feedback).toBeNull();
  });
  it("does not charge twice for concurrent generation and suppresses a response after manual end", async () => {
    let s = (await prepare()).body;
    let finish!: (value: unknown) => void;
    mocks.create.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const pending = advance(s);
    await vi.waitFor(() => expect(finish).toBeTypeOf("function"), {
      timeout: 5000,
    });
    expect((await advance(s)).status).toBe(409);
    const ended = await req()
      .post(`/api/project-interviews/${s.id}/end`)
      .set("x-test-user", String(owner))
      .send({ expectedRevision: s.revision });
    expect(ended.status).toBe(200);
    finish(provider(mocks.create.mock.calls[0][0]));
    expect((await pending).status).toBe(409);
    expect(mocks.create).toHaveBeenCalledOnce();
    expect((await get(s.id)).body.status).toBe("ended");
  });
});
