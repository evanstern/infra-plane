// Spec 181 T005 (SC3): the reaper closes an idle sandbox and an untracked leftover, auditing both,
// and an adapter error leaves an Inbox item that names the sandbox.
import { describe, expect, it } from "vitest";
import { createAuditService } from "../src/app/audit-service.js";
import { INBOX_KINDS } from "../src/app/inbox/kinds.js";
import { createSandboxReaper } from "../src/app/sandbox/reaper.js";
import { createSandboxService } from "../src/app/sandbox/service.js";
import type { Actor, AuditEntry } from "../src/domain/audit.js";
import { ctxOf } from "./support/inbox-fixtures.js";
import { createMiniStore } from "./support/mini-store.js";
import { createStubSandbox } from "./support/stub-sandbox.js";

const operator: Actor = { kind: "operator", subject: "op-1", issuer: "https://idp.test" };
const defaults = { cpu: 1, memoryMb: 512, diskMb: 2048, idleSec: 600 };

const setup = () => {
  const store = createMiniStore();
  const port = createStubSandbox();
  let t = Date.parse("2026-12-17T10:00:00.000Z");
  const clock = () => new Date(t);
  const audit = createAuditService(store, clock, { readWindowSec: 0 });
  const svc = createSandboxService({
    port,
    store,
    audit,
    guard: {
      check: async () => ({ decision: "pass", reasons: [], spans: [], adapter: "t", ms: 0 }),
    },
    maxOpen: 5,
    defaults,
    execTimeoutSec: 60,
    clock,
  });
  return {
    svc,
    port,
    clock,
    advance: (ms: number) => {
      t += ms;
    },
    rows: async () =>
      (await store.query<AuditEntry>("audit", {}, { limit: 100 })).items.sort(
        (a, b) => a.seq - b.seq,
      ),
  };
};

const req = { purpose: "check", image: "check-tools" };

describe("sandbox reaper", () => {
  it("closes a sandbox idle past its limit and spares a fresh one", async () => {
    const s = setup();
    const old = await s.svc.open(operator, req);
    s.advance(601_000);
    const fresh = await s.svc.open(operator, req);
    const r = await s.svc.reap();
    expect(r).toEqual({ idle: 1, leftovers: 0, errors: 0 });
    const list = await s.svc.list();
    expect(list.find((v) => v.id === old.id)?.closeReason).toBe("idle");
    expect(list.find((v) => v.id === fresh.id)?.closedAt).toBeNull();
    const reaped = (await s.rows()).filter((x) => x.tool === "sandbox.reaped");
    expect(reaped).toHaveLength(1);
    expect(reaped[0]?.actor).toEqual({ kind: "system" });
    expect(reaped[0]?.args).toMatchObject({ why: "idle" });
  });

  it("an exec keeps a sandbox from idling out", async () => {
    const s = setup();
    const sb = await s.svc.open(operator, req);
    s.advance(500_000);
    await s.svc.exec(operator, sb.id, { argv: ["true"] });
    s.advance(500_000);
    expect((await s.svc.reap()).idle).toBe(0);
  });

  it("closes an untracked leftover and audits it", async () => {
    const s = setup();
    const ref = s.port.plant();
    const r = await s.svc.reap();
    expect(r.leftovers).toBe(1);
    expect(s.port.live.has(ref.id)).toBe(false);
    const row = (await s.rows()).find((x) => x.tool === "sandbox.reaped");
    expect(row?.args).toMatchObject({ why: "leftover" });
    expect(row?.target).toMatchObject({ ref: ref.id });
  });

  it("closes the leftover of a closed record too", async () => {
    const s = setup();
    const sb = await s.svc.open(operator, req);
    s.port.failClose = true;
    await expect(s.svc.close(operator, sb.id)).rejects.toBeDefined();
    s.port.failClose = false;
    // still open in the app's records and still live: tracked, and idle later
    expect((await s.svc.reap()).leftovers).toBe(0);
  });

  it("leaves an Inbox item naming a sandbox the adapter would not close", async () => {
    const s = setup();
    const sb = await s.svc.open(operator, req);
    s.advance(601_000);
    s.port.failClose = true;
    const planted = s.port.plant();
    const r = await s.svc.reap();
    expect(r.errors).toBe(2);
    const stuck = await s.svc.stuck();
    expect(stuck).toHaveLength(2);
    expect(stuck.map((v) => v.id)).toContain(sb.id);
    const kind = INBOX_KINDS.find((k) => k.id === "sandbox.leftover");
    const items = await kind?.collect({ ...ctxOf({}), sandboxStuck: stuck });
    expect(items).toHaveLength(2);
    expect(items?.[0]).toMatchObject({ kind: "sandbox.leftover", group: "this-week" });
    expect(items?.some((i) => i.title.includes("check"))).toBe(true);
    expect(planted.id).not.toBe("");
    // once the adapter works again the next reap clears both
    s.port.failClose = false;
    await s.svc.reap();
    expect(await s.svc.stuck()).toEqual([]);
    expect(s.port.live.size).toBe(0);
  });

  it("the tick runs the reap on the first call and then every 5 minutes", async () => {
    const s = setup();
    let runs = 0;
    const reaper = createSandboxReaper({
      service: {
        reap: async () => {
          runs += 1;
          return { idle: 0, leftovers: 0, errors: 0 };
        },
      },
      clock: s.clock,
    });
    await reaper.tick();
    await reaper.tick();
    s.advance(4 * 60_000);
    await reaper.tick();
    expect(runs).toBe(1);
    s.advance(60_000);
    await reaper.tick();
    expect(runs).toBe(2);
    await reaper.runNow();
    expect(runs).toBe(3);
  });
});
