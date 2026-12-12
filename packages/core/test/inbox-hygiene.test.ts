// Spec 048 T003: the hygiene.attention Inbox kind (SPEC 6.2). When you can; one item per host with
// security updates or a reboot required; the titles; clears after a clean collection.
import type { HygieneReportView, HygieneRow } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { createHostFactsStore, createHygieneService } from "../src/app/hygiene/index.js";
import { INBOX_KINDS } from "../src/app/inbox/kinds.js";
import type { InboxItem } from "../src/domain/inbox.js";
import { ago, ctxOf, HOUR } from "./support/inbox-fixtures.js";
import { createMiniStore } from "./support/mini-store.js";
import { createStubHosts, factsOf, stubInventory } from "./support/stub-hosts.js";

const kind = () => {
  const k = INBOX_KINDS.find((x) => x.id === "hygiene.attention");
  if (!k) throw new Error("hygiene.attention is not registered");
  return k;
};

const row = (over: Partial<HygieneRow> = {}): HygieneRow => ({
  entity: "vm:9002",
  name: "demo-db",
  state: "security",
  collectedAt: ago(20 * 60_000).toISOString(),
  updates: { pending: 12, security: 3 },
  reboot: { required: false, reason: null },
  accounts: 4,
  keys: 2,
  lastAttempt: { at: ago(20 * 60_000).toISOString(), error: null },
  ...over,
});
const reportOf = (rows: HygieneRow[]): HygieneReportView => ({ configured: true, rows, keys: [] });
const collect = async (rows: HygieneRow[]) =>
  [...(await kind().collect(ctxOf({ hygiene: reportOf(rows) })))] as InboxItem[];

describe("hygiene.attention", () => {
  it("is registered under When you can", () => {
    expect(kind().group).toBe("when-you-can");
  });

  it("collects nothing without a hygiene report", async () => {
    expect(await kind().collect(ctxOf())).toEqual([]);
  });

  it("is one item per host with security updates, titled '<host>: security updates pending'", async () => {
    const items = await collect([
      row(),
      row({
        entity: "vm:9003",
        name: "demo-ci",
        state: "current",
        updates: { pending: 0, security: 0 },
      }),
      row({ entity: "vm:9004", name: "demo-off", state: "unknown", updates: null, reboot: null }),
      row({
        entity: "vm:9005",
        name: "demo-upd",
        state: "updates",
        updates: { pending: 2, security: 0 },
      }),
    ]);
    expect(items).toHaveLength(1);
    const [item] = items as [InboxItem];
    expect(item.id).toBe("hygiene.attention:vm:9002");
    expect(item.kind).toBe("hygiene.attention");
    expect(item.group).toBe("when-you-can");
    expect(item.title).toBe("demo-db: security updates pending");
    expect(item.pill).toEqual({ family: "Hygiene", state: "security" });
    expect(item.entity).toMatchObject({
      kind: "vm",
      id: "9002",
      name: "demo-db",
      href: "/estate/vms/9002",
    });
    expect(item.action).toEqual({ label: "Open the Health tab", href: "/estate/vms/9002/health" });
    expect(item.rankReason).toMatch(/^When you can: /);
    expect(item.evidence.map((e) => e.fact)).toContain("12 updates pending, 3 of them security");
  });

  it("is titled '<host>: reboot required' for a host that needs a reboot, with the reason", async () => {
    const items = await collect([
      row({
        state: "reboot",
        updates: { pending: 0, security: 0 },
        reboot: { required: true, reason: "new kernel" },
      }),
    ]);
    expect(items).toHaveLength(1);
    expect(items[0]?.title).toBe("demo-db: reboot required");
    expect(items[0]?.pill).toEqual({ family: "Hygiene", state: "reboot" });
    expect(items[0]?.evidence.map((e) => e.fact)).toContain("Reboot required: new kernel");
  });

  it("raises one item for a host that needs both, under its worst state", async () => {
    const items = await collect([row({ reboot: { required: true, reason: null } })]);
    expect(items).toHaveLength(1);
    expect(items[0]?.title).toBe("demo-db: security updates pending");
  });

  it("opens a node's page for a node host", async () => {
    const items = await collect([row({ entity: "node:pve-example", name: "pve-example" })]);
    expect(items[0]?.entity).toMatchObject({ kind: "node", id: "pve-example" });
    expect(items[0]?.action.href).toBe("/estate/nodes/pve-example/health");
  });

  it("offers Plan security updates for a VM with patch config and security updates pending", async () => {
    const [item] = await collect([row({ patchable: true })]);
    expect(item?.secondary).toEqual({
      label: "Plan security updates",
      href: "/estate/vms/9002/health?plan=host.patch&scope=security",
    });
    expect(item?.action.href).toBe("/estate/vms/9002/health");
  });

  it("offers no secondary action without patch config, for a node, or with no security updates", async () => {
    const [none] = await collect([row()]);
    expect(none?.secondary).toBeNull();
    const [off] = await collect([row({ patchable: false })]);
    expect(off?.secondary).toBeNull();
    const [node] = await collect([row({ entity: "node:pve-example", patchable: true })]);
    expect(node?.secondary).toBeNull();
    const [reboot] = await collect([
      row({
        patchable: true,
        state: "reboot",
        updates: { pending: 2, security: 0 },
        reboot: { required: true, reason: "new kernel" },
      }),
    ]);
    expect(reboot?.secondary).toBeNull();
  });

  it("changes its fingerprint when the facts change", async () => {
    const [a] = await collect([row()]);
    const [b] = await collect([row({ updates: { pending: 13, security: 4 } })]);
    expect(a?.fingerprint).not.toBe(b?.fingerprint);
  });

  it("clears after a clean collection (end to end through the service)", async () => {
    const store = createMiniStore();
    const records = createHostFactsStore(store);
    let now = new Date("2026-12-12T12:00:00.000Z");
    const service = createHygieneService({
      store,
      port: createStubHosts(["vm:9002"], () => now),
      inventory: stubInventory(),
      clock: () => now,
    });
    await records.append("vm:9002", {
      at: now,
      error: null,
      facts: factsOf("vm:9002", now, {
        updates: { pending: 3, security: 1, items: [], truncated: false },
      }),
    });
    expect(await kind().collect(ctxOf({ now, hygiene: await service.report() }))).toHaveLength(1);
    now = new Date(now.getTime() + 6 * HOUR);
    await records.append("vm:9002", { at: now, error: null, facts: factsOf("vm:9002", now) });
    expect(await kind().collect(ctxOf({ now, hygiene: await service.report() }))).toEqual([]);
  });
});
