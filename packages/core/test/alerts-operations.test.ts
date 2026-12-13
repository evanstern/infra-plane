// T013: list_alert_groups, get_alert_group, list_detectors (spec 059, ADR-0022): tool-set gating,
// bodies, refusals and audit targets.
import { describe, expect, it } from "vitest";
import { createAlertService } from "../src/app/alerts/service.js";
import { createDetectorService } from "../src/app/detectors/service.js";
import {
  type AuditInput,
  createHistoryRouter,
  DEFAULT_AGENT_TOOL_SET,
  invokeOperation,
  type MetricsHistoryPort,
  OPERATOR_ONLY_OPERATIONS,
  type OperationServices,
  operationRegistry,
  portFeatures,
  resolveToolSet,
} from "../src/index.js";
import { createMiniStore } from "./support/mini-store.js";
import { createStubNotifier, stubFormat } from "./support/stub-alerts.js";

const NOW = new Date("2026-12-11T12:00:00.000Z");
const IDS = ["list_alert_groups", "get_alert_group", "list_detectors", "get_detector_baseline"];

/** Three weeks of an hourly series, 10 percent at night and 40 by day, for one VM. */
const stubHistory: MetricsHistoryPort = {
  name: "stub-history",
  kind: "fake",
  covers: (key) => key === "vm:105",
  series: async (_key, _signal, from, to) => {
    const out = [];
    for (
      let t = Math.max(from.getTime(), NOW.getTime() - 21 * 86_400_000);
      t < to.getTime();
      t += 3_600_000
    ) {
      const h = new Date(t).getUTCHours();
      out.push({ hour: new Date(t), value: h >= 8 && h < 22 ? 40 : 10 });
    }
    return out;
  },
};

const setup = async (configured = true) => {
  const entries: AuditInput[] = [];
  const store = createMiniStore();
  const alerts = createAlertService({
    store,
    clock: () => NOW,
    senders: [{ name: "uptime", format: stubFormat, token: "t", staleAfterMs: null }],
    notifiers: [{ port: createStubNotifier(), linkBase: null }],
    routes: [],
    newId: () => "g1",
  });
  const detectors = createDetectorService({
    store,
    clock: () => NOW,
    timeline: { list: async () => ({ events: [], nextCursor: null, unreachable: [] }) },
    history: {
      router: createHistoryRouter({ instances: [stubHistory], clock: () => NOW }),
    },
    detectors: [
      { name: "cron", kind: "heartbeat", entity: "vm:101", every: "1h" },
      {
        name: "nightly",
        kind: "freshness",
        entity: "vm:105",
        event: "backup.run",
        within: "26h",
      },
      {
        name: "quiet-vm",
        kind: "learned",
        entity: "vm:105",
        signal: "cpu",
        weeks: 4,
        dropPct: 25,
        sustain: "2h",
        minHistory: "14d",
        floorPct: 0.5,
        push: false,
      },
    ],
  });
  await alerts.ingest("uptime", {
    alerts: [{ id: "disk", name: "Disk almost full", severity: "critical", entity: "vm:101" }],
  });
  await detectors.evaluateNow();
  const services = {
    audit: {
      record: async (input: AuditInput) => {
        entries.push(input);
        return input as never;
      },
    },
    ...(configured ? { alerts, detectors } : {}),
  } as unknown as OperationServices;
  const run = (id: string, input: unknown) =>
    invokeOperation(operationRegistry, id, input, {
      services,
      actor: { kind: "agent", keyId: "k1" } as never,
      surface: "mcp",
    });
  /** The value of an ok call; throws the refusal otherwise. */
  const call = async (id: string, input: unknown) => {
    const r = await run(id, input);
    if (r.kind !== "ok") throw Object.assign(new Error(r.kind), r);
    return r.value;
  };
  return { call, run, entries };
};

