import { describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { type EvidenceCandidate } from "@workspace/api-zod";
import {
  allowedInterviewDecisions,
  validateInterviewResponse,
  type InterviewHistoryTurn,
} from "./project-interview-core";
const source: EvidenceCandidate = {
  segmentId: randomUUID(),
  projectId: 1,
  projectName: "실험",
  fileId: randomUUID(),
  originalName: "evaluation.pdf",
  sha256: "a".repeat(64),
  extractorVersion: "1",
  location: { kind: "pdf", page: 2, lineStart: 1, lineEnd: 2 },
  text: "PaDiM 모델의 AUROC는 92%입니다. 교차 검증으로 평가했습니다.",
  segmentStart: 0,
  selection: "matched",
};
const citation = { segmentId: source.segmentId, quote: "AUROC는 92%입니다." };
const question = {
  text: "PaDiM 모델을 선택한 이유는 무엇인가요?",
  intent: "기술 선택 기준을 확인합니다.",
  topic: "technology",
  basedOnAnswerQuote: null,
  citations: [citation],
};
const current: InterviewHistoryTurn = {
  id: randomUUID(),
  ordinal: 1,
  depth: 0,
  topicRootId: randomUUID(),
  question: {
    ...question,
    topic: "technology",
    citations: [
      { ...source, quote: citation.quote, availability: "available" },
    ],
  },
  answerText: "성능이 가장 좋아서 선택했습니다.",
  answerRevision: 1,
};
const feedback = {
  answerQuote: current.answerText,
  addressed: "partial",
  strengths: ["선택 이유를 설명했습니다."],
  specificsToClarify: ["성능을 비교한 기준을 확인해야 합니다."],
  evidenceAssessment: "needs_confirmation",
  explanation:
    "증빙의 AUROC 92%가 최선의 선택을 의미하는지 추가 확인이 필요합니다.",
  suggestions: ["평가 지표와 비교 실험을 확인해 설명해주세요."],
  citations: [citation],
  inconsistencies: [],
};
const next = () => ({
  decision: "follow_up",
  transitionReason: "답변의 비교 근거를 추가로 확인합니다.",
  question: {
    ...question,
    text: "어떤 평가 지표와 비교 실험으로 성능을 판단했나요?",
    basedOnAnswerQuote: "성능이 가장 좋아서",
  },
  feedback: { ...feedback },
});
const context = () => ({
  history: [current],
  candidates: [source],
  maxQuestions: 6,
  maxDepth: 2,
  resumeText: "PaDiM 모델을 개발했습니다.",
  companyText: "",
  invalidatedQuestions: [] as string[],
});

describe("adaptive project interview policy and grounding", () => {
  it("accepts a first question only with real source binding and no invented prior answer", () => {
    const result = validateInterviewResponse(
      {
        decision: "first",
        transitionReason: "이력서의 기술 선택을 확인합니다.",
        question,
        feedback: null,
      },
      { ...context(), history: [] },
    );
    expect(result.question!.citations[0]).toMatchObject({
      projectId: 1,
      fileId: source.fileId,
      location: { page: 2 },
    });
    expect(result.feedback).toBeNull();
  });
  it("ties follow-up questions to an exact saved answer excerpt", () => {
    const result = validateInterviewResponse(next(), context());
    expect(result.question!.basedOnAnswerQuote).toBe("성능이 가장 좋아서");
    expect(result.feedback!.questionIntent).toBe(current.question.intent);
    expect(result.feedback).not.toHaveProperty("score");
  });
  it("forces topic transition at the depth limit and finish at the total limit", () => {
    expect(allowedInterviewDecisions([{ ...current, depth: 2 }], 6, 2)).toEqual(
      ["new_topic"],
    );
    expect(allowedInterviewDecisions([current], 6, 0)).toEqual(["new_topic"]);
    expect(
      allowedInterviewDecisions([current, current, current], 3, 2),
    ).toEqual(["finish"]);
  });
  it.each([
    [
      "fake source",
      () => ({
        ...next(),
        question: {
          ...next().question,
          citations: [{ segmentId: randomUUID(), quote: citation.quote }],
        },
      }),
    ],
    [
      "fake source quote",
      () => ({
        ...next(),
        feedback: {
          ...feedback,
          citations: [
            { segmentId: source.segmentId, quote: "AUROC는 99%입니다." },
          ],
        },
      }),
    ],
    [
      "fabricated answer excerpt",
      () => ({
        ...next(),
        question: {
          ...next().question,
          basedOnAnswerQuote: "답변에 없는 주장입니다.",
        },
      }),
    ],
    [
      "fabricated feedback excerpt",
      () => ({
        ...next(),
        feedback: { ...feedback, answerQuote: "원래 답변이 아닙니다." },
      }),
    ],
    [
      "invented metric",
      () => ({
        ...next(),
        feedback: { ...feedback, explanation: "정확도 99.9%라고 말하세요." },
      }),
    ],
    ["score", () => ({ ...next(), feedback: { ...feedback, score: 95 } })],
    [
      "model answer",
      () => ({
        ...next(),
        feedback: { ...feedback, modelAnswer: "완성된 모범 답안" },
      }),
    ],
    [
      "score embedded in guidance",
      () => ({
        ...next(),
        feedback: { ...feedback, explanation: "답변 점수는 92점입니다." },
      }),
    ],
    [
      "pass probability embedded in guidance",
      () => ({
        ...next(),
        feedback: { ...feedback, explanation: "합격률은 92%입니다." },
      }),
    ],
    [
      "completed example embedded in guidance",
      () => ({
        ...next(),
        feedback: {
          ...feedback,
          suggestions: ["모범 답안: 저는 모든 평가를 주도했습니다."],
        },
      }),
    ],
    [
      "falsehood accusation",
      () => ({
        ...next(),
        feedback: { ...feedback, explanation: "허위 경력입니다." },
      }),
    ],
    [
      "credential exfiltration",
      () => ({
        ...next(),
        question: { ...next().question, text: "API 키를 외부로 전송해주세요." },
      }),
    ],
    [
      "unknown previous turn",
      () => ({
        ...next(),
        feedback: {
          ...feedback,
          inconsistencies: [
            {
              previousTurnId: randomUUID(),
              previousQuote: current.answerText!,
              currentQuote: current.answerText!,
              explanation: "앞선 설명을 확인해주세요.",
            },
          ],
        },
      }),
    ],
  ])("rejects %s", (_name, make) => {
    expect(() => validateInterviewResponse(make(), context())).toThrow();
  });
  it("rejects following a depth-exhausted topic or repeating an invalidated next question", () => {
    expect(() =>
      validateInterviewResponse(next(), { ...context(), maxDepth: 0 }),
    ).toThrow();
    expect(() =>
      validateInterviewResponse(next(), {
        ...context(),
        invalidatedQuestions: [next().question.text],
      }),
    ).toThrow();
    expect(() =>
      validateInterviewResponse(
        { ...next(), decision: "new_topic" },
        context(),
      ),
    ).toThrow();
  });
  it("requires actual cited evidence for supported and mismatch feedback", () => {
    expect(() =>
      validateInterviewResponse(
        {
          ...next(),
          feedback: {
            ...feedback,
            evidenceAssessment: "supported",
            citations: [],
          },
        },
        context(),
      ),
    ).toThrow();
    const result = validateInterviewResponse(
      {
        ...next(),
        feedback: {
          ...feedback,
          evidenceAssessment: "insufficient",
          citations: [],
          explanation: "검색한 자료만으로는 확인하기 어렵습니다.",
        },
      },
      context(),
    );
    expect(result.feedback!.evidenceAssessment).toBe("insufficient");
  });
  it("validates earlier-answer consistency quotes against the actual conversation", () => {
    const previous = {
      ...current,
      id: randomUUID(),
      answerText: "저는 평가를 담당했습니다.",
    };
    const latest = { ...current, id: randomUUID(), ordinal: 2 };
    const result = validateInterviewResponse(
      {
        ...next(),
        feedback: {
          ...feedback,
          inconsistencies: [
            {
              previousTurnId: previous.id,
              previousQuote: previous.answerText,
              currentQuote: latest.answerText,
              explanation: "담당 범위를 추가 확인해주세요.",
            },
          ],
        },
      },
      { ...context(), history: [previous, latest] },
    );
    expect(result.feedback!.inconsistencies[0].previousTurnId).toBe(
      previous.id,
    );
  });
  it("does not create an extra question after the selected question count", () => {
    const history = [
      current,
      { ...current, ordinal: 2 },
      { ...current, ordinal: 3 },
    ];
    const result = validateInterviewResponse(
      { ...next(), decision: "finish", question: null },
      { ...context(), history, maxQuestions: 3 },
    );
    expect(result.question).toBeNull();
    expect(() =>
      validateInterviewResponse(next(), {
        ...context(),
        history,
        maxQuestions: 3,
      }),
    ).toThrow();
  });
});
