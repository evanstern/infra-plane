// Spec 035, T001: the command bar's search and Run registry (D1 to D5).
import { describe, expect, it } from "vitest";
import { type GoTarget, GROUP_CAP, type Sources, search } from "../app/lib/command-search";
import { agentPageTargets } from "../app/lib/command-sources";
import {
  availableVmPowerActions,
  RUN_COMMANDS,
  type RunEntity,
  runItemsFor,
  runPrompt,
} from "../app/lib/commands";

const vmT = (name: string, vmid: number): GoTarget => ({
  id: `vm:${vmid}`,
  group: "entities",
  kind: "VM",
  name,
  detail: `/estate/vms/${vmid}`,
  to: `/estate/vms/${vmid}`,
});
const tab = (vm: string, vmid: number, label: string, inScope = false): GoTarget => ({
  id: `vm:${vmid}:${label}`,
  group: "entities",
  kind: "VM tab",
  name: `${vm} ${label}`,
  to: `/estate/vms/${vmid}/${label.toLowerCase()}`,
  ...(inScope ? {} : { tabLabel: label }),
  inScope,
});
const page = (name: string, to: string): GoTarget => ({
  id: to,
  group: "pages",
  kind: "Page",
  name,
  to,
});

const vmEntity = (over: Partial<NonNullable<RunEntity["vm"]>> = {}): RunEntity => ({
  kind: "vm",
  name: "demo-web",
  to: "/estate/vms/9001",
  vm: { vmid: 9001, status: "running", lock: null, stale: false, canBackUp: true, ...over },
});

function sources(over: Partial<Sources> = {}): Sources {
  return {
    entities: [vmT("demo-db", 9002), vmT("demo-web", 9001), tab("demo-web", 9001, "Backups")],
    pages: [page("Inbox", "/inbox"), page("Audit", "/audit")],
    reports: [
      { id: "r", group: "reports", kind: "Report", name: "Backups", to: "/estate/reports/backups" },
    ],
    conversations: [
      {
        id: "c1",
        group: "conversations",
        kind: "Conversation",
        name: "Why is demo-db flagged",
        to: "/ask/c1",
      },
    ],
    run: runItemsFor(vmEntity()),
    ...over,
  };
}

describe("search matching (D4)", () => {
  it("matches every query word as a prefix of a name or kind word", () => {
    expect(search("dem web", sources(), false).goTo.map((t) => t.name)).toEqual(["demo-web"]);
    expect(search("DEMO-W", sources(), false).goTo[0]?.name).toBe("demo-web");
  });

  it("ranks exact name, then prefix, then word prefix", () => {
    const s = sources({
      entities: [vmT("web-demo", 1), vmT("demo", 2), vmT("demo-web", 3)],
      conversations: [],
    });
    expect(search("demo", s, false).goTo.map((t) => t.name)).toEqual([
      "demo",
      "demo-web",
      "web-demo",
    ]);
  });

  it("finds a VM tab only when the query names a tab", () => {
    expect(search("demo-web backups", sources(), false).goTo.map((t) => t.name)).toContain(
      "demo-web Backups",
    );
    expect(search("demo-w", sources(), false).goTo.map((t) => t.name)).not.toContain(
      "demo-web Backups",
    );
  });

  it("puts the scope entity's own results first", () => {
    const s = sources({ entities: [vmT("backups-vm", 5), tab("demo-web", 9001, "Backups", true)] });
    expect(search("backups", s, true).goTo[0]?.name).toBe("demo-web Backups");
  });

  it("caps each group", () => {
    const many = Array.from({ length: 20 }, (_, i) => vmT(`demo-${i}`, i));
    expect(search("demo", sources({ entities: many }), false).goTo).toHaveLength(GROUP_CAP);
  });

  it("lists reports under their own heading", () => {
    const r = search("backups", sources(), false);
    expect(r.reports.map((t) => t.name)).toEqual(["Backups"]);
  });

  it("lists recent conversations, pages and Run for an empty query", () => {
    const r = search("", sources(), true);
    expect(r.goTo.map((t) => t.group)).toEqual(["conversations", "pages", "pages"]);
    expect(r.run.length).toBeGreaterThan(0);
    expect(r.ask).toBeNull();
    expect(search("", sources(), false).run).toEqual([]);
  });

  it("matches Run by label only inside a scope", () => {
    expect(search("reb", sources(), true).run.map((r) => r.id)).toEqual(["reboot"]);
    expect(search("reb", sources(), false).run).toEqual([]);
  });
});

