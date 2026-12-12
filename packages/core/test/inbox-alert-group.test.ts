// Spec 059 T017: the alert.group Inbox kind, and check.down skipping checks that are members of an
// open group.
import type { HealthCheckView } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { alertGroupFingerprint } from "../src/app/alerts/routing.js";
import type { AlertGroupRecord, AlertRecord } from "../src/app/alerts/types.js";
import { INBOX_KINDS } from "../src/app/inbox/kinds.js";
import type { InboxItem } from "../src/domain/inbox.js";
import { ago, ctxOf, HOUR } from "./support/inbox-fixtures.js";
import { createMiniStore } from "./support/mini-store.js";

const kind = (id: string) => {
  const k = INBOX_KINDS.find((x) => x.id === id);
  if (!k) throw new Error(`no kind ${id}`);
  return k;
};

const group = (over: Partial<AlertGroupRecord> = {}): AlertGroupRecord => ({
  id: "g1",
  version: 1,
  createdAt: ago(HOUR),
  key: "vm:101",
  entity: "vm:101",
  state: "open",
  severity: "critical",
  memberAlerts: ["uptime:a1:1"],
  memberChecks: [],
  openedAt: ago(HOUR).toISOString(),
  closedAt: null,
  lastNotifiedAt: null,
  notifiedSeverity: null,
  ...over,
});

const alert = (over: Partial<AlertRecord> = {}): AlertRecord => ({
  id: "uptime:a1:1",
  version: 1,
  createdAt: ago(HOUR),
  fingerprint: "uptime:a1",
  sender: "uptime",
  name: "disk full",
  status: "firing",
  resolution: null,
  severity: "critical",
  summary: "98% used",
  labels: {},
  entity: "vm:101",
  firstSeen: ago(HOUR).toISOString(),
  lastSeen: ago(60_000).toISOString(),
  resolvedAt: null,
  count: 3,
  senderStartedAt: null,
  groupId: "g1",
  ...over,
});

const check = (over: Partial<HealthCheckView> = {}): HealthCheckView => ({
  id: "demo-checks:ssh",
  source: "demo-checks",
  name: "ssh",
  group: null,
  entity: "vm:101",
  kind: "tcp",
  intervalSec: 60,
  state: "down",
  since: ago(HOUR).toISOString(),
  last: { at: ago(60_000).toISOString(), success: false, durationMs: null, message: "refused" },
  history: [],
  ...over,
});

const seeded = (groups: AlertGroupRecord[], alerts: AlertRecord[]) => {
  const store = createMiniStore();
  for (const g of groups) store.seed("alert-group", g);
  for (const a of alerts) store.seed("alert", a);
  return store;
};

describe("alert.group", () => {
  it("collects nothing without a store or without open groups", async () => {
    expect(await kind("alert.group").collect(ctxOf())).toEqual([]);
    expect(await kind("alert.group").collect(ctxOf({ store: createMiniStore() }))).toEqual([]);
  });

  it("is a Cannot-wait item for a critical group, with the Check: down pill", async () => {
    const g = group();
    const store = seeded([g], [alert()]);
    const items = (await kind("alert.group").collect(ctxOf({ store }))) as InboxItem[];
    expect(items).toHaveLength(1);
    const [item] = items as [InboxItem];
    expect(item.id).toBe("alert.group:g1");
    expect(item.kind).toBe("alert.group");
    expect(item.group).toBe("cannot-wait");
    expect(item.pill).toEqual({ family: "Check", state: "down" });
    expect(item.title).toBe("disk full");
    expect(item.sinceWord).toBe("firing");
    expect(item.fingerprint).toBe(alertGroupFingerprint(g));
    expect(item.action.href).toBe("/estate/vms/101/health");
    expect(item.evidence).toHaveLength(1);
    expect(item.evidence[0]?.fact).toContain("seen 3 times");
    expect(item.evidence[0]?.source).toBe("alerts: uptime");
  });

  it("is This week for a warning group and counts every member in the title", async () => {
    const g = group({
      severity: "warning",
      memberAlerts: ["uptime:a1:1", "uptime:a2:1"],
      memberChecks: ["demo-checks:ssh"],
    });
    const store = seeded(
      [g],
      [
        alert({ severity: "warning" }),
        alert({ id: "uptime:a2:1", name: "load high", severity: "warning" }),
      ],
    );
    const items = (await kind("alert.group").collect(
      ctxOf({ store, health: { checks: [check()], findings: [], metrics: [], sources: [] } }),
    )) as InboxItem[];
    const [item] = items as [InboxItem];
    expect(item.group).toBe("this-week");
    expect(item.title).toBe("3 alerts on VM 101");
    expect(item.evidence).toHaveLength(3);
  });

  it("opens the group's own evidence when the entity has no page", async () => {
    const g = group({ key: "uptime/disk full", entity: null });
    const store = seeded([g], [alert({ entity: null })]);
    const [item] = (await kind("alert.group").collect(ctxOf({ store }))) as [InboxItem];
    expect(item.action.href).toBe("/inbox/alert.group%3Ag1");
  });

  it("skips closed groups and groups with no firing member", async () => {
    const store = seeded(
      [group({ id: "g1", state: "closed" }), group({ id: "g2", memberAlerts: ["uptime:a1:1"] })],
      [alert({ status: "resolved", groupId: "g2" })],
    );
    expect(await kind("alert.group").collect(ctxOf({ store }))).toEqual([]);
  });
});

describe("check.down with an open alert group", () => {
  const health = {
    checks: [check(), check({ id: "demo-checks:other", name: "other" })],
    findings: [],
    metrics: [],
    sources: [],
  };

  it("skips a check that is a member of an open group", async () => {
    const store = seeded([group({ memberChecks: ["demo-checks:ssh"] })], [alert()]);
    const items = (await kind("check.down").collect(ctxOf({ store, health }))) as InboxItem[];
    expect(items.map((i) => i.id)).toEqual(["check.down:demo-checks:other"]);
  });

  it("keeps a check whose group is closed", async () => {
    const store = seeded(
      [group({ state: "closed", memberChecks: ["demo-checks:ssh"] })],
      [alert()],
    );
    const items = (await kind("check.down").collect(ctxOf({ store, health }))) as InboxItem[];
    expect(items).toHaveLength(2);
  });
});
