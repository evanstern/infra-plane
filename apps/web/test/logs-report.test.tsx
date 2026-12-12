// Spec 061 T013: the Logs report. The API is a stubbed fetch; the query lives in the address.
import type { LogStoreView } from "@infra-plane/contracts";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LogsReport } from "../app/components/logs/logs-report";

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
  lastRead: null,
  error: null,
};

const line = (n: number, over: object = {}) => ({
  at: `2026-12-12T01:00:0${n}.000Z`,
  entity: "stack:docker-example-01/shop",
  labels: { host: "docker-example-01" },
  level: "error",
  text: `error: payment gateway timeout ${n}`,
  ...over,
});

const page = (lines: object[] = [line(2), line(1)]) => ({
  lines,
  more: false,
  native: { language: "FakeQL", text: '{host="docker-example-01"} |= "error"' },
  readAt: "2026-12-12T02:00:00.000Z",
  retentionDays: 30,
});

const counts = {
  stepSec: 300,
  buckets: [
    { at: "2026-12-12T00:00:00.000Z", count: 4 },
    { at: "2026-12-12T00:05:00.000Z", count: 7 },
  ],
  native: null,
  readAt: "2026-12-12T02:00:00.000Z",
};

interface Stub {
  [path: string]: (body: unknown) => Response | Promise<Response>;
}
const calls: { path: string; body: unknown }[] = [];
const stub = (routes: Stub) =>
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = String(input);
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ path, body });
      const h = routes[path.split("?")[0] as string];
      return h ? h(body) : new Response("no", { status: 404 });
    }),
  );
const ok = (v: unknown) => () => Response.json(v);
const fail = (status: number, code: string, message: string) => () =>
  Response.json({ error: { code, message } }, { status });

beforeEach(() => {
  calls.length = 0;
});

