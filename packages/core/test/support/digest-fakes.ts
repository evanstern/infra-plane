// Fakes of the services a digest reads (spec 054). Each is the smallest object that satisfies the
// Pick<> the digest takes; records are cast because the fakes carry only the fields the digest reads.
import type { DigestSources } from "../../src/app/reports/digest.js";
import type { TimelineEvent } from "../../src/domain/timeline.js";

export interface FakeWorld {
  events: TimelineEvent[];
  plans: Record<string, unknown>[];
  backupRuns: Record<string, unknown>[];
  subjects: Record<string, unknown>[];
  agentRuns: Record<string, unknown>[];
  checks: Record<string, unknown>[];
  gaps: { service: string; column: string; label: string; href: string }[];
  unreachable: string[];
  timelinePageSize: number;
}

export const emptyWorld = (): FakeWorld => ({
  events: [],
  plans: [],
  backupRuns: [],
  subjects: [],
  agentRuns: [],
  checks: [],
  gaps: [],
  unreachable: [],
  timelinePageSize: 200,
});

export const event = (
  over: Partial<TimelineEvent> & { id: string; at: string },
): TimelineEvent => ({
  kind: "change.applied",
  actor: { kind: "system" },
  via: null,
  summary: `Event ${over.id}`,
  entity: null,
  outcome: "ok",
  link: null,
  source: "audit",
  ...over,
});

export const fakeSources = (w: FakeWorld): DigestSources =>
  ({
    timeline: {
      list: async (q: { from?: string; to?: string; limit?: string | number; cursor?: string }) => {
        const from = q.from ? Date.parse(q.from) : Number.NEGATIVE_INFINITY;
        const to = q.to ? Date.parse(q.to) : Number.POSITIVE_INFINITY;
        const all = w.events
          .filter((e) => Date.parse(e.at) >= from && Date.parse(e.at) <= to)
          .sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || (a.id < b.id ? 1 : -1));
        const offset = q.cursor ? Number(q.cursor) : 0;
        const page = all.slice(offset, offset + w.timelinePageSize);
        const next = offset + w.timelinePageSize;
        return {
          events: page,
          nextCursor: next < all.length ? String(next) : null,
          unreachable: w.unreachable,
        };
      },
    },
    gate: {
      listPlans: async () => ({ items: w.plans as never, nextCursor: null }),
    },
    backups: {
      runs: () => ({ runs: w.backupRuns as never, unreachable: [] }),
      state: () => ({ sources: [], subjects: w.subjects as never, readAt: null }),
    },
    runs: {
      list: async (q?: { finishedFrom?: Date; finishedTo?: Date }) => ({
        items: w.agentRuns.filter((r) => {
          const t = Date.parse(r.finishedAt as string);
          return (
            (!q?.finishedFrom || t >= q.finishedFrom.getTime()) &&
            (!q?.finishedTo || t < q.finishedTo.getTime())
          );
        }) as never,
        nextCursor: null,
      }),
    },
    health: {
      report: () => ({ checks: w.checks as never, findings: [], metrics: [], sources: [] }),
    },
    coverage: {
      get: async () => ({
        columns: [],
        sources: [],
        rows: w.gaps.map((g) => ({
          service: g.service,
          displayName: null,
          entity: `service:${g.service}`,
          gaps: 1,
          cells: [
            {
              column: g.column,
              family: "coverage",
              state: "gap",
              label: g.label,
              href: g.href,
              reason: null,
            },
          ],
        })) as never,
      }),
    },
  }) as DigestSources;

/** A world with something in each of the five sections. */
export const fullWorld = (): FakeWorld => {
  const w = emptyWorld();
  w.events = [
    event({ id: "audit:a1", at: "2026-12-08T10:00:00.000Z", summary: "Snapshot of vm-example-01" }),
    event({
      id: "audit:a2",
      at: "2026-12-09T10:00:00.000Z",
      summary: "Plan applied: restart",
      outcome: "failed",
    }),
    event({
      id: "schedule-run:r1",
      at: "2026-12-09T11:00:00.000Z",
      kind: "schedule.run",
      summary: "Check sources: run failed",
      outcome: "failed",
      source: "schedule-runs",
    }),
  ];
  w.plans = [
    {
      id: "urn:infra-plane:plan:f1",
      status: "applied",
      outcome: "failed",
      outcomeMessage: "step 1 failed",
      action: "vm.reboot",
      target: { name: "vm-example-01", vmid: 101 },
      vmid: 101,
      updatedAt: "2026-12-09T10:00:00.000Z",
    },
    {
      id: "urn:infra-plane:plan:d1",
      status: "invalid",
      outcome: null,
      outcomeMessage: "the VM changed since the plan was made",
      action: "vm.shutdown",
      target: { name: "vm-example-02", vmid: 102 },
      vmid: 102,
      updatedAt: "2026-12-10T10:00:00.000Z",
    },
  ];
  w.backupRuns = [
    {
      id: "b1",
      sourceName: "archive",
      subject: "vm:101",
      at: new Date("2026-12-10T02:00:00.000Z"),
      outcome: "failed",
    },
  ];
  w.agentRuns = [
    {
      id: "run-1",
      runtimeName: "demo",
      task: "Check vm-example-01",
      finishedAt: "2026-12-10T12:00:00.000Z",
    },
  ];
  w.gaps = [
    {
      service: "svc-example",
      column: "docs",
      label: "No docs",
      href: "/estate/services/svc-example/docs",
    },
  ];
  w.subjects = [
    {
      subject: { key: "vm:101", kind: "vm", name: "vm-example-01", notBackedUp: null },
      newest: {
        at: new Date("2026-12-09T02:00:00.000Z"),
        outcome: "ok",
        verification: { state: "unverified" },
      },
      flags: ["proof-stale"],
    },
    {
      subject: { key: "vm:102", kind: "vm", name: "vm-example-02", notBackedUp: null },
      newest: {
        at: new Date("2026-12-09T02:00:00.000Z"),
        outcome: "ok",
        verification: { state: "verified" },
      },
      flags: [],
    },
  ];
  w.checks = [
    {
      id: "gatus:1",
      name: "web",
      entity: "service:web",
      state: "up",
      since: "2026-12-09T09:00:00.000Z",
      history: [
        { at: "2026-12-09T08:00:00.000Z", success: false },
        { at: "2026-12-09T09:00:00.000Z", success: true },
      ],
    },
    { id: "gatus:2", name: "db", entity: null, state: "down", since: null, history: [] },
    { id: "gatus:3", name: "fine", entity: null, state: "up", since: null, history: [] },
  ];
  return w;
};
