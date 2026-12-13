// Spec 133 SC1 to SC3: the four states, the reasons, and a view that cannot leak.
import type { CheckState, HealthCheckView, IncidentSummary } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import {
  type CatalogEntry,
  createHouseholdStatusService,
  createStatusNoteService,
  householdStateOf,
} from "../src/index.js";
import { createMiniStore } from "./support/mini-store.js";

const NOW = new Date("2026-12-12T12:00:00.000Z");
const operator = { kind: "operator", subject: "op-1", issuer: "https://idp.test" } as const;

const entry = (name: string, over: Partial<CatalogEntry> = {}): CatalogEntry => ({
  name,
  displayName: null,
  purpose: "",
  placement: { stack: `lab-host-1/${name}` },
  docs: [],
  backup: null,
  notes: "",
  dependsOn: [],
  version: 1,
  updatedAt: NOW,
  updatedBy: null,
  sourceId: null,
  household: { show: true },
  ...over,
});

const check = (over: Partial<HealthCheckView>): HealthCheckView => ({
  id: "gatus:internal-check-id",
  source: "gatus",
  name: "tcp 10.20.30.40:5432 internal-db-check",
  group: "lab-host-1",
  entity: "stack:lab-host-1/shop",
  kind: "tcp",
  intervalSec: 60,
  state: "down",
  since: "2026-12-12T11:00:00.000Z",
  last: {
    at: "2026-12-12T11:59:00.000Z",
    success: false,
    durationMs: 12,
    message: "dial tcp 10.20.30.40:5432: connection refused (vm 9001 on pve-node-7)",
  },
  history: [],
  ...over,
});

const incident = (over: Partial<IncidentSummary>): IncidentSummary => ({
  id: "inc-1",
  title: "Shop is slow",
  severity: "warning",
  status: "open",
  entities: ["stack:lab-host-1/shop"],
  declaredAt: "2026-12-12T10:00:00.000Z",
  declaredBy: { kind: "operator", subject: "op-1" } as never,
  acknowledgedAt: null,
  resolvedAt: null,
  memberCount: 0,
  noteCount: 0,
  link: "/incidents/inc-1",
  postmortem: null,
  ...over,
});

const setup = (
  opts: {
    entries?: CatalogEntry[];
    worst?: Record<string, CheckState>;
    checks?: HealthCheckView[];
    incidents?: IncidentSummary[];
    clock?: () => Date;
  } = {},
) => {
  const clock = opts.clock ?? (() => NOW);
  const store = createMiniStore();
  const notes = createStatusNoteService({ store, clock });
  const service = createHouseholdStatusService({
    clock,
    notes,
    catalog: {
      list: async () => ({
        entries: opts.entries ?? [entry("shop")],
        unreadable: [],
        readAt: NOW,
        unreachable: null,
      }),
    },
    health: {
      worstByEntity: () =>
        new Map(Object.entries(opts.worst ?? {})) as ReadonlyMap<string, CheckState>,
      entity: () => ({
        checks: opts.checks ?? [],
        findings: [],
        metrics: [],
        sources: [],
        worst: null,
      }),
    },
    incidents: { list: async () => ({ incidents: opts.incidents ?? [] }) },
  });
  return { service, notes };
};