describe("Agents page entries (spec 100 D1)", () => {
  const LATEST = "urn:infra-plane:agent-report:r1";
  const withAgents = (latest: string | null) => sources({ pages: agentPageTargets(latest) });
  const found = (q: string, latest: string | null = LATEST) =>
    search(q, withAgents(latest), false).goTo.map((t) => [t.name, t.to]);

  it("lists Schedules and New schedule for schedule, cron, job and timer", () => {
    for (const q of ["schedule", "cron", "job", "timer"]) {
      const names = found(q).map(([n]) => n);
      expect(names).toContain("Schedules");
      expect(names).toContain("New schedule");
    }
  });

  it("opens Schedules at its section and New schedule at the form", () => {
    expect(found("schedules")[0]).toEqual(["Schedules", "/agents#schedules"]);
    expect(found("new schedule")[0]).toEqual(["New schedule", "/agents?new=schedule"]);
  });

  it("lists the Weekly digest for digest, report, weekly and summary", () => {
    for (const q of ["digest", "report", "weekly", "summary"]) {
      expect(found(q).map(([n]) => n)).toContain("Weekly digest");
    }
  });

  it("opens the latest digest, or the Reports section when none exists", () => {
    expect(found("digest")[0]).toEqual([
      "Weekly digest",
      `/agents/reports/${encodeURIComponent(LATEST)}`,
    ]);
    expect(found("digest", null)[0]).toEqual(["Weekly digest", "/agents#reports"]);
  });

  it("lists Reports at its section", () => {
    expect(found("reports")).toContainEqual(["Reports", "/agents#reports"]);
  });
});

describe("Ask row (D3)", () => {
  it("is the only result when nothing matches", () => {
    const r = search("zzz", sources(), false);
    expect(r.goTo).toEqual([]);
    expect(r.ask).toEqual({ text: "zzz" });
  });

  it("shows with a question mark even when something matches", () => {
    const r = search("why is demo-db flagged?", sources(), false);
    expect(r.ask?.text).toBe("why is demo-db flagged?");
  });

  it("is absent when results match and the text is no question", () => {
    expect(search("demo", sources(), false).ask).toBeNull();
  });
});

describe("Run registry (D1, D2)", () => {
  it("offers the actions for a running VM, each with a ?run= href", () => {
    const items = runItemsFor(vmEntity());
    expect(items.map((i) => i.id)).toEqual(["shutdown", "reboot", "backup", "snapshot"]);
    expect(items.find((i) => i.id === "reboot")?.href).toBe("/estate/vms/9001?run=reboot");
    expect(items.find((i) => i.id === "snapshot")?.href).toBe(
      "/estate/vms/9001/snapshots?run=snapshot",
    );
  });

  it("offers Start, not Shut down or Reboot, for a stopped VM", () => {
    expect(runItemsFor(vmEntity({ status: "stopped" })).map((i) => i.id)).toEqual([
      "start",
      "backup",
      "snapshot",
    ]);
  });

  it("leaves out Back up now when backups are not enabled", () => {
    expect(runItemsFor(vmEntity({ canBackUp: false })).map((i) => i.id)).not.toContain("backup");
  });

  it("lists actions disabled with the reason when stale or locked", () => {
    const stale = runItemsFor(vmEntity({ stale: true }));
    expect(stale.every((i) => i.disabledReason === "Hypervisor unreachable")).toBe(true);
    const locked = runItemsFor(vmEntity({ lock: "backup" }));
    expect(locked[0]?.disabledReason).toContain("locked");
  });

  it("shares the VM page's availability rule", () => {
    expect(
      availableVmPowerActions({ status: "running", lock: null }, false).map((a) => a.id),
    ).toEqual(["shutdown", "reboot"]);
    expect(availableVmPowerActions({ status: "running", lock: null }, true)).toEqual([]);
    expect(availableVmPowerActions({ status: "running", lock: "x" }, false)).toEqual([]);
  });

  it("has no commands for a node and a prompt for each VM command", () => {
    expect(RUN_COMMANDS.node).toEqual([]);
    expect(runPrompt("reboot", "demo-web")).toBe("Plan a reboot of demo-web?");
    expect(runPrompt("nope", "x")).toBeNull();
  });
});

describe("spec 095: jump to a VM by id", () => {
  const names = (q: string) => search(q, sources(), false).goTo.map((t) => t.name);
  it.each([
    "Jump to vm-9001",
    "go to 9001",
    "VM 9001",
    "vm-9001",
    "open vm 9001",
    "show VM-9001",
    "9001",
  ])("lists the VM for %s", (q) => {
    expect(names(q)[0]).toBe("demo-web");
  });
  it("leaves a query that names no VM as before", () => {
    expect(names("jump to vm-4242")).toEqual([]);
    expect(search("jump to vm-4242", sources(), false).ask?.text).toBe("jump to vm-4242");
  });
});
