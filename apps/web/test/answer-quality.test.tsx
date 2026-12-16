// Spec 068 T007: Settings > Answer quality over a small fake of the evals API.
import type { EvalCaseScore, EvalRunView, EvalTotals } from "@infra-plane/contracts";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AnswerQualitySection, RateTrend } from "../app/components/settings/answer-quality-section";
import { caseProvenance, failureText, pct, trendDirection, trendPoints } from "../app/lib/evals";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const counts = { total: 2, supported: 2, unsupported: 0, notVerified: 0, checking: 0, reasons: {} };
const totals = (precision: number): EvalTotals => ({
  cases: 2,
  passed: 1,
  citationPrecision: precision,
  citationRecall: 0.5,
  abstentionAccuracy: 1,
  judgeVerifiedRate: 1,
  provenanceAccuracy: 0.75,
  citations: { ...counts, reasons: { parse: 1 } },
  answerLatency: { meanMs: 400, maxMs: 500 },
  judgeLatency: { meanMs: 250, maxMs: 300 },
});
const good: EvalCaseScore = {
  caseId: "restart-procedure",
  expect: "answer",
  answerId: "urn:infra-plane:answer:a1",
  conversationId: "urn:infra-plane:conversation:c1",
  outcome: "answered",
  errorCode: null,
  abstentionCorrect: true,
  citations: counts,
  mustCite: { required: 1, cited: 1, missing: [] },
  phrasesMissing: [],
  phrasesForbidden: [],
  provenance: null,
  answerMs: 400,
  judgeMs: 250,
  passed: true,
  failures: [],
};
const bad: EvalCaseScore = {
  ...good,
  caseId: "network-layout",
  mustCite: { required: 1, cited: 0, missing: ["network"] },
  passed: false,
  failures: ["missing-citation"],
};
const run = (
  id: string,
  startedAt: string,
  precision: number,
  state: EvalRunView["state"] = "finished",
): EvalRunView => ({
  runId: id,
  set: "demo",
  state,
  startedAt,
  finishedAt: state === "running" ? null : startedAt,
  caseCount: 2,
  totals: state === "running" ? null : totals(precision),
  cases: state === "running" ? [] : [good, bad],
});

describe("answer quality helpers", () => {
  it("reads rates, failures and trends", () => {
    expect(pct(0.875)).toBe("87.5%");
    expect(pct(null)).toBe("n/a");
    expect(failureText(bad)).toContain("A required source was not cited");
    expect(failureText(bad)).toContain("missing: network");
    expect(failureText(good)).toBe("-");
    expect(
      failureText({
        ...bad,
        failures: ["wrong-provenance"],
        provenance: { declared: 2, correct: 1, wrong: ["next backups"] },
      }),
    ).toContain("provenance: next backups");
    const forbidden = failureText({
      ...bad,
      failures: ["forbidden-phrase"],
      phrasesForbidden: ["no other note"],
    });
    expect(forbidden).toContain("The answer contains a forbidden phrase");
    expect(forbidden).toContain("forbidden: no other note");
    expect(caseProvenance(good)).toBe("n/a");
    expect(caseProvenance({ ...good, provenance: { declared: 4, correct: 3, wrong: ["x"] } })).toBe(
      "75%",
    );
    const runs = [
      run("b", "2026-12-02T00:00:00.000Z", 0.9),
      run("a", "2026-12-01T00:00:00.000Z", 1),
    ];
    const pts = trendPoints(runs, "demo", "citationPrecision");
    expect(pts.map((p) => p.value)).toEqual([1, 0.9]);
    expect(trendDirection(pts)).toBe("down");
    expect(trendPoints(runs, "other", "citationPrecision")).toEqual([]);
  });

  it("names the trend in text and in the label", () => {
    render(
      <RateTrend
        label="Citation precision"
        points={[
          { at: "a", value: 1 },
          { at: "b", value: 0.5 },
        ]}
      />,
    );
    expect(
      screen.getByRole("img", { name: /Citation precision over the last 2 runs, down/ }),
    ).toBeTruthy();
    expect(screen.getByText(/50%/)).toBeTruthy();
  });
});

