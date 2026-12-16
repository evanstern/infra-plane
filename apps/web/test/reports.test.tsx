// Spec 054 T006: the Reports section, the report page with its citation chips and fact links, and
// the suggested weekly schedule, over a small fake of the reports and schedules APIs.
import type { AgentReportView } from "@infra-plane/contracts";
import { TimelineRow } from "@infra-plane/ui/components/ds/timeline-row";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, MemoryRouter, RouterProvider, useLoaderData } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { countsText, periodText } from "../app/lib/reports";
import * as AgentsRoute from "../app/routes/agents";
import * as ReportRoute from "../app/routes/agents.reports.$id";

afterEach(cleanup);

const actor = { kind: "system" } as const;

const REPORT: AgentReportView = {
  id: "urn:infra-plane:agent-report:r1",
  kind: "weekly-digest",
  schemaVersion: 1,
  period: {
    start: "2026-12-04T07:00:00.000Z",
    end: "2026-12-11T07:00:00.000Z",
    timeZone: "UTC",
  },
  sections: [
    {
      id: "changed",
      title: "Changed",
      facts: [
        {
          handle: "S1",
          sourceId: "timeline:1",
          text: "Plan applied to vm-example-01",
          at: "2026-12-05T10:00:00.000Z",
          entity: "vm:9001",
          link: "/plans/plan-example-1",
        },
      ],
      omitted: 3,
      moreLink: "/timeline",
      overview: [{ text: "One plan was applied.", citations: ["S1"] }],
    },
    { id: "failed", title: "Failed", facts: [], omitted: 0, moreLink: null, overview: [] },
  ],
  model: null,
  note: "Overviews were skipped: no model is configured.",
  createdBy: actor as never,
  createdAt: "2026-12-11T07:00:05.000Z",
  version: 1,
};

const SUMMARY = {
  id: REPORT.id,
  kind: REPORT.kind,
  period: REPORT.period,
  counts: [
    { id: "changed", total: 4 },
    { id: "failed", total: 0 },
  ],
  headline: "Changed vm-example-01: memory raised to 8 GB" as string | null,
  model: null,
  note: REPORT.note,
  createdAt: REPORT.createdAt,
};

function withLoaderData(Page: unknown): React.ComponentType {
  const Component = Page as React.ComponentType<{ loaderData: unknown }>;
  return function Wrapped() {
    return <Component loaderData={useLoaderData()} />;
  };
}

interface Fake {
  calls: { method: string; path: string; body: unknown }[];
  reports: (typeof SUMMARY)[];
  schedules: unknown[];
}

function mount(path: string, over: Partial<Fake> = {}) {
  const fake: Fake = { calls: [], reports: [SUMMARY], schedules: [], ...over };
  const json = (b: unknown, status = 200) => Response.json(b, { status });
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const p = String(input);
    const method = init?.method ?? "GET";
    fake.calls.push({
      method,
      path: p,
      body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
    });
    if (p === "/api/agents/runs") return json({ runs: [], nextCursor: null });
    if (p === "/api/agents/runtimes") return json({ runtimes: [], kinds: [] });
    if (p === "/api/schedules" && method === "GET") {
      return json({
        schedules: fake.schedules,
        jobKinds: [{ id: "digest.weekly", title: "Write weekly digest", effect: "record" }],
      });
    }
    if (p === "/api/schedules" && method === "POST") {
      const b = fake.calls.at(-1)?.body as Record<string, unknown>;
      fake.schedules.push({
        id: "schedule:new",
        title: b.title,
        jobKind: b.jobKind,
        input: {},
        cadence: b.cadence,
        cadenceText: "Weekly on Monday at 07:00",
        enabled: true,
        nextRunAt: "2026-12-14T07:00:00.000Z",
        lastRunId: null,
        lastRun: null,
        createdBy: { kind: "operator", subject: "sub-example", issuer: "idp.example.internal" },
        createdAt: REPORT.createdAt,
        updatedAt: REPORT.createdAt,
        version: 1,
      });
      return json(fake.schedules.at(-1), 201);
    }
    if (p === "/api/agents/reports" && method === "GET") {
      return json({ reports: fake.reports, nextCursor: null });
    }
    if (p === "/api/agents/reports" && method === "POST") {
      fake.reports = [SUMMARY, ...fake.reports];
      return json(REPORT, 201);
    }
    if (p === `/api/agents/reports/${encodeURIComponent(REPORT.id)}`) return json(REPORT);
    return new Response("no", { status: 404 });
  });
  const router = createMemoryRouter(
    [
      {
        id: "root",
        path: "/",
        loader: () => ({ csrf: "tok-1" }),
        children: [
          {
            path: "agents",
            Component: withLoaderData(AgentsRoute.default),
            loader: AgentsRoute.clientLoader,
          },
          {
            path: "agents/reports/:id",
            Component: withLoaderData(ReportRoute.default),
            loader: ReportRoute.clientLoader as never,
          },
        ],
      },
    ],
    { initialEntries: [path] },
  );
  render(<RouterProvider router={router} />);
  return { router, fake };
}

beforeEach(() => vi.unstubAllGlobals());

