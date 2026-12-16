// Spec 061 T014: the store-backed Logs tabs (node, VM; stack and service with the runtime toggle),
// the Settings row and the untrusted-tool list. The API is a stubbed fetch.
import type { LogStoreView } from "@infra-plane/contracts";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LogsSettings } from "../app/components/logs/logs-settings";
import { StoreLogs } from "../app/components/logs/store-logs";
import { isUntrustedTool } from "../app/lib/agents";
import StackLogsTab from "../app/routes/estate.stacks.$stack.logs";
import { renderSection } from "./settings-harness";
import { BASE, layoutData, renderAt } from "./stack-fixtures";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const STORE: LogStoreView = {
  configured: true,
  name: "demo-logs",
  kind: "fake",
  language: "FakeQL",
  nativeQuery: true,
  retentionDays: 30,
  reachable: true,
  lastRead: "2026-12-12T01:00:00.000Z",
  error: null,
};

const storePage = {
  lines: [
    {
      at: "2026-12-12T01:00:02.000Z",
      entity: "vm:9001",
      labels: { host: "demo-web" },
      level: "info",
      text: "store line two",
    },
  ],
  more: false,
  native: null,
  readAt: "2026-12-12T02:00:00.000Z",
  retentionDays: 30,
};

const runtimePage = {
  lines: [
    {
      at: "2026-12-12T01:00:02Z",
      workloadId: "web",
      stream: "stdout",
      text: "runtime line two",
    },
  ],
  truncated: false,
  searchedLines: 1,
};

const stubApi = () =>
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "/api/logs/query") return Response.json(storePage);
      if (url === "/api/logs/store") return Response.json(STORE);
      if (url.includes("/api/runtime/")) return Response.json(runtimePage);
      return new Response("no", { status: 404 });
    }),
  );

function renderStore(entity: string) {
  const router = createMemoryRouter(
    [
      {
        id: "root",
        path: "/",
        loader: () => ({ csrf: "tok-1" }),
        element: <StoreLogs entity={entity} storeName="demo-logs" />,
      },
    ],
    { initialEntries: ["/"] },
  );
  render(<RouterProvider router={router} />);
}

describe("store-backed Logs tab body", () => {
  it("reads the store filtered to the entity and links to the report", async () => {
    stubApi();
    renderStore("vm:9001");
    await screen.findByText(/store line two/);
    const call = vi.mocked(fetch).mock.calls.find((c) => String(c[0]) === "/api/logs/query");
    expect(JSON.parse(String(call?.[1]?.body))).toMatchObject({
      entities: ["vm:9001"],
      window: "1h",
      limit: 500,
    });
    const link = screen.getByRole("link", { name: "Open in the Logs report" });
    expect(link.getAttribute("href")).toBe("/estate/reports/logs?entity=vm%3A9001&window=1h");
  });

  it("searches by term", async () => {
    stubApi();
    const user = userEvent.setup();
    renderStore("vm:9001");
    await screen.findByText(/store line two/);
    await user.type(screen.getByLabelText("Search logs"), "boom");
    await user.click(screen.getByRole("button", { name: "Search" }));
    await waitFor(() => {
      const bodies = vi
        .mocked(fetch)
        .mock.calls.filter((c) => String(c[0]) === "/api/logs/query")
        .map((c) => JSON.parse(String(c[1]?.body)));
      expect(bodies.some((b) => b.terms?.[0] === "boom")).toBe(true);
    });
  });
});

describe("stack Logs tab", () => {
  it("reads the store, and shows the built runtime view behind 'Live from the runtime'", async () => {
    stubApi();
    const user = userEvent.setup();
    renderAt(
      `${BASE}/logs`,
      { ...layoutData(), logStore: STORE } as ReturnType<typeof layoutData>,
      [{ path: "logs", element: <StackLogsTab /> }],
    );
    await screen.findByText(/store line two/);
    await user.click(screen.getByRole("checkbox", { name: "Live from the runtime" }));
    await screen.findByText(/runtime line two/);
    expect(screen.queryByText(/store line two/)).toBeNull();
  });

  it("without a store is the runtime view as built, with no toggle", async () => {
    stubApi();
    renderAt(`${BASE}/logs`, layoutData(), [{ path: "logs", element: <StackLogsTab /> }]);
    await screen.findByText(/runtime line two/);
    expect(screen.queryByRole("checkbox", { name: "Live from the runtime" })).toBeNull();
  });
});

describe("Settings logs row", () => {
  it("lists the adapter, language, retention and last read", async () => {
    stubApi();
    await renderSection("logs", <LogsSettings />);
    expect(screen.getByText("fake")).toBeTruthy();
    expect(screen.getByText("FakeQL")).toBeTruthy();
    expect(screen.getByText("30 days")).toBeTruthy();
  });

  it("says there is no store, and lists nothing, without one", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("no", { status: 404 })),
    );
    await renderSection("logs", <LogsSettings />);
    expect(fetch).toHaveBeenCalled();
    expect(screen.getByText("No log store is set up.")).toBeTruthy();
    expect(screen.queryByText("Query language")).toBeNull();
  });
});

describe("untrusted tools", () => {
  it("marks the log tools whose results carry log text", () => {
    for (const t of ["query_logs", "log_patterns", "query_logs_native"])
      expect(isUntrustedTool(t), t).toBe(true);
    expect(isUntrustedTool("count_logs")).toBe(false);
  });
});
