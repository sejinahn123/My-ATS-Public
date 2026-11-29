import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import FeedbackResultPage from "./feedback-result";
import { feedbackKeys } from "@workspace/api-client-react";

const mocks = vi.hoisted(() => ({
  userId: 1,
  get: vi.fn(),
  config: vi.fn(),
  source: vi.fn(),
}));
vi.mock("@workspace/api-client-react", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@workspace/api-client-react")>();
  return {
    ...actual,
    useGetMe: () => ({ data: { id: mocks.userId } }),
    feedbackApi: {
      ...actual.feedbackApi,
      get: mocks.get,
      config: mocks.config,
      source: mocks.source,
    },
  };
});
vi.mock("wouter", () => ({
  useParams: () => ({ id: "analysis-1" }),
  useLocation: () => ["/analyses/evidence/analysis-1", vi.fn()],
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
const quote = "성능을 개선했습니다.";
const text = `원문 <script>unsafe()</script> ${quote}`;
const candidate = {
  segmentId: "source-1",
  projectId: 11,
  projectName: "내 프로젝트",
  fileId: "file-1",
  originalName: "result.pdf",
  sha256: "hash",
  extractorVersion: "1",
  text: "정확도는 92%입니다.",
  segmentStart: 0,
  selection: "matched",
  location: { kind: "pdf", page: 2, lineStart: 1, lineEnd: 3 },
};
const citation = {
  ...candidate,
  quote: candidate.text,
  availability: "available",
};
const fixture = () => ({
  id: "analysis-1",
  title: "분석",
  status: "completed",
  documentText: text,
  source: "manual",
  projectIds: [11],
  units: [],
  candidates: [candidate],
  retrieval: {
    totalSegments: 5,
    selectedSegments: 1,
    notes: ["선택한 발췌만 검토합니다."],
  },
  createdAt: "2026-11-17T10:00:00Z",
  feedback: [
    {
      id: "feedback-1",
      unitId: "P1-S1",
      start: text.indexOf(quote),
      end: text.length,
      category: "missing_detail",
      assessment: "needs_confirmation",
      originalQuote: quote,
      explanation: "평가 기준과 직접 수행한 역할을 확인해주세요.",
      questions: ["직접 맡은 평가는 무엇인가요?"],
      actions: ["평가 기준을 확인해 보완하세요."],
      citations: [citation],
    },
  ],
});
beforeEach(() => {
  mocks.userId = 1;
  mocks.get.mockReset();
  mocks.config.mockReset();
  mocks.source.mockReset();
  mocks.get.mockResolvedValue(fixture());
  mocks.config.mockResolvedValue({
    aiConfigured: false,
    generationEnabled: true,
  });
  mocks.source.mockResolvedValue({
    ...candidate,
    id: candidate.segmentId,
    text: "현재 검증한 원문: 정확도는 92%입니다.",
    verification: "available",
  });
});
const client = () =>
  new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
const app = (q: QueryClient) => (
  <QueryClientProvider client={q}>
    <FeedbackResultPage />
  </QueryClientProvider>
);

describe("evidence feedback result UI (mock results, not live AI)", () => {
  it("highlights exact originals, shows improvement guidance and safely renders text", async () => {
    const view = render(app(client()));
    await screen.findByText("상세 설명");
    expect(view.container.querySelector("mark")).toHaveTextContent(quote);
    expect(view.container.querySelector("script")).toBeNull();
    expect(
      screen.getByText("평가 기준을 확인해 보완하세요."),
    ).toBeInTheDocument();
    expect(
      screen.getByText("내 프로젝트 · result.pdf · 2페이지 · 1–3줄"),
    ).toBeInTheDocument();
    expect(screen.queryByText(/\/100/)).not.toBeInTheDocument();
  });
  it("opens the actual validated source on request", async () => {
    render(app(client()));
    fireEvent.click(
      await screen.findByRole("button", { name: "근거 원문 확인" }),
    );
    expect(
      await screen.findByText("현재 검증한 원문: 정확도는 92%입니다."),
    ).toBeInTheDocument();
    expect(mocks.source).toHaveBeenCalledWith("analysis-1", "source-1");
  });
  it("shows blocked/prepared storage without inventing generated feedback", async () => {
    mocks.get.mockResolvedValue({
      ...fixture(),
      status: "blocked",
      feedback: null,
      errorCode: "AI_NOT_CONFIGURED",
      errorMessage: "키가 없어 AI 피드백을 생성하지 않았습니다.",
    });
    const view = render(app(client()));
    await screen.findByText("AI 미생성");
    expect(
      screen.getByText("AI 피드백이 생성되지 않았습니다."),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "상세 피드백 생성" }),
    ).toBeDisabled();
    expect(view.container.querySelector("mark")).toBeNull();
  });
  it("does not display stale source content when revalidation fails", async () => {
    const q = client();
    q.setQueryData(
      [...feedbackKeys.detail(1, "analysis-1"), "source", "source-1"],
      { ...candidate, text: "STALE_SOURCE_MUST_NOT_DISPLAY" },
    );
    mocks.source.mockRejectedValue({
      data: { error: "원본이 삭제되어 확인할 수 없습니다." },
    });
    render(app(q));
    fireEvent.click(
      await screen.findByRole("button", { name: "근거 원문 확인" }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "원본이 삭제되어 확인할 수 없습니다.",
    );
    expect(
      screen.queryByText("STALE_SOURCE_MUST_NOT_DISPLAY"),
    ).not.toBeInTheDocument();
  });
  it("removes previous account data immediately when the current user changes", async () => {
    const q = client(),
      view = render(app(q));
    await screen.findByText("상세 설명");
    mocks.userId = 2;
    mocks.get.mockRejectedValue({
      data: { error: "분석을 찾을 수 없습니다." },
    });
    view.rerender(app(q));
    expect(screen.queryByTestId("feedback-original")).not.toBeInTheDocument();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "분석을 찾을 수 없습니다.",
    );
  });
});
