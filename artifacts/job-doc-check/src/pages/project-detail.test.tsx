import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import ProjectDetailPage from "./project-detail";

const mocks = vi.hoisted(() => ({ userId: 1, get: vi.fn(), file: vi.fn() }));
vi.mock("@workspace/api-client-react", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@workspace/api-client-react")>();
  return {
    ...actual,
    useGetMe: () => ({ data: { id: mocks.userId } }),
    projectApi: { ...actual.projectApi, get: mocks.get, file: mocks.file },
  };
});
vi.mock("wouter", () => ({
  useParams: () => ({ id: "11" }),
  useLocation: () => ["/projects/11", vi.fn()],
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

beforeEach(() => {
  mocks.userId = 1;
  mocks.get.mockReset();
  mocks.file.mockReset();
  const file = {
    id: "123",
    originalName: "source.py",
    status: "ready",
    byteSize: 100,
    segmentCount: 1,
    extractedChars: 20,
  };
  mocks.get.mockResolvedValue({
    project: { id: 11, name: "Private project A", description: "Owner A" },
    files: [file],
    limits: {
      extensions: [".py"],
      maxFileBytes: 10485760,
      maxFilesPerProject: 20,
    },
  });
  mocks.file.mockResolvedValue({
    file,
    segments: [
      {
        id: "segment-1",
        fileId: "123",
        ordinal: 1,
        text: "<script>unsafe()</script>",
        location: { kind: "code", lineStart: 5, lineEnd: 9 },
      },
    ],
    total: 1,
  });
});
function app(client: QueryClient) {
  return (
    <QueryClientProvider client={client}>
      <ProjectDetailPage />
    </QueryClientProvider>
  );
}
function client() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
}

describe("project evidence viewer", () => {
  it("shows source positions and renders uploaded text without interpreting HTML", async () => {
    const { container } = render(app(client()));
    expect(
      await screen.findByText("<script>unsafe()</script>"),
    ).toBeInTheDocument();
    expect(screen.getByText("source.py · 5–9줄")).toBeInTheDocument();
    expect(container.querySelector("script")).toBeNull();
  });
  it("does not show another account the previous project from React Query cache", async () => {
    const queryClient = client();
    const view = render(app(queryClient));
    await screen.findByText("Private project A");
    mocks.userId = 2;
    mocks.get.mockRejectedValue({
      data: { error: "프로젝트 또는 파일을 찾을 수 없습니다." },
    });
    view.rerender(app(queryClient));
    expect(screen.queryByText("Private project A")).not.toBeInTheDocument();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "프로젝트 또는 파일을 찾을 수 없습니다.",
    );
    queryClient.clear();
  });
});
