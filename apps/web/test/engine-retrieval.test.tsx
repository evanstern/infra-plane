// Spec 084: the Retrieval tab's stat row, 14-day chart with its text equivalent, most cited table,
// evaluation card (and its empty state) and "where it did not help" list.
import type { EngineRetrieval } from "@infra-plane/contracts";
import { cleanup, render, screen, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { EngineRetrievalView } from "../app/components/engines/engine-retrieval";
import { retrievalGlanceText, retrievalMetaText, sharePercent } from "../app/lib/engines";

afterEach(cleanup);

const days = Array.from({ length: 14 }, (_, i) => ({
  day: `2026-11-${String(27 + i > 30 ? 0 : 27 + i).padStart(2, "0")}`,
  citations: i,
}));

const data = (over: Partial<EngineRetrieval> = {}): EngineRetrieval => ({
  engine: "notes",
  timeZone: "Europe/Berlin",
  stats: {
    answers: 10,
    answersCiting: 4,
    citations: 6,
    stale: 2,
    gone: 1,
    timeouts: 3,
    latency: { medianMs: 120, p95Ms: 480, searches: 9 },
  },
  countingFrom: "2026-12-03T08:00:00.000Z",
  perDay: days.map((d, i) => ({
    day: `2026-12-${String(i + 1).padStart(2, "0")}`,
    citations: d.citations,
  })),
  mostCited: [
    {
      itemId: "runbook",
      title: "Backup runbook",
      version: "v3",
      citations: 4,
      check: "stale",
      answerId: "answer:1",
      conversationId: "conversation:1",
    },
    {
      itemId: "n1",
      title: "Spare disk",
      version: "v1",
      citations: 2,
      check: null,
      answerId: "answer:2",
      conversationId: "conversation:2",
    },
    {
      itemId: "old",
      title: "Old page",
      version: "v1",
      citations: 1,
      check: "gone",
      answerId: "answer:3",
      conversationId: "conversation:3",
    },
  ],
  evaluation: null,
  didNotHelp: [
    {
      answerId: "answer:9",
      conversationId: "conversation:9",
      question: "Where is the spare disk kept?",
      at: "2026-12-10T10:00:00.000Z",
      reason: "no-hit",
    },
    {
      answerId: "answer:8",
      conversationId: "conversation:8",
      question: "Slow one?",
      at: "2026-12-09T10:00:00.000Z",
      reason: "not-searched-unreachable",
    },
  ],
  ...over,
});

const view = (d: EngineRetrieval) =>
  render(
    <RouterProvider
      router={createMemoryRouter([{ path: "/", element: <EngineRetrievalView data={d} /> }])}
    />,
  );

describe("the stat row", () => {
  it("shows six figures with their counts", () => {
    const { container } = view(data());
    const stats = container.querySelector("[data-slot=retrieval-stats]") as HTMLElement;
    const figures = [...stats.querySelectorAll("[data-slot=stat]")].map((s) => [
      s.querySelector("dt")?.textContent,
      s.querySelector("dd .mono")?.textContent,
    ]);
    expect(figures).toEqual([
      ["Answers that cite it", "40%"],
      ["Citations", "6"],
      ["Stale", "2"],
      ["Gone", "1"],
      ["Timeouts", "3"],
      ["Latency", "120 ms"],
    ]);
    expect(within(stats).getByText("4 of 10 answers")).toBeTruthy();
    expect(within(stats).getByText(/p95 480 ms \(9 searches\)/)).toBeTruthy();
  });

  it("shows a dash for no answers and no answered search, not zero percent", () => {
    const { container } = view(
      data({
        stats: {
          answers: 0,
          answersCiting: 0,
          citations: 0,
          stale: 0,
          gone: 0,
          timeouts: 0,
          latency: { medianMs: null, p95Ms: null, searches: 0 },
        },
      }),
    );
    const first = container.querySelector("[data-slot=stat] dd .mono");
    expect(first?.textContent).toBe("-");
    expect(screen.getByText("no answered search in 7 days")).toBeTruthy();
  });

  it("says from when stale and gone count, or that none was checked", () => {
    view(data());
    expect(screen.getByText(/Stale and gone count from 2026-12-03/)).toBeTruthy();
    cleanup();
    view(data({ countingFrom: null }));
    expect(screen.getByText(/No citation has been checked yet/)).toBeTruthy();
    expect(retrievalMetaText("UTC", null)).toMatch(/days in UTC/);
  });
});

describe("the 14-day chart", () => {
  it("draws 14 bars and a table of day and count as its text equivalent", () => {
    const { container } = view(data());
    expect(container.querySelectorAll("[data-slot=per-day-bar]")).toHaveLength(14);
    const table = screen.getByRole("table", { name: "Citations per day", hidden: true });
    const rows = within(table).getAllByRole("row", { hidden: true });
    expect(rows).toHaveLength(15);
    expect(rows[14]?.textContent).toBe("2026-12-1413");
    expect(screen.getByRole("img", { name: /14 days, 91 in all/ })).toBeTruthy();
  });
});

describe("most cited", () => {
  it("lists title, version, count, the check and a link to the newest answer", () => {
    const { container } = view(data());
    const rows = container.querySelectorAll("[data-slot=most-cited-row]");
    expect(rows).toHaveLength(3);
    const first = rows[0] as HTMLElement;
    expect(within(first).getByText("Backup runbook")).toBeTruthy();
    expect(within(first).getByText("v3")).toBeTruthy();
    expect(first.querySelector("[data-slot=status-badge]")?.getAttribute("data-state")).toBe(
      "stale",
    );
    expect(within(first).getByRole("link").getAttribute("href")).toBe("/ask/conversation%3A1");
    expect(within(rows[1] as HTMLElement).getByText("not checked")).toBeTruthy();
    expect(within(rows[2] as HTMLElement).getByText(/gone/)).toBeTruthy();
    // stacked cells carry their labels
    expect(first.querySelector("[data-label=Citations]")?.textContent).toBe("4");
  });

  it("says so when nothing was cited", () => {
    view(data({ mostCited: [] }));
    expect(screen.getByText("No answer cited this engine in 7 days.")).toBeTruthy();
  });
});

describe("evaluation", () => {
  it("shows the empty state naming the mustCite entry to add", () => {
    view(data());
    expect(screen.getByText("notes:<item>")).toBeTruthy();
    expect(screen.getByText("IP_EVAL_SETS")).toBeTruthy();
  });

  it("shows cases, passed, precision, last run and a link to Answer quality", () => {
    const { container } = view(
      data({
        evaluation: {
          expectedCases: 3,
          cases: 2,
          passed: 1,
          citationPrecision: 0.75,
          lastRunAt: "2026-12-10T10:00:00.000Z",
          sets: ["site"],
        },
      }),
    );
    const card = container.querySelector("[data-slot=retrieval-eval]") as HTMLElement;
    expect(within(card).getByText("1 of 2")).toBeTruthy();
    expect(within(card).getByText("75.0%")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Answer quality" }).getAttribute("href")).toBe(
      "/settings",
    );
  });

  it("says a defined case has not run", () => {
    view(
      data({
        evaluation: {
          expectedCases: 1,
          cases: 0,
          passed: 0,
          citationPrecision: null,
          lastRunAt: null,
          sets: ["site"],
        },
      }),
    );
    expect(screen.getAllByText("not run yet").length).toBeGreaterThan(0);
  });
});

describe("where it did not help", () => {
  it("lists the question, the reason and a link to the answer", () => {
    const { container } = view(data());
    const rows = container.querySelectorAll("[data-slot=miss-row]");
    expect(rows).toHaveLength(2);
    expect(within(rows[0] as HTMLElement).getByText("Where is the spare disk kept?")).toBeTruthy();
    expect(within(rows[0] as HTMLElement).getByText("No hit")).toBeTruthy();
    expect(within(rows[1] as HTMLElement).getByText("Not searched: unreachable")).toBeTruthy();
    expect(
      within(rows[1] as HTMLElement)
        .getByRole("link")
        .getAttribute("href"),
    ).toBe("/ask/conversation%3A8");
  });

  it("says when there is none", () => {
    view(data({ didNotHelp: [] }));
    expect(screen.getByText("No answer in 7 days went without it.")).toBeTruthy();
  });

  it("never shows a URL or token", () => {
    const { container } = view(data());
    expect(container.textContent).not.toMatch(/https?:/);
  });
});

describe("the words", () => {
  it("rounds the share and handles no answers", () => {
    expect(sharePercent(1, 3)).toBe(33);
    expect(sharePercent(0, 0)).toBeNull();
    expect(retrievalGlanceText({ count: 0, answersCiting: 0, answers: 0 })).toBe(
      "no answers this week",
    );
  });
});
