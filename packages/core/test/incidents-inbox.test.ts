// Spec 066 T001: the Inbox side of incidents: the "Declare incident" suggestion (D3), the alert
// group an open incident holds leaving its own item (D4), and the incident.open kind (D5).
import { describe, expect, it } from "vitest";
import type { AlertGroupRecord, AlertRecord } from "../src/app/alerts/types.js";
import { withIncidentBodies } from "../src/app/inbox/kinds/incident-open.js";
import { INBOX_KINDS } from "../src/app/inbox/kinds.js";
import type { IncidentRecord } from "../src/app/incidents/types.js";
import type { InboxItem } from "../src/domain/inbox.js";
import { ago, ctxOf, HOUR } from "./support/inbox-fixtures.js";
import { createMiniStore } from "./support/mini-store.js";

const kind = (id: string) => {
  const k = INBOX_KINDS.find((x) => x.id === id);
  if (!k) throw new Error(`no kind ${id}`);
  return k;
};

const MIN = 60_000;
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

const alert = (firstSeen: Date, over: Partial<AlertRecord> = {}): AlertRecord => ({
  id: "uptime:a1:1",
  version: 1,
  createdAt: firstSeen,
  fingerprint: "uptime:a1",
  sender: "uptime",
  name: "disk full",
  status: "firing",
  resolution: null,
  severity: "critical",
  summary: "98% used",
  labels: {},
  entity: "vm:101",
  firstSeen: firstSeen.toISOString(),
  lastSeen: ago(MIN).toISOString(),
  resolvedAt: null,
  count: 3,
  senderStartedAt: null,
  groupId: "g1",
  ...over,
});

const incident = (over: Partial<IncidentRecord> = {}): IncidentRecord => ({
  id: "0190c3a0-0000-7000-8000-000000000001",
  version: 1,
  createdAt: ago(10 * MIN),
  title: "Disk full on web",
  severity: "critical",
  status: "open",
  entities: ["vm:101"],
  members: [
    {
      kind: "alert-group",
      id: "g1",
      addedAt: ago(10 * MIN).toISOString(),
      addedBy: { kind: "operator", subject: "op", issuer: "i" },
      auto: false,
    },
  ],
  notes: [],
  plans: [],
  events: [],
  declaredBy: { kind: "operator", subject: "op", issuer: "i" },
  declaredAt: ago(10 * MIN).toISOString(),
  removed: false,
  ...over,
});

const collect = async (id: string, store: ReturnType<typeof createMiniStore>, over = {}) =>
  [...(await kind(id).collect(ctxOf({ store, ...over })))] as InboxItem[];

describe("alert.group suggestion (D3)", () => {
  it("offers Declare incident once a critical alert has been open longer than the threshold", async () => {
    const store = createMiniStore();
    await store.put("alert-group", group());
    await store.put("alert", alert(ago(20 * MIN)));
    const [late] = await collect("alert.group", store);
    expect(late?.secondary).toEqual({
      label: "Declare incident",
      href: "/inbox/alert.group%3Ag1?declare=incident",
    });
    const young = createMiniStore();
    await young.put("alert-group", group());
    await young.put("alert", alert(ago(5 * MIN)));
    expect((await collect("alert.group", young))[0]?.secondary).toBeNull();
  });

  it("follows IP_INCIDENT_SUGGEST_AFTER_MINUTES, and never suggests for a warning", async () => {
    const store = createMiniStore();
    await store.put("alert-group", group());
    await store.put("alert", alert(ago(5 * MIN)));
    const [item] = await collect("alert.group", store, { incidentSuggestAfterMs: 2 * MIN });
    expect(item?.secondary?.label).toBe("Declare incident");
    const warn = createMiniStore();
    await warn.put("alert-group", group({ severity: "warning" }));
    await warn.put("alert", alert(ago(60 * MIN), { severity: "warning" }));
    expect((await collect("alert.group", warn))[0]?.secondary).toBeNull();
  });
});

describe("alert.group suppression (D4)", () => {
  it("a group an open or acknowledged incident holds shows no item of its own", async () => {
    for (const status of ["open", "acknowledged"] as const) {
      const store = createMiniStore();
      await store.put("alert-group", group());
      await store.put("alert", alert(ago(HOUR)));
      await store.put("incident", incident({ status }));
      expect(await collect("alert.group", store)).toEqual([]);
    }
  });

  it("returns when the incident is resolved or deleted", async () => {
    for (const over of [{ status: "resolved" as const }, { removed: true }]) {
      const store = createMiniStore();
      await store.put("alert-group", group());
      await store.put("alert", alert(ago(HOUR)));
      await store.put("incident", incident(over));
      expect(await collect("alert.group", store)).toHaveLength(1);
    }
  });
});

describe("incident.open (D5)", () => {
  it("is a Cannot wait item with the Incident pill, the member alerts as evidence and Acknowledge first", async () => {
    const store = createMiniStore();
    await store.put("alert-group", group());
    await store.put("alert", alert(ago(HOUR)));
    const inc = incident();
    await store.put("incident", inc);
    const [item] = await collect("incident.open", store);
    expect(item).toMatchObject({
      id: `incident.open:${inc.id}`,
      kind: "incident.open",
      group: "cannot-wait",
      pill: { family: "Incident", state: "open" },
      title: "Disk full on web",
      action: { label: "Acknowledge" },
      secondary: { label: "Open incident", href: `/incidents/${inc.id}` },
      since: new Date(inc.declaredAt),
    });
    expect(item?.evidence.map((e) => e.source)).toEqual(["alerts: uptime"]);
    expect(item?.evidence[0]?.fact).toContain("disk full");
  });

  it("an acknowledged incident opens the incident first and offers a plan; a resolved one has no item", async () => {
    const store = createMiniStore();
    await store.put("incident", incident({ status: "acknowledged" }));
    await store.put(
      "incident",
      incident({ id: "0190c3a0-0000-7000-8000-000000000002", status: "resolved" }),
    );
    const items = await collect("incident.open", store);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      pill: { family: "Incident", state: "acknowledged" },
      action: { label: "Open incident" },
      secondary: { label: "Open a plan" },
    });
  });

  it("takes the chart of the first member Inbox item that has one", async () => {
    const store = createMiniStore();
    const chart = { kind: "chart", chart: { title: "disk" } } as unknown as NonNullable<
      InboxItem["body"]
    >;
    const inc = incident({
      members: [
        { ...incident().members[0], kind: "inbox-item", id: "check.down:a" } as never,
        { ...incident().members[0], kind: "inbox-item", id: "storage.will-fill:b" } as never,
      ],
    });
    await store.put("incident", inc);
    const [item] = await collect("incident.open", store);
    const base = (id: string, body?: InboxItem["body"]) =>
      ({ ...(item as InboxItem), id, kind: "other", ...(body ? { body } : {}) }) as InboxItem;
    const out = await withIncidentBodies(
      [item as InboxItem, base("check.down:a"), base("storage.will-fill:b", chart)],
      store,
    );
    expect(out.find((i) => i.kind === "incident.open")?.body).toBe(chart);
  });
});
