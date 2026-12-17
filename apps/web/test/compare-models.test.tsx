// Spec 176 T006: Settings > Answer quality > Compare models over a small fake of the evals API.
import type { EvalMatrixView, EvalRunSummary, ModelList } from "@infra-plane/contracts";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CompareModels, MatrixTable } from "../app/components/settings/compare-models";
import {
  isConfigured,
  matrixCandidates,
  matrixEntryState,
  matrixMetrics,
  matrixProblem,
} from "../app/lib/evals";

vi.mock("../app/lib/models", async (orig) => ({
  ...(await orig<typeof import("../app/lib/models")>()),
  getModels: async () => (globalThis as { __models?: unknown }).__models,
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const roleView = (role: string, provider: string | null, model: string | null) => ({
  role,
  provider,
  model,
  source: provider ? "file" : null,
  version: null,
  fallback: false,
  resolved: provider !== null,
  toolCalling: null,
  probe: null,
});
const models = {
  fromFile: true,
  readOnly: false,
  localOnly: { value: false, source: "default", version: null },
  providers: [{ name: "local" }, { name: "cloud" }],
  roles: [
    roleView("answer", "local", "model-a"),
    roleView("tools", "local", "model-a"),
    roleView("judge", "cloud", "model-j"),
    roleView("embed", null, null),
  ],
  judge: { minAgreement: 0.9, minTpr: 0.9, minTnr: 0.9, check: null },
  offLan: [],
} as unknown as ModelList;
(globalThis as { __models?: unknown }).__models = models;

const summary = (id: string, over: Partial<EvalRunSummary> = {}): EvalRunSummary =>
  ({
    runId: id,
    set: "demo",
    state: "finished",
    startedAt: "2026-12-12T00:00:00.000Z",
    finishedAt: "2026-12-12T00:01:00.000Z",
    caseCount: 2,
    totals: {
      cases: 2,
      passed: 1,
      citationPrecision: 0.9,
      citationRecall: 0.5,
      abstentionAccuracy: 1,
      judgeVerifiedRate: 1,
      provenanceAccuracy: 0.75,
      citations: {
        total: 2,
        supported: 2,
        unsupported: 0,
        notVerified: 0,
        checking: 0,
        reasons: {},
      },
      answerLatency: { meanMs: 400, maxMs: 500 },
      judgeLatency: { meanMs: 250, maxMs: 300 },
    },
    taskTotals: null,
    matrixId: "m1",
    override: null,
    judgeCheck: null,
    ...over,
  }) as EvalRunSummary;

const matrix = (over: Partial<EvalMatrixView> = {}): EvalMatrixView => ({
  matrixId: "m1",
  set: "demo",
  role: "answer",
  configured: { provider: "local", model: "model-a" },
  state: "finished",
  startedAt: "2026-12-12T00:00:00.000Z",
  finishedAt: "2026-12-12T00:02:00.000Z",
  entries: [
    { provider: "local", model: "model-a", run: summary("r1") },
    { provider: "cloud", model: "model-j", run: summary("r2") },
  ],
  ...over,
});

describe("matrix helpers", () => {
  it("offers each configured model once with the roles that use it", () => {
    const c = matrixCandidates(models);
    expect(c).toHaveLength(2);
    expect(c[0]).toMatchObject({
      provider: "local",
      model: "model-a",
      usedBy: ["answer", "tools"],
    });
  });
  it("explains why a choice cannot start", () => {
    expect(matrixProblem(null, [])).toBe("Choose a set.");
    expect(matrixProblem("demo", [{ provider: "a", model: "b" }])).toBe(
      "Choose at least two models.",
    );
    const two = [
      { provider: "a", model: "b" },
      { provider: "a", model: "c" },
    ];
    expect(matrixProblem("demo", two)).toBeNull();
  });
  it("shows judge rows only for the judge role", () => {
    expect(matrixMetrics("answer").some((m) => m.id === "tpr")).toBe(false);
    expect(matrixMetrics("judge").map((m) => m.id)).toEqual(expect.arrayContaining(["tpr", "tnr"]));
  });
  it("names waiting and not-run entries and marks the configured model", () => {
    expect(matrixEntryState({ state: "running" }, null)).toBe("Waiting");
    expect(matrixEntryState({ state: "cancelled" }, null)).toBe("Not run");
    expect(matrixEntryState({ state: "running" }, summary("r", { state: "running" }))).toBe(
      "Running",
    );
    expect(isConfigured(matrix(), { provider: "local", model: "model-a" })).toBe(true);
    expect(isConfigured(matrix(), { provider: "cloud", model: "model-j" })).toBe(false);
  });
});

describe("MatrixTable", () => {
  it("puts the models side by side and marks the configured one", () => {
    render(<MatrixTable matrix={matrix()} />);
    const t = screen.getByRole("table", { name: "Comparison of demo" });
    expect(within(t).getByText("local / model-a")).toBeTruthy();
    expect(within(t).getByText("configured now")).toBeTruthy();
    expect(within(t).getAllByText("90%").length).toBe(2);
  });
  it("shows judge rates for a judge comparison", () => {
    const rate = (hits: number) => ({
      hits,
      total: 45,
      parse: 0,
      rate: hits / 45,
      low: 0.8,
      high: 0.97,
    });
    const m = matrix({
      role: "judge",
      entries: [
        {
          provider: "cloud",
          model: "model-j",
          run: summary("r2", { judgeCheck: { tpr: rate(40), tnr: rate(42), unparsed: 0 } }),
        },
        { provider: "local", model: "model-a", run: null },
      ],
      state: "running",
    });
    render(<MatrixTable matrix={m} />);
    expect(screen.getByText("88.9% (40 of 45)")).toBeTruthy();
    expect(screen.getByText("Waiting")).toBeTruthy();
  });
});

describe("CompareModels", () => {
  it("starts a comparison of the chosen models and never touches a role", async () => {
    const user = userEvent.setup();
    const calls: { method: string; path: string; body: unknown }[] = [];
    let started = false;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = String(input);
      const method = init?.method ?? "GET";
      calls.push({ method, path, body: init?.body ? JSON.parse(String(init.body)) : null });
      if (path === "/api/models") return Response.json(models);
      if (path === "/api/evals/matrices" && method === "POST") {
        started = true;
        return Response.json(matrix({ state: "running" }), { status: 202 });
      }
      if (path === "/api/evals/matrices") {
        return Response.json({ matrices: started ? [matrix()] : [] });
      }
      return new Response("no", { status: 404 });
    });
    const router = createMemoryRouter(
      [
        {
          id: "root",
          path: "/",
          loader: () => ({ csrf: "tok" }),
          element: <CompareModels sets={[{ name: "demo", description: null, caseCount: 2 }]} />,
        },
      ],
      { initialEntries: ["/"] },
    );
    render(<RouterProvider router={router} />);
    const compare = await screen.findByRole("button", { name: "Compare" });
    expect((compare as HTMLButtonElement).disabled).toBe(true);
    await user.click(screen.getByRole("checkbox", { name: /local \/ model-a/ }));
    await user.click(screen.getByRole("checkbox", { name: /cloud \/ model-j/ }));
    await waitFor(() => expect((compare as HTMLButtonElement).disabled).toBe(false));
    await user.click(compare);
    await screen.findByRole("table", { name: "Comparison of demo" });
    const post = calls.find((c) => c.method === "POST");
    expect(post?.body).toEqual({
      set: "demo",
      role: "answer",
      models: [
        { provider: "local", model: "model-a" },
        { provider: "cloud", model: "model-j" },
      ],
    });
    expect(calls.some((c) => c.path.startsWith("/api/models/roles"))).toBe(false);
  });

  it("adds a typed model on a configured provider", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
      const path = String(input);
      if (path === "/api/models") return Response.json(models);
      return Response.json({ matrices: [] });
    });
    const router = createMemoryRouter(
      [
        {
          id: "root",
          path: "/",
          loader: () => ({ csrf: "tok" }),
          element: <CompareModels sets={[{ name: "demo", description: null, caseCount: 2 }]} />,
        },
      ],
      { initialEntries: ["/"] },
    );
    render(<RouterProvider router={router} />);
    await user.type(await screen.findByLabelText("Another model"), "model-z");
    await user.click(screen.getByRole("button", { name: "Add model" }));
    expect(screen.getByRole("checkbox", { name: /local \/ model-z/ })).toBeTruthy();
  });
});
