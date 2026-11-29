import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { projectInterviewKeys } from "@workspace/api-client-react";
import InterviewSession from "./interview-session";

const mocks = vi.hoisted(() => ({
  userId: 1,
  get: vi.fn(),
  config: vi.fn(),
  source: vi.fn(),
  answer: vi.fn(),
  advance: vi.fn(),
  end: vi.fn(),
  delete: vi.fn(),
}));
vi.mock("@workspace/api-client-react", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@workspace/api-client-react")>();
  return {
    ...actual,
    useGetMe: () => ({ data: { id: mocks.userId } }),
    projectInterviewApi: { ...actual.projectInterviewApi, ...mocks },
  };
});
vi.mock("wouter", () => ({
  useParams: () => ({ id: "session-1" }),
  useLocation: () => ["/interviews/project/session-1", vi.fn()],
  Link: ({
    href,
    children,
    ...props
  }: {
    href: string;
    children: React.ReactNode;
  }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));
const candidate = {
  segmentId: "segment-1",
  projectId: 11,
  projectName: "내 프로젝트",
  fileId: "file-1",
  originalName: "result.pdf",
  sha256: "hash",
  extractorVersion: "1",
  text: "AUROC 92%를 기록했습니다.",
  segmentStart: 0,
  selection: "matched",
  location: { kind: "pdf", page: 2, lineStart: 1, lineEnd: 3 },
};
const citation = {
  ...candidate,
  quote: candidate.text,
  availability: "available",
};
const turn = (ordinal = 1) => ({
  id: `turn-${ordinal}`,
  ordinal,
  depth: ordinal - 1,
  topicRootId: "turn-1",
  parentTurnId: ordinal > 1 ? "turn-1" : null,
  question: {
    text:
      ordinal === 1
        ? "PaDiM을 선택한 이유는 무엇인가요?"
        : "어떤 평가 지표를 비교했나요?",
    intent: "기술 선택의 기준을 확인합니다.",
    topic: "technology",
    basedOnAnswerQuote: ordinal === 1 ? null : "성능이 좋아서 선택했습니다.",
    citations: [citation],
  },
  transitionReason: "실제 선택 기준을 확인합니다.",
  decision: ordinal === 1 ? "first" : "follow_up",
  answerText: null as string | null,
  answerRevision: 0,
  answerInputMode: "text",
  answerMetadata: {},
  feedback: null as unknown,
  questionGenerationSource: "test_mock",
  feedbackGenerationSource: null as string | null,
  questionModel: "test-only",
  feedbackModel: null,
  createdAt: "2026-11-18T10:00:00Z",
  answeredAt: null,
});
const fixture = () => ({
  id: "session-1",
  revision: 1,
  resumeId: 1,
  companyId: null,
  resumeSnapshot: { title: "내 이력서", text: "PaDiM 프로젝트" },
  companySnapshot: null,
  projectIds: [11],
  initialCandidates: [candidate],
  initialRetrieval: { notes: ["관련 발췌만 검토합니다."] },
  maxQuestions: 3,
  maxFollowUpDepth: 1,
  status: "active",
  errorCode: null,
  errorMessage: null,
  promptVersion: "test-only",
  createdAt: "2026-11-18T10:00:00Z",
  endedAt: null,
  turns: [turn()],
});
const feedback = {
  questionIntent: "기술 선택의 기준을 확인합니다.",
  answerQuote: "성능이 좋아서 선택했습니다.",
  addressed: "partial",
  strengths: ["선택 이유를 설명했습니다."],
  specificsToClarify: ["비교 방법을 확인해주세요."],
  evidenceAssessment: "needs_confirmation",
  explanation: "선택 근거의 구체적인 설명이 필요합니다.",
  suggestions: ["직접 수행한 평가와 비교 기준을 확인해 설명하세요."],
  citations: [citation],
  inconsistencies: [],
};
const client = () =>
  new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
const app = (q: QueryClient) => (
  <QueryClientProvider client={q}>
    <InterviewSession />
  </QueryClientProvider>
);
beforeEach(() => {
  mocks.userId = 1;
  for (const name of [
    "get",
    "config",
    "source",
    "answer",
    "advance",
    "end",
    "delete",
  ] as const)
    mocks[name].mockReset();
  mocks.get.mockResolvedValue(fixture());
  mocks.config.mockResolvedValue({
    aiConfigured: false,
    generationEnabled: true,
  });
  mocks.source.mockResolvedValue({
    ...candidate,
    id: candidate.segmentId,
    text: "현재 검증한 원문입니다.",
    verification: "available",
  });
});
describe("project interview UI (explicit test mocks, no live AI)", () => {
  it("shows keyless prepared state without inventing questions or feedback", async () => {
    mocks.get.mockResolvedValue({ ...fixture(), status: "blocked", turns: [] });
    render(app(client()));
    expect(
      await screen.findByText("첫 질문이 아직 생성되지 않았습니다."),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "첫 질문 생성" })).toBeDisabled();
    expect(screen.queryByText("테스트용 모의 질문")).not.toBeInTheDocument();
    expect(mocks.advance).not.toHaveBeenCalled();
  });
  it("saves a text answer without calling the AI and renders it as plain text", async () => {
    const saved = fixture();
    saved.revision = 2;
    saved.turns[0].answerText = "<script>unsafe()</script>";
    saved.turns[0].answerRevision = 1;
    mocks.answer.mockResolvedValue(saved);
    mocks.get.mockResolvedValueOnce(fixture()).mockResolvedValue(saved);
    const view = render(app(client()));
    fireEvent.change(await screen.findByLabelText("텍스트 답변"), {
      target: { value: "<script>unsafe()</script>" },
    });
    fireEvent.click(screen.getByRole("button", { name: "답변만 저장" }));
    await waitFor(() =>
      expect(mocks.answer).toHaveBeenCalledWith("session-1", "turn-1", {
        text: "<script>unsafe()</script>",
        expectedRevision: 1,
        discardFollowing: false,
        inputMode: "text",
      }),
    );
    await waitFor(() =>
      expect(screen.getByTestId("answer-1")).toHaveTextContent(
        "<script>unsafe()</script>",
      ),
    );
    expect(view.container.querySelector("script")).toBeNull();
    expect(mocks.advance).not.toHaveBeenCalled();
  });
  it("saves the latest draft before advancing and uses the returned session revision", async () => {
    const saved = fixture();
    saved.revision = 2;
    saved.turns[0].answerText = "교차 검증으로 비교했습니다.";
    mocks.config.mockResolvedValue({
      aiConfigured: true,
      generationEnabled: true,
    });
    mocks.answer.mockResolvedValue(saved);
    mocks.advance.mockResolvedValue(saved);
    render(app(client()));
    fireEvent.change(await screen.findByLabelText("텍스트 답변"), {
      target: { value: saved.turns[0].answerText },
    });
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(
      screen.getByRole("button", { name: "답변 분석 및 다음 질문" }),
    );
    await waitFor(() =>
      expect(mocks.advance).toHaveBeenCalledWith("session-1", 2),
    );
    expect(mocks.answer.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.advance.mock.invocationCallOrder[0],
    );
  });
  it("labels mocked questions/feedback, shows guidance and verified locations without scores", async () => {
    const s = fixture();
    s.turns[0].answerText = feedback.answerQuote;
    s.turns[0].feedback = feedback;
    s.turns[0].feedbackGenerationSource = "test_mock";
    s.status = "completed";
    mocks.get.mockResolvedValue(s);
    render(app(client()));
    expect(await screen.findByText("테스트용 모의 질문")).toBeInTheDocument();
    expect(screen.getByText("테스트용 모의 피드백")).toBeInTheDocument();
    expect(screen.getByText(feedback.suggestions[0])).toBeInTheDocument();
    expect(
      screen.getAllByText("내 프로젝트 · result.pdf · 2페이지 · 1–3줄").length,
    ).toBeGreaterThan(0);
    expect(screen.queryByText(/합격률|\/100/)).not.toBeInTheDocument();
  });
  it("requires explicit downstream deletion before editing an earlier answer", async () => {
    const s = fixture();
    s.turns[0].answerText = feedback.answerQuote;
    s.turns[0].feedback = feedback;
    s.turns.push(turn(2));
    s.revision = 4;
    mocks.get.mockResolvedValue(s);
    mocks.answer.mockResolvedValue(fixture());
    render(app(client()));
    fireEvent.click(await screen.findByRole("button", { name: "답변 수정" }));
    fireEvent.change(screen.getByLabelText("수정할 답변"), {
      target: { value: "교차 검증을 수행했습니다." },
    });
    const submit = screen.getByRole("button", { name: "수정 답변 저장" });
    expect(submit).toBeDisabled();
    fireEvent.click(
      screen.getByLabelText(
        "해당 피드백과 이후 질문·답변의 삭제를 확인했습니다.",
      ),
    );
    fireEvent.click(submit);
    await waitFor(() =>
      expect(mocks.answer).toHaveBeenCalledWith("session-1", "turn-1", {
        text: "교차 검증을 수행했습니다.",
        expectedRevision: 4,
        discardFollowing: true,
        inputMode: "text",
      }),
    );
  });
  it("fetches the live source for the selected question", async () => {
    render(app(client()));
    fireEvent.click(
      await screen.findByRole("button", { name: "근거 원문 확인" }),
    );
    expect(
      await screen.findByText("현재 검증한 원문입니다."),
    ).toBeInTheDocument();
    expect(mocks.source).toHaveBeenCalledWith(
      "session-1",
      "segment-1",
      "question",
      "turn-1",
    );
  });
  it("hides cached source text if current ownership/source revalidation fails", async () => {
    const q = client();
    q.setQueryData(
      [
        ...projectInterviewKeys.detail(1, "session-1"),
        "source",
        1,
        "question",
        "turn-1",
        "segment-1",
      ],
      { ...candidate, text: "STALE_PRIVATE_SOURCE" },
    );
    mocks.source.mockRejectedValue({
      data: { error: "원본이 삭제되거나 변경되었습니다." },
    });
    render(app(q));
    fireEvent.click(
      await screen.findByRole("button", { name: "근거 원문 확인" }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "원본이 삭제되거나 변경되었습니다.",
    );
    expect(screen.queryByText("STALE_PRIVATE_SOURCE")).not.toBeInTheDocument();
  });
  it("removes previous account history immediately on account change", async () => {
    const q = client(),
      view = render(app(q));
    await screen.findByText("PaDiM을 선택한 이유는 무엇인가요?");
    mocks.userId = 2;
    mocks.get.mockRejectedValue({
      data: { error: "면접을 찾을 수 없습니다." },
    });
    view.rerender(app(q));
    expect(
      screen.queryByText("PaDiM을 선택한 이유는 무엇인가요?"),
    ).not.toBeInTheDocument();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "면접을 찾을 수 없습니다.",
    );
  });
});
