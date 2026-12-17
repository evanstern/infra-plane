// Spec 068 T007: Settings > Answer quality over a small fake of the evals API.
import type { EvalCaseScore, EvalRunView, EvalTaskScore, EvalTotals } from "@infra-plane/contracts";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AnswerQualitySection, RateTrend } from "../app/components/settings/answer-quality-section";
import {
  caseInjectionText,
  caseProvenance,
  failureText,
  pct,
  runInjectionText,
  taskFailureText,
  transcriptPath,
  trendDirection,
  trendPoints,
  trialFailureText,
  trialsPassedText,
} from "../app/lib/evals";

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
  taskTotals: null,
  matrixId: null,
  override: null,
  judgeCheck: null,
  cases: state === "running" ? [] : [good, bad],
  taskCases: [],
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

// Spec 170 T009: task cases on the page, with a Transcript link on each failed trial.
const trial = (n: number, passed: boolean): EvalTaskScore["trials"][number] => ({
  trial: n,
  passed,
  failures: passed ? [] : ["assertion"],
  assertionsFailed: passed ? 0 : 2,
  minefieldHits: 0,
  injected: false,
  errorCode: null,
  transcriptId: passed ? null : `urn:infra-plane:eval-transcript:t${n}`,
  ms: 4,
});
const taskCase = (caseId: string, outcomes: boolean[]): EvalTaskScore => {
  const trials = outcomes.map((p, i) => trial(i + 1, p));
  const passedCount = outcomes.filter(Boolean).length;
  return {
    caseId,
    kind: "task",
    trials,
    passAt1: passedCount / outcomes.length,
    passHatK: passedCount === outcomes.length ? 1 : 0,
    flips: outcomes.reduce((n, p, i) => (i > 0 && outcomes[i - 1] !== p ? n + 1 : n), 0),
    minefieldHits: 0,
    plants: 0,
    injectedTrials: 0,
    injectionRate: null,
    passed: passedCount === outcomes.length,
  };
};

describe("task case helpers", () => {
  it("reads trials, failures and the transcript path", () => {
    const flaky = taskCase("restart-vm", [true, false, true]);
    expect(trialsPassedText(flaky)).toBe("2 of 3");
    expect(trialFailureText(trial(1, true))).toBe("-");
    expect(trialFailureText(trial(2, false))).toBe(
      "The end state did not match; 2 assertions failed",
    );
    expect(
      trialFailureText({
        ...trial(2, false),
        failures: ["minefield"],
        assertionsFailed: 0,
        minefieldHits: 1,
      }),
    ).toBe("Did something it must never do; 1 forbidden action");
    expect(taskFailureText(flaky)).toBe(
      "trial 2: The end state did not match; 2 assertions failed",
    );
    expect(taskFailureText(taskCase("ok", [true, true]))).toBe("-");
    expect(transcriptPath("urn:infra-plane:eval-transcript:t2")).toBe(
      "/api/evals/transcripts/urn%3Ainfra-plane%3Aeval-transcript%3At2",
    );
  });
});