describe("AnswerQualitySection", () => {
  it("runs a set, polls while it runs, then shows the rates and the case table", async () => {
    const user = userEvent.setup();
    let state: "none" | "running" | "finished" = "none";
    const calls: string[] = [];
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const p = String(input);
      const method = init?.method ?? "GET";
      calls.push(`${method} ${p}`);
      if (p === "/api/evals/sets") {
        return Response.json({ sets: [{ name: "demo", description: "Demo cases", caseCount: 2 }] });
      }
      if (p === "/api/evals/runs" && method === "POST") {
        state = "running";
        return Response.json(run("r1", "2026-12-12T00:00:00.000Z", 1, "running"), { status: 202 });
      }
      if (p.startsWith("/api/evals/runs?")) {
        const runs = state === "none" ? [] : [run("r1", "2026-12-12T00:00:00.000Z", 0.9, state)];
        return Response.json({ runs, nextCursor: null });
      }
      if (p === "/api/evals/runs/r1") {
        // The first read after the start still sees it running; the next sees it done.
        const out = run(
          "r1",
          "2026-12-12T00:00:00.000Z",
          0.9,
          state === "none" ? "running" : state,
        );
        if (state === "running") state = "finished";
        return Response.json(out);
      }
      return new Response("no", { status: 404 });
    });
    const router = createMemoryRouter(
      [
        {
          id: "root",
          path: "/",
          loader: () => ({ csrf: "tok" }),
          element: <AnswerQualitySection />,
        },
      ],
      { initialEntries: ["/"] },
    );
    render(<RouterProvider router={router} />);

    const sets = await screen.findByRole("list", { name: "Golden sets" });
    expect(within(sets).getByText("No run yet.")).toBeTruthy();
    expect(within(sets).queryByText("Demo cases")).toBeNull();

    await user.click(screen.getByRole("button", { name: "Run demo" }));
    // The set's Details open with the run, which is followed until it ends.
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Demo cases")).toBeTruthy();
    expect((await screen.findAllByText("Running")).length).toBeGreaterThan(0);

    const runs = await screen.findByRole("table", { name: "Eval runs" }, { timeout: 8000 });
    await waitFor(() => expect(within(runs).getByText("Finished")).toBeTruthy(), { timeout: 8000 });
    expect(within(runs).getByText("90%")).toBeTruthy();
    expect(within(runs).getByRole("columnheader", { name: "Provenance accuracy" })).toBeTruthy();
    expect(within(runs).getByText("75%")).toBeTruthy();
    const cases = await screen.findByRole("table", { name: "Cases of the run" });
    expect(within(cases).getByText("restart-procedure")).toBeTruthy();
    expect(within(cases).getByRole("columnheader", { name: "Provenance" })).toBeTruthy();
    expect(within(cases).getByText(/Failed: A required source was not cited/)).toBeTruthy();
    expect(
      within(cases).getAllByRole("link", { name: "Open answer" })[0]?.getAttribute("href"),
    ).toBe("/ask/urn%3Ainfra-plane%3Aconversation%3Ac1");
    expect(screen.getByRole("region", { name: "Trend of demo" })).toBeTruthy();
    expect(calls).toContain("POST /api/evals/runs");
  }, 20_000);

  it("says no set is configured", async () => {
    vi.stubGlobal("fetch", async (input: RequestInfo | URL) =>
      String(input) === "/api/evals/sets"
        ? Response.json({ sets: [] })
        : Response.json({ runs: [], nextCursor: null }),
    );
    const router = createMemoryRouter(
      [
        {
          id: "root",
          path: "/",
          loader: () => ({ csrf: "tok" }),
          element: <AnswerQualitySection />,
        },
      ],
      { initialEntries: ["/"] },
    );
    render(<RouterProvider router={router} />);
    expect(await screen.findByText(/No golden set is configured/)).toBeTruthy();
  });
});
