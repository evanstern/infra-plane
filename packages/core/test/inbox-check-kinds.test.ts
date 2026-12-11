// Spec 045 T017: the check.down and check.silent Inbox kinds (SPEC 6.2), collected from a health
// report fixture.
import type { HealthCheckView, HealthReportView } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { INBOX_KINDS } from "../src/app/inbox/kinds.js";
import type { InboxItem } from "../src/domain/inbox.js";
import { ago, ctxOf, HOUR } from "./support/inbox-fixtures.js";

const check = (over: Partial<HealthCheckView> = {}): HealthCheckView => ({
  id: "demo-checks:cache",
  source: "demo-checks",
  name: "cache",
  group: "docker-example-01",
  entity: "stack:docker-example-01/cache",
  kind: "tcp",
  intervalSec: 60,
  state: "down",
  since: ago(2 * HOUR).toISOString(),
  last: {
    at: ago(60_000).toISOString(),
    success: false,
    durationMs: null,
    message: "connection refused",
  },
  history: [],
  ...over,
});

const reportOf = (checks: HealthCheckView[], reachable = true): HealthReportView => ({
  checks,
  findings: [],
  metrics: [],
  sources: [
    {
      name: "demo-checks",
      kind: "fake",
      reachable,
      readAt: ago(60_000).toISOString(),
      error: reachable ? null : "timeout",
    },
  ],
});

const kind = (id: string) => {
  const k = INBOX_KINDS.find((x) => x.id === id);
  if (!k) throw new Error(`no kind ${id}`);
  return k;
};
const collect = async (id: string, checks: HealthCheckView[], reachable = true) =>
  [...(await kind(id).collect(ctxOf({ health: reportOf(checks, reachable) })))] as InboxItem[];

describe("registry", () => {
  it("registers check.down (Cannot wait) and check.silent (This week)", () => {
    expect(kind("check.down").group).toBe("cannot-wait");
    expect(kind("check.silent").group).toBe("this-week");
  });
  it("collects nothing without a health report", async () => {
    expect(await kind("check.down").collect(ctxOf())).toEqual([]);
    expect(await kind("check.silent").collect(ctxOf())).toEqual([]);
  });
});

describe("check.down", () => {
  it("is one Cannot-wait item per down check, with the Check: down pill", async () => {
    const items = await collect("check.down", [
      check(),
      check({ id: "demo-checks:ok", name: "ok", state: "up" }),
      check({ id: "demo-checks:flap", name: "flap", state: "flapping" }),
      check({ id: "demo-checks:quiet", name: "quiet", state: "silent" }),
    ]);
    expect(items).toHaveLength(1);
    const [item] = items as [InboxItem];
    expect(item.id).toBe("check.down:demo-checks:cache");
    expect(item.kind).toBe("check.down");
    expect(item.group).toBe("cannot-wait");
    expect(item.pill).toEqual({ family: "Check", state: "down" });
    expect(item.sinceWord).toBe("down");
    expect(item.since?.toISOString()).toBe(ago(2 * HOUR).toISOString());
    expect(item.title).toContain("cache");
    expect(item.rankReason).toMatch(/^Cannot wait: /);
  });

  it("opens the entity's Health tab", async () => {
    const stack = (await collect("check.down", [check()]))[0] as InboxItem;
    expect(stack.action.href).toBe("/estate/stacks/docker-example-01%2Fcache/health");
    expect(stack.entity.href).toBe("/estate/stacks/docker-example-01%2Fcache");
    const vm = (
      await collect("check.down", [check({ id: "demo-checks:ssh", entity: "vm:9001" })])
    )[0] as InboxItem;
    expect(vm.action.href).toBe("/estate/vms/9001/health");
    expect(vm.entity).toMatchObject({ kind: "vm", id: "9001" });
    const node = (
      await collect("check.down", [check({ id: "demo-checks:n", entity: "node:node-example-01" })])
    )[0] as InboxItem;
    expect(node.action.href).toBe("/estate/nodes/node-example-01/health");
  });

  it("falls back to the check in the report when the entity has no page", async () => {
    for (const entity of [null, "host:docker-example-02"]) {
      const item = (await collect("check.down", [check({ entity })]))[0] as InboxItem;
      expect(item.action.href).toBe("/estate/reports/health#demo-checks%3Acache");
    }
  });

  it("names the VM from the inventory when it knows it", async () => {
    const ctx = ctxOf({
      health: reportOf([check({ id: "demo-checks:ssh", entity: "vm:9001" })]),
      inventory: {
        nodes: [],
        vms: [{ ref: { vmid: 9001, node: "n1" }, name: "demo-web", status: "running" }] as never,
        confirmedAt: ago(HOUR),
        stale: false,
      },
    });
    const item = (await kind("check.down").collect(ctx))[0] as InboxItem;
    expect(item.entity.name).toBe("demo-web");
  });

  it("carries the last result as evidence, and marks it stale when its source is unreachable", async () => {
    const fresh = (await collect("check.down", [check()]))[0] as InboxItem;
    expect(fresh.evidence.length).toBeGreaterThan(0);
    expect(fresh.evidence[0]?.fact).toContain("connection refused");
    expect(fresh.evidence[0]?.source).toBe("health: demo-checks");
    expect(fresh.evidence.every((e) => !e.stale)).toBe(true);
    expect(fresh.report).toEqual({ label: "Health report", href: "/estate/reports/health" });
    const stale = (await collect("check.down", [check()], false))[0] as InboxItem;
    expect(stale.evidence.every((e) => e.stale)).toBe(true);
  });

  it("changes its fingerprint when the check goes down again, not when it is read again", async () => {
    const a = (await collect("check.down", [check()]))[0] as InboxItem;
    const same = (await collect("check.down", [check({ history: [] })]))[0] as InboxItem;
    const again = (
      await collect("check.down", [check({ since: ago(HOUR).toISOString() })])
    )[0] as InboxItem;
    expect(same.fingerprint).toBe(a.fingerprint);
    expect(again.fingerprint).not.toBe(a.fingerprint);
  });
});

describe("check.silent", () => {
  const silent = check({
    id: "demo-checks:scratch",
    name: "scratch",
    state: "silent",
    since: ago(3 * HOUR).toISOString(),
    last: null,
  });
  it("is one This-week item per silent check, with the Check: silent pill", async () => {
    const items = await collect("check.silent", [silent, check()]);
    expect(items).toHaveLength(1);
    const [item] = items as [InboxItem];
    expect(item.id).toBe("check.silent:demo-checks:scratch");
    expect(item.group).toBe("this-week");
    expect(item.pill).toEqual({ family: "Check", state: "silent" });
    expect(item.sinceWord).toBe("silent");
    expect(item.rankReason).toMatch(/^This week: /);
  });

  it("opens the check in the report", async () => {
    const item = (await collect("check.silent", [silent]))[0] as InboxItem;
    expect(item.action).toEqual({
      label: "Open the check",
      href: "/estate/reports/health#demo-checks%3Ascratch",
    });
  });

  it("has no since time when the monitor never reported", async () => {
    const item = (await collect("check.silent", [{ ...silent, since: null }]))[0] as InboxItem;
    expect(item.since).toBeNull();
  });
});