describe("the state mapping", () => {
  it("maps each Check state to one of four household words", () => {
    expect(householdStateOf("up")).toBe("working");
    expect(householdStateOf("flapping")).toBe("slow");
    expect(householdStateOf("down")).toBe("not-working");
    expect(householdStateOf("silent")).toBe("unknown");
    expect(householdStateOf(undefined)).toBe("unknown");
  });

  it("reads a service with no checks as Unknown, and with a rolled-up state as that state", async () => {
    const none = await setup().service.view();
    expect(none.services.map((s) => s.state)).toEqual(["unknown"]);
    for (const [worst, word] of [
      ["up", "working"],
      ["flapping", "slow"],
      ["down", "not-working"],
      ["silent", "unknown"],
    ] as const) {
      const v = await setup({ worst: { "stack:lab-host-1/shop": worst } }).service.view();
      expect(v.services[0]?.state, worst).toBe(word);
    }
  });

  it("prefers a state placed on the service itself over the one on its stack", async () => {
    const v = await setup({
      worst: { "service:shop": "up", "stack:lab-host-1/shop": "down" },
    }).service.view();
    expect(v.services[0]?.state).toBe("working");
  });

  it("says since when from the checks that hold the worst state", async () => {
    const v = await setup({
      worst: { "stack:lab-host-1/shop": "down" },
      checks: [
        check({ since: "2026-12-12T11:30:00.000Z" }),
        check({ since: "2026-12-12T11:00:00.000Z" }),
        check({ state: "up", since: "2026-12-12T05:00:00.000Z" }),
      ],
    }).service.view();
    expect(v.services[0]?.since).toBe("2026-12-12T11:00:00.000Z");
  });
});

describe("which services, and how they are named", () => {
  it("lists only services marked show, under the friendly name, display name or key", async () => {
    const v = await setup({
      entries: [
        entry("shop", {
          household: { show: true, name: "The family shop", description: "Orders." },
        }),
        entry("dns", { displayName: "Local DNS" }),
        entry("proxy", { displayName: null }),
        entry("scratch", { household: { show: false, name: "Hidden" } }),
        entry("other", { household: null }),
        entry("bare", { household: undefined }),
      ],
    }).service.view();
    expect(v.services.map((s) => [s.id, s.name, s.description])).toEqual([
      ["dns", "Local DNS", null],
      ["proxy", "proxy", null],
      ["shop", "The family shop", "Orders."],
    ]);
  });

  it("is empty with no catalog", async () => {
    const v = await createHouseholdStatusService({ clock: () => NOW }).view();
    expect(v.services).toEqual([]);
    expect(v.readAt).toBe(NOW.toISOString());
  });
});

describe("reasons", () => {
  it("shows an active note, never an expired one", async () => {
    let now = NOW;
    const t = setup({ clock: () => now });
    await t.notes.set(operator, "shop", {
      text: "Back after the update tonight.",
      expiresAt: "2026-12-12T18:00:00.000Z",
    });
    expect((await t.service.view()).services[0]?.reason).toEqual({
      kind: "note",
      text: "Back after the update tonight.",
    });
    now = new Date("2026-12-12T18:00:01.000Z");
    expect((await t.service.view()).services[0]?.reason).toBeNull();
    // The record is still there for the operator to renew.
    expect((await t.notes.get("shop"))?.expired).toBe(true);
    expect(await t.notes.active("shop")).toBeNull();
  });

  it("shows the title of an open incident that names the service or its place", async () => {
    const byPlace = await setup({
      incidents: [incident({ entities: ["stack:lab-host-1/shop"] })],
    }).service.view();
    expect(byPlace.services[0]?.reason).toEqual({ kind: "incident", text: "Shop is slow" });
    const byService = await setup({
      incidents: [incident({ entities: ["service:shop"], status: "acknowledged" })],
    }).service.view();
    expect(byService.services[0]?.reason?.kind).toBe("incident");
  });

  it("ignores a resolved incident and one that names something else", async () => {
    const v = await setup({
      incidents: [
        incident({ status: "resolved" }),
        incident({ id: "inc-2", entities: ["stack:lab-host-1/elsewhere"] }),
      ],
    }).service.view();
    expect(v.services[0]?.reason).toBeNull();
  });

  it("prefers the note over an incident", async () => {
    const t = setup({ incidents: [incident({})] });
    await t.notes.set(operator, "shop", { text: "Known and being fixed." });
    expect((await t.service.view()).services[0]?.reason).toEqual({
      kind: "note",
      text: "Known and being fixed.",
    });
  });

  it("keeps the page when the incident read fails", async () => {
    const view = await createHouseholdStatusService({
      clock: () => NOW,
      catalog: {
        list: async () => ({
          entries: [entry("shop")],
          unreadable: [],
          readAt: NOW,
          unreachable: null,
        }),
      },
      incidents: {
        list: async () => {
          throw new Error("store down");
        },
      },
    }).view();
    expect(view.services).toHaveLength(1);
  });
});