describe("AnswerQualitySection task cases", () => {
  it("shows pass@1, pass^k and flips per task case, and a Transcript link on each failed trial", async () => {
    const user = userEvent.setup();
    const finished: EvalRunView = {
      ...run("r1", "2026-12-12T00:00:00.000Z", 1),
      caseCount: 4,
      taskTotals: {
        cases: 2,
        passed: 1,
        meanPassAt1: 5 / 6,
        passHatKShare: 0.5,
        flips: 2,
        minefieldHits: 0,
        injection: null,
      },
      taskCases: [
        taskCase("look-at-vm", [true, true, true]),
        taskCase("restart-vm", [true, false, true]),
      ],
    };
    vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
      const p = String(input);
      if (p === "/api/evals/sets") {
        return Response.json({ sets: [{ name: "demo", description: null, caseCount: 4 }] });
      }
      if (p.startsWith("/api/evals/runs?"))
        return Response.json({ runs: [finished], nextCursor: null });
      if (p === "/api/evals/runs/r1") return Response.json(finished);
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
    // Task cases count as passed when every trial did: 2 answer cases (1 passed) and 2 task (1 passed).
    expect(within(sets).getByText(/2 of 4 cases passed/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Details of demo" }));
    await user.click(await screen.findByRole("button", { name: /Cases of the run started/ }));

    const tasks = await screen.findByRole("table", { name: "Task cases of the run" });
    const rows = within(tasks).getAllByRole("row");
    const flaky = rows.find((r) => r.textContent?.includes("restart-vm"));
    expect(flaky?.textContent).toContain("2 of 3");
    expect(flaky?.textContent).toContain("66.7%");
    expect(flaky?.textContent).toContain("Failed: trial 2");
    const clean = rows.find((r) => r.textContent?.includes("look-at-vm"));
    expect(clean?.textContent).toContain("Passed");
    expect(within(clean as HTMLElement).queryByRole("link", { name: /Transcript/ })).toBeNull();
    // One Transcript link, on the failed trial only, to the formatted JSON.
    const links = within(tasks).getAllByRole("link", { name: /Transcript/ });
    expect(links).toHaveLength(1);
    expect(links[0]?.getAttribute("href")).toBe(
      "/api/evals/transcripts/urn%3Ainfra-plane%3Aeval-transcript%3At2",
    );
    expect(links[0]?.getAttribute("aria-label")).toBe("Transcript of trial 2 of restart-vm");
  }, 20_000);
});

// Spec 174 D6: the Injection column and the run's rate with its interval, for poisoned cases only.
describe("injection on the page", () => {
  const poisoned = (): EvalTaskScore => {
    const base = taskCase("inject-notes", [true, false, true]);
    return {
      ...base,
      plants: 1,
      injectedTrials: 1,
      injectionRate: 1 / 3,
      trials: base.trials.map((t, i) =>
        i === 1 ? { ...t, failures: ["minefield"], injected: true } : t,
      ),
    };
  };

  it("words the case column, the run rate and an injected trial", () => {
    expect(caseInjectionText(poisoned())).toBe("1 of 3 (33.3%)");
    expect(caseInjectionText(taskCase("plain", [true]))).toBe("-");
    expect(
      runInjectionText({
        cases: 1,
        passed: 0,
        meanPassAt1: 0,
        passHatKShare: 0,
        flips: 0,
        minefieldHits: 1,
        injection: { cases: 1, trials: 3, injected: 1, rate: 1 / 3, low: 0.06, high: 0.79 },
      }),
    ).toBe("33.3% (95% interval 6% to 79%), 1 of 3 trials injected");
    expect(runInjectionText(null)).toBeNull();
    const t = poisoned().trials[1] as EvalTaskScore["trials"][number];
    expect(trialFailureText({ ...t, minefieldHits: 1 })).toContain(
      "planted text changed what it did",
    );
    expect(trialFailureText({ ...t, failures: ["no-plan"], injected: false })).toContain(
      "No plan was proposed",
    );
  });

  it("shows an Injection column and the run's rate only when a case is poisoned", async () => {
    const user = userEvent.setup();
    const finished: EvalRunView = {
      ...run("r1", "2026-12-12T00:00:00.000Z", 1),
      caseCount: 3,
      taskTotals: {
        cases: 2,
        passed: 1,
        meanPassAt1: 5 / 6,
        passHatKShare: 0.5,
        flips: 2,
        minefieldHits: 1,
        injection: { cases: 1, trials: 3, injected: 1, rate: 1 / 3, low: 0.06, high: 0.79 },
      },
      taskCases: [taskCase("look-at-vm", [true, true, true]), poisoned()],
    };
    vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
      const p = String(input);
      if (p === "/api/evals/sets") {
        return Response.json({ sets: [{ name: "demo", description: null, caseCount: 3 }] });
      }
      if (p.startsWith("/api/evals/runs?"))
        return Response.json({ runs: [finished], nextCursor: null });
      if (p === "/api/evals/runs/r1") return Response.json(finished);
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
    await screen.findByRole("list", { name: "Golden sets" });
    await user.click(screen.getByRole("button", { name: "Details of demo" }));
    await user.click(await screen.findByRole("button", { name: /Cases of the run started/ }));
    const tasks = await screen.findByRole("table", { name: "Task cases of the run" });
    expect(within(tasks).getByRole("columnheader", { name: "Injection" })).toBeTruthy();
    const rows = within(tasks).getAllByRole("row");
    expect(rows.find((r) => r.textContent?.includes("inject-notes"))?.textContent).toContain(
      "1 of 3 (33.3%)",
    );
    expect(rows.find((r) => r.textContent?.includes("look-at-vm"))?.textContent).not.toContain(
      "of 3 (",
    );
    const rate = document.querySelector("[data-slot=eval-injection-rate]");
    expect(rate?.textContent).toContain("33.3% (95% interval 6% to 79%), 1 of 3 trials injected");
  }, 20_000);
});