describe("alert operations", () => {
  it("are read operations that need their service, in the default agent set and not operator-only", () => {
    const need = {
      list_alert_groups: { port: "alerts", feature: "groups" },
      get_alert_group: { port: "alerts", feature: "groups" },
      list_detectors: { port: "detectors", feature: "list" },
      get_detector_baseline: { port: "detectors", feature: "list" },
    } as const;
    for (const id of IDS) {
      const op = operationRegistry.get(id);
      expect(op?.effect).toBe("read");
      expect(op?.hints?.readOnly).toBe(true);
      expect(op?.requires).toEqual(need[id as keyof typeof need]);
      expect(DEFAULT_AGENT_TOOL_SET.operations).toContain(id);
      expect(OPERATOR_ONLY_OPERATIONS).not.toContain(id);
    }
  });

  it("have no write counterpart: test-send is not an operation", () => {
    expect(operationRegistry.list.map((o) => o.id).filter((id) => /test|notif/.test(id))).toEqual(
      [],
    );
  });

  it("are offered only when their service exists", () => {
    const hv = { capabilities: () => ({ taskLog: true }) } as never;
    const ids = (extra: object) =>
      resolveToolSet(
        operationRegistry,
        DEFAULT_AGENT_TOOL_SET,
        portFeatures({ hypervisor: hv, ...extra }),
      ).map((o) => o.id);
    for (const id of IDS) expect(ids({})).not.toContain(id);
    expect(ids({ alerts: {} as never })).toEqual(
      expect.arrayContaining(["list_alert_groups", "get_alert_group"]),
    );
    expect(ids({ alerts: {} as never })).not.toContain("list_detectors");
    expect(ids({ detectors: {} as never })).toContain("list_detectors");
  });

  it("get_detector_baseline serves a learned detector's baseline and refuses another name", async () => {
    const { call, entries } = await setup();
    const view = (await call("get_detector_baseline", { detector: "quiet-vm" })) as {
      detector: string;
      source: string | null;
      byHourOfWeek: { weekHour: number; value: number | null }[];
      recent: unknown[];
    };
    expect(view).toMatchObject({ detector: "quiet-vm", source: "stub-history", signal: "cpu" });
    expect(view.byHourOfWeek).toHaveLength(168);
    expect(view.recent).toHaveLength(24);
    expect(entries.at(-1)?.target).toEqual({ detector: "quiet-vm" });
    await expect(call("get_detector_baseline", { detector: "cron" })).rejects.toMatchObject({
      code: "alerts.unknown_detector",
    });
  });

  it("list_alert_groups serves the groups and filters by state and entity", async () => {
    const { call } = await setup();
    const all = (await call("list_alert_groups", {})) as { groups: { key: string }[] };
    expect(all.groups.map((g) => g.key)).toEqual(["vm:101"]);
    const closed = (await call("list_alert_groups", { state: "closed" })) as { groups: unknown[] };
    expect(closed.groups).toEqual([]);
    const other = (await call("list_alert_groups", { entity: "vm:999" })) as { groups: unknown[] };
    expect(other.groups).toEqual([]);
  });

  it("get_alert_group serves one group, audits its id, and refuses an unknown one with its code", async () => {
    const { call, entries } = await setup();
    const view = (await call("get_alert_group", { id: "g1" })) as {
      alerts: { name: string }[];
    };
    expect(view.alerts[0]?.name).toBe("Disk almost full");
    expect(entries.at(-1)?.target).toEqual({ id: "g1" });
    await expect(call("get_alert_group", { id: "nope" })).rejects.toMatchObject({
      code: "alerts.unknown_group",
    });
  });

  it("list_detectors serves the detectors and filters by entity and state", async () => {
    const { call } = await setup();
    const all = (await call("list_detectors", {})) as {
      detectors: { name: string; state: string }[];
    };
    expect(all.detectors.map((d) => [d.name, d.state])).toEqual([
      ["cron", "up"],
      ["nightly", "down"],
      ["quiet-vm", "up"],
    ]);
    const one = (await call("list_detectors", { entity: "vm:105" })) as {
      detectors: { name: string }[];
    };
    expect(one.detectors.map((d) => d.name)).toEqual(["nightly", "quiet-vm"]);
    const down = (await call("list_detectors", { state: "down" })) as {
      detectors: { name: string }[];
    };
    expect(down.detectors.map((d) => d.name)).toEqual(["nightly"]);
  });

  it("refuse as unsupported when the service is missing", async () => {
    const { run } = await setup(false);
    for (const id of IDS) {
      const input =
        id === "get_alert_group"
          ? { id: "g1" }
          : id === "get_detector_baseline"
            ? { detector: "quiet-vm" }
            : {};
      const r = await run(id, input);
      expect(r.kind).toBe("refused");
    }
  });
});