describe("the view never leaks anything internal (SC2)", () => {
  it("holds no host, address, VM id, check name or error text from checks, errors or the catalog", async () => {
    const t = setup({
      entries: [
        entry("shop", {
          displayName: "Shop",
          purpose: "internal purpose with 10.20.30.40",
          notes: "ssh root@lab-host-1 password hunter2",
          docs: [{ title: "Runbook", ref: "https://wiki.example.internal/shop" }],
          backup: { expected: "subject", subject: "vm:9001" },
          placement: { stack: "lab-host-1/shop" },
          household: { show: true, name: "The shop" },
        }),
      ],
      worst: { "stack:lab-host-1/shop": "down" },
      checks: [check({})],
      incidents: [
        incident({ title: "Shop is down", entities: ["stack:lab-host-1/shop", "vm:9001"] }),
      ],
    });
    const json = JSON.stringify(await t.service.view());
    for (const secret of [
      "10.20.30.40",
      "lab-host-1",
      "9001",
      "pve-node-7",
      "internal-db-check",
      "internal-check-id",
      "gatus",
      "connection refused",
      "hunter2",
      "wiki.example.internal",
      "internal purpose",
      "stack:",
      "vm:",
    ]) {
      expect(json, secret).not.toContain(secret);
    }
    expect(JSON.parse(json)).toEqual({
      services: [
        {
          id: "shop",
          name: "The shop",
          description: null,
          state: "not-working",
          reason: { kind: "incident", text: "Shop is down" },
          since: "2026-12-12T11:00:00.000Z",
        },
      ],
      readAt: NOW.toISOString(),
    });
  });
});

describe("status notes", () => {
  it("are set, replaced and cleared by an operator only", async () => {
    const t = setup();
    expect(await t.notes.get("shop")).toBeNull();
    const first = await t.notes.set(operator, "shop", { text: "One." });
    expect(first).toMatchObject({ service: "shop", text: "One.", expiresAt: null, expired: false });
    await t.notes.set(operator, "shop", { text: "Two.", expiresAt: "2026-12-13T00:00:00.000Z" });
    expect((await t.notes.get("shop"))?.text).toBe("Two.");
    expect((await t.notes.clear(operator, "shop"))?.text).toBe("Two.");
    expect(await t.notes.get("shop")).toBeNull();
    expect(await t.notes.clear(operator, "shop")).toBeNull();
    // Set again after a clear.
    expect((await t.notes.set(operator, "shop", { text: "Three." })).text).toBe("Three.");
  });

  it("refuses an agent, the scheduler and an anonymous caller", async () => {
    const t = setup();
    for (const actor of [
      { kind: "agent", keyId: "k" },
      { kind: "system" },
      { kind: "anonymous" },
    ] as const) {
      await expect(t.notes.set(actor, "shop", { text: "x" })).rejects.toMatchObject({
        code: "not-operator",
      });
      await expect(t.notes.clear(actor, "shop")).rejects.toMatchObject({ code: "not-operator" });
    }
  });

  it("refuses text that is too long, empty, multi-line, or an expiry in the past", async () => {
    const t = setup();
    for (const bad of [
      { text: "x".repeat(281) },
      { text: "   " },
      { text: "a\nb" },
      { text: "ok", expiresAt: "2026-12-12T11:00:00.000Z" },
      { text: "ok", expiresAt: "soon" },
    ]) {
      await expect(t.notes.set(operator, "shop", bad)).rejects.toMatchObject({
        code: "household.note_invalid",
      });
    }
  });

  it("is refused for a service the catalog does not hold", async () => {
    const store = createMiniStore();
    const notes = createStatusNoteService({
      store,
      clock: () => NOW,
      catalog: { get: async () => null },
    });
    await expect(notes.set(operator, "ghost", { text: "x" })).rejects.toMatchObject({
      code: "catalog.not_found",
    });
  });
});