function renderReport(search = "", store: LogStoreView = STORE) {
  const router = createMemoryRouter(
    [
      {
        id: "root",
        path: "/",
        loader: () => ({ csrf: "tok-1" }),
        children: [
          {
            path: "estate/reports/logs",
            element: <LogsReport store={store} suggestions={["stack:docker-example-01/shop"]} />,
          },
        ],
      },
    ],
    { initialEntries: [`/estate/reports/logs${search}`] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

const queryCalls = () => calls.filter((c) => c.path === "/api/logs/query");

describe("Logs report", () => {
  it("runs the address's query and shows the lines, the chart and the native query", async () => {
    stub({ "/api/logs/query": ok(page()), "/api/logs/count": ok(counts) });
    renderReport("?entity=stack%3Adocker-example-01%2Fshop&term=error&window=24h");
    await screen.findByText(/payment gateway timeout 2/);
    expect(queryCalls()[0]?.body).toMatchObject({
      entities: ["stack:docker-example-01/shop"],
      terms: ["error"],
      window: "24h",
      limit: 500,
    });
    expect((screen.getByLabelText("Entities") as HTMLInputElement).value).toBe(
      "stack:docker-example-01/shop",
    );
    expect(screen.getByRole("region", { name: "Lines over time" })).toBeTruthy();
    const native = screen.getByLabelText(/FakeQL query/) as HTMLTextAreaElement;
    expect(native.readOnly).toBe(true);
    expect(native.value).toContain('|= "error"');
  });

  it("drafts a question into the fields without running anything until Run", async () => {
    const user = userEvent.setup();
    stub({
      "/api/logs/query": ok(page()),
      "/api/logs/count": ok(counts),
      "/api/logs/draft": ok({
        question: "q",
        kind: "logs",
        query: { entities: ["stack:docker-example-01/shop"], terms: ["error"], window: "1h" },
        unplaced: [],
        reading: "Lines with error from the shop stack in the last hour.",
        metric: null,
      }),
    });
    const router = renderReport();
    await screen.findByText(/payment gateway timeout 2/);
    const before = queryCalls().length;
    await user.type(screen.getByLabelText("Ask in words"), "errors from the shop stack");
    await user.click(screen.getByRole("button", { name: "Draft" }));
    await screen.findByTestId("draft-reading");
    expect((screen.getByLabelText("Terms (all must match)") as HTMLInputElement).value).toBe(
      "error",
    );
    expect(queryCalls().length).toBe(before);
    expect(router.state.location.search).toBe("");

    await user.click(screen.getByRole("button", { name: "Run" }));
    await waitFor(() => expect(queryCalls().length).toBe(before + 1));
    expect(queryCalls().at(-1)?.body).toMatchObject({
      entities: ["stack:docker-example-01/shop"],
      terms: ["error"],
      window: "1h",
    });
    expect(router.state.location.search).toContain("term=error");
  });

  it("says the lines are from the previous query after a Draft, until Run", async () => {
    const user = userEvent.setup();
    stub({
      "/api/logs/query": ok(page()),
      "/api/logs/count": ok(counts),
      "/api/logs/draft": ok({
        question: "q",
        kind: "logs",
        query: { terms: ["error"], window: "1h" },
        unplaced: [],
        reading: "Lines with error in the last hour.",
        metric: null,
      }),
    });
    renderReport("?window=24h");
    await screen.findByText(/payment gateway timeout 2/);
    expect(screen.queryByTestId("stale-results")).toBeNull();
    await user.type(screen.getByLabelText("Ask in words"), "errors");
    await user.click(screen.getByRole("button", { name: "Draft" }));
    expect((await screen.findByTestId("stale-results")).textContent).toMatch(/previous query/);
    expect((screen.getByLabelText("Time window") as HTMLSelectElement).value).toBe("1h");
    const before = queryCalls().length;
    await user.click(screen.getByRole("button", { name: "Run" }));
    await waitFor(() => expect(queryCalls().length).toBe(before + 1));
    expect(queryCalls().at(-1)?.body).toMatchObject({ window: "1h" });
    expect(screen.queryByTestId("stale-results")).toBeNull();
  });

  it("flags an entity it cannot place and keeps Run off until it is fixed", async () => {
    const user = userEvent.setup();
    stub({
      "/api/logs/query": ok(page()),
      "/api/logs/count": ok(counts),
      "/api/logs/draft": ok({
        question: "q",
        kind: "logs",
        query: { entities: ["service:nowhere"], terms: [] },
        unplaced: ["service:nowhere"],
        reading: "Lines from nowhere.",
        metric: null,
      }),
    });
    renderReport();
    await screen.findByText(/payment gateway timeout 2/);
    await user.type(screen.getByLabelText("Ask in words"), "nowhere");
    await user.click(screen.getByRole("button", { name: "Draft" }));
    await screen.findByText(/Cannot place service:nowhere/);
    expect((screen.getByRole("button", { name: "Run" }) as HTMLButtonElement).disabled).toBe(true);
    const entities = screen.getByLabelText("Entities");
    await user.clear(entities);
    await user.type(entities, "vm:9001");
    expect((screen.getByRole("button", { name: "Run" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("says so when the model is unavailable and leaves the fields editable", async () => {
    const user = userEvent.setup();
    stub({
      "/api/logs/query": ok(page()),
      "/api/logs/count": ok(counts),
      "/api/logs/draft": fail(502, "logs.draft_failed", "The language model could not be reached."),
    });
    renderReport("?term=error");
    await screen.findByText(/payment gateway timeout 2/);
    await user.type(screen.getByLabelText("Ask in words"), "anything");
    await user.click(screen.getByRole("button", { name: "Draft" }));
    await screen.findByText(/The language model could not be reached/);
    expect((screen.getByLabelText("Terms (all must match)") as HTMLInputElement).value).toBe(
      "error",
    );
  });

  it("points a CPU question at the entity's Health tab", async () => {
    const user = userEvent.setup();
    stub({
      "/api/logs/query": ok(page()),
      "/api/logs/count": ok(counts),
      "/api/logs/draft": ok({
        question: "q",
        kind: "metric",
        query: {},
        unplaced: [],
        reading: "The cpu of vm:9001.",
        metric: { entity: "vm:9001", metric: "cpu" },
      }),
    });
    renderReport();
    await screen.findByText(/payment gateway timeout 2/);
    await user.type(screen.getByLabelText("Ask in words"), "cpu of 9001");
    await user.click(screen.getByRole("button", { name: "Draft" }));
    const link = await screen.findByRole("link", { name: /Health tab of vm:9001/ });
    expect(link.getAttribute("href")).toBe("/estate/vms/9001/health");
  });

  it("edits as the store's language and runs the native text", async () => {
    const user = userEvent.setup();
    stub({
      "/api/logs/query": ok(page()),
      "/api/logs/count": ok(counts),
      "/api/logs/native": ok(page([line(3)])),
    });
    renderReport();
    await screen.findByText(/payment gateway timeout 2/);
    await user.click(screen.getByRole("button", { name: "Edit as FakeQL" }));
    const box = screen.getByLabelText(/FakeQL query/) as HTMLTextAreaElement;
    expect(box.readOnly).toBe(false);
    await user.click(screen.getByRole("button", { name: "Run" }));
    await screen.findByText(/payment gateway timeout 3/);
    const native = calls.find((c) => c.path === "/api/logs/native");
    expect((native?.body as { text: string } | undefined)?.text).toContain('|= "error"');
  });

  it("offers no native editing when the store has none", async () => {
    stub({ "/api/logs/query": ok(page()), "/api/logs/count": ok(counts) });
    renderReport("", { ...STORE, nativeQuery: false });
    await screen.findByText(/payment gateway timeout 2/);
    expect(screen.queryByRole("button", { name: /Edit as/ })).toBeNull();
  });

  it("names an unreachable store and shows no lines", async () => {
    stub({
      "/api/logs/query": fail(
        503,
        "unreachable",
        'The log store "demo-logs" could not be reached.',
      ),
      "/api/logs/count": fail(
        503,
        "unreachable",
        'The log store "demo-logs" could not be reached.',
      ),
    });
    renderReport();
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("demo-logs");
    expect(screen.queryByText(/payment gateway/)).toBeNull();
  });

  it("lists new and rising patterns on the New since yesterday tab, each with a query link", async () => {
    const user = userEvent.setup();
    stub({
      "/api/logs/query": ok(page()),
      "/api/logs/count": ok(counts),
      "/api/logs/new-since": ok({
        patterns: [
          {
            template: "connection refused to <ip>:<n>",
            count: 40,
            previousCount: 0,
            firstSeen: "2026-12-12T01:00:00.000Z",
            example: "connection refused to 10.0.0.3:5432",
            entity: "stack:docker-example-01/shop",
            change: "new",
            factor: null,
          },
          {
            template: "cache miss for key <n>",
            count: 80,
            previousCount: 5,
            firstSeen: "2026-12-11T05:00:00.000Z",
            example: "cache miss for key 12",
            entity: null,
            change: "rising",
            factor: 16,
          },
        ],
        scanned: 1200,
        sampled: false,
        hours: 24,
        readAt: "2026-12-12T02:00:00.000Z",
      }),
    });
    const router = renderReport();
    await user.click(await screen.findByRole("tab", { name: "New since yesterday" }));
    const section = await screen.findByRole("region", { name: "New since yesterday" });
    expect(within(section).getByText("connection refused to <ip>:<n>")).toBeTruthy();
    expect(within(section).getByText(/Rising x16/)).toBeTruthy();
    const links = within(section).getAllByRole("link", { name: "Query this pattern" });
    expect(links[0]?.getAttribute("href")).toContain("term=connection+refused+to");
    expect(router.state.location.search).toContain("view=new");
  });
});