describe("report helpers", () => {
  it("writes the period in its own zone and the counts in section order", () => {
    expect(periodText(REPORT.period)).toBe("2026-12-04 07:00 to 2026-12-11 07:00 (UTC)");
    expect(countsText(SUMMARY.counts)).toBe("Changed 4 · Failed 0");
  });
});

describe("Reports section", () => {
  it("lists digests as one line each: period, what it found, a link and when it was written", async () => {
    mount("/agents#reports");
    const list = await screen.findByRole("list", { name: "Reports" });
    const row = within(list).getAllByRole("listitem")[0] as HTMLElement;
    expect(within(row).getByText("Changed vm-example-01: memory raised to 8 GB")).toBeTruthy();
    expect(within(row).queryByText("Changed 4 · Failed 0")).toBeNull();
    expect(within(row).getByText(/2026-12-04 07:00 to 2026-12-11 07:00/)).toBeTruthy();
    expect(within(row).getByRole("link", { name: "Weekly digest" }).getAttribute("href")).toBe(
      `/agents/reports/${encodeURIComponent(REPORT.id)}`,
    );
    expect(row.querySelector("[data-slot=report-headline]")).toBeTruthy();
  });

  it("says when a report found nothing", async () => {
    mount("/agents#reports", { reports: [{ ...SUMMARY, headline: null }] });
    expect(await screen.findByText("Nothing found")).toBeTruthy();
  });

  it("has an empty state", async () => {
    mount("/agents#reports", { reports: [] });
    expect(await screen.findByText("No reports yet.")).toBeTruthy();
  });

  it("writes now and opens the new report", async () => {
    const { router, fake } = mount("/agents#reports");
    await userEvent.click(await screen.findByRole("button", { name: "Write now" }));
    await waitFor(() =>
      expect(router.state.location.pathname).toBe(
        `/agents/reports/${encodeURIComponent(REPORT.id)}`,
      ),
    );
    expect(fake.calls.some((c) => c.method === "POST" && c.path === "/api/agents/reports")).toBe(
      true,
    );
    expect(await screen.findByRole("heading", { level: 1, name: "Weekly digest" })).toBeTruthy();
  });

  it("suggests the weekly schedule until one exists, and adds it with one click", async () => {
    const { fake } = mount("/agents#schedules");
    expect(await screen.findByText("Weekly digest — Mondays 07:00")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(screen.queryByText("Weekly digest — Mondays 07:00")).toBeNull());
    expect(
      fake.calls.find((c) => c.method === "POST" && c.path === "/api/schedules")?.body,
    ).toEqual({
      title: "Weekly digest",
      jobKind: "digest.weekly",
      cadence: { kind: "weekly", day: "mon", at: "07:00" },
    });
  });
});

describe("Report page", () => {
  it("shows sections, period, note, omitted count, fact links and highlights a cited fact", async () => {
    mount(`/agents/reports/${encodeURIComponent(REPORT.id)}`);
    expect(await screen.findByRole("heading", { level: 2, name: /^Changed/ })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2, name: /^Failed/ })).toBeTruthy();
    expect(screen.getByText("2026-12-04 07:00 to 2026-12-11 07:00 (UTC)")).toBeTruthy();
    expect(screen.getByText(/no model is configured/)).toBeTruthy();
    expect(screen.getByText(/and 3 more/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "See them at the source" }).getAttribute("href")).toBe(
      "/timeline",
    );
    expect(
      screen.getByRole("link", { name: "Plan applied to vm-example-01" }).getAttribute("href"),
    ).toBe("/plans/plan-example-1");
    const fact = document.getElementById("fact-changed-S1") as HTMLElement;
    expect(fact.getAttribute("data-highlighted")).toBeNull();
    const chip = screen.getByRole("button", { name: /S1/ });
    await userEvent.click(chip);
    await waitFor(() => expect(fact.getAttribute("data-highlighted")).toBe("true"));
    // The click opens the modal popover, which sets pointer-events: none on the body, and leaves
    // the pointer over the chip with the hover card's open timer (150 ms default openDelay) pending.
    // Close the popover and wait for the body to be interactive again, then move the pointer off:
    // that clears the open timer and starts the close timer (100 ms default closeDelay). Neither
    // timer is observable in the DOM, so flush the close delay before the test ends; otherwise it
    // fires after the jsdom teardown.
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(document.body.style.pointerEvents).not.toBe("none"));
    await userEvent.unhover(chip);
    await new Promise((resolve) => setTimeout(resolve, 100));
  });
});

describe("Timeline row", () => {
  it("shows a written report with its icon label and a link to the report", () => {
    render(
      <MemoryRouter>
        <ul>
          <TimelineRow
            event={{
              id: "report:r1",
              at: REPORT.createdAt,
              kind: "report.written",
              actor: { kind: "system" },
              via: null,
              summary: "Weekly digest written",
              entity: null,
              outcome: "ok",
              link: `/agents/reports/${encodeURIComponent(REPORT.id)}`,
              source: "reports",
            }}
          />
        </ul>
      </MemoryRouter>,
    );
    expect(screen.getByText("Report written")).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Open: Weekly digest written" }).getAttribute("href"),
    ).toBe(`/agents/reports/${encodeURIComponent(REPORT.id)}`);
  });
});
