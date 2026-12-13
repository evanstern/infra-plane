// Spec 111 SC2: the cert family. Planning shows the exact commands and the item's not-after;
// nothing runs before approval; apply is operator only; a stale fingerprint is refused; a renewal
// whose commands exit 0 but whose not-after did not move fails; success records timeline and audit.
import { PLAN_ACTIONS } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { createExpiryService } from "../src/app/expiry/service.js";
import { createAuditEventSource } from "../src/app/timeline-audit.js";
import { isGateError, type PlanRecord } from "../src/domain/plan.js";
import { RISKY_ACTIONS } from "../src/domain/risk.js";
import { PortError } from "../src/index.js";
import { agentCaller, type Harness, makeHarness, opCaller, operator } from "./support/harness.js";
import { createStubCertRenewal, type StubCertRenewal } from "./support/stub-cert-renewal.js";
import { certItem, createStubExpiry, DAY } from "./support/stub-expiry.js";

const START = Date.parse("2026-01-01T00:00:00.000Z");
const ITEM_ID = "tls-a:certificate:www.example.internal:443";

interface Setup {
  h: Harness;
  port: StubCertRenewal;
  source: ReturnType<typeof createStubExpiry>;
  expiry: ReturnType<typeof createExpiryService>;
}

const setup = async (opts: { withEntry?: boolean } = {}): Promise<Setup> => {
  const source = createStubExpiry("tls-a", [
    certItem("tls-a", "www.example.internal", new Date(START + 3 * DAY), "vm:101"),
    certItem("tls-a", "other.example.internal", new Date(START + 50 * DAY)),
  ]);
  const port = createStubCertRenewal(
    source,
    { id: "www", item: opts.withEntry === false ? "none" : ITEM_ID },
    new Date(START + 90 * DAY),
  );
  // The expiry service shares the harness's store and clock; the gate reaches it late.
  const holder: { svc?: ReturnType<typeof createExpiryService> } = {};
  const h = makeHarness({
    cert: {
      port,
      expiry: {
        report: () => (holder.svc as NonNullable<typeof holder.svc>).report(),
        recheck: (id, d) => (holder.svc as NonNullable<typeof holder.svc>).recheck(id, d),
      },
    },
  });
  const expiry = createExpiryService({ store: h.store, clock: h.now, sources: [source] });
  holder.svc = expiry;
  await expiry.collect(new Date(START + 60_000));
  return { h, port, source, expiry };
};

const codeOf = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
  } catch (e) {
    if (isGateError(e)) return e.code;
    throw e;
  }
  return "no error";
};

const plan = (s: Setup, caller = opCaller, item = ITEM_ID) =>
  s.h.gate.planChange(caller, { action: "cert.renew", params: { item } });

const approveAndApply = async (s: Setup, p: PlanRecord): Promise<PlanRecord> => {
  const approved = await s.h.gate.approve(operator, "Op", p.id, p.version);
  const applied = await s.h.gate.applyChange(opCaller, approved.id, { waitSec: 5 });
  await s.h.gate.idle();
  return s.h.gate.getPlan(applied.id);
};

describe("cert.renew in the tables", () => {
  it("is the last plan action and unguarded by a safety snapshot", () => {
    expect(PLAN_ACTIONS.at(-4)).toBe("cert.renew");
    expect(RISKY_ACTIONS["cert.renew"]).toBe(false);
  });
});

describe("planning cert.renew", () => {
  it("shows host, account, the exact argv lists and the current not-after, and runs nothing", async () => {
    const s = await setup();
    const p = await plan(s);
    expect(p.status).toBe("pending");
    expect(p.vmid).toBe(101);
    expect(p.target).toMatchObject({
      kind: "cert-renewal",
      renewalId: "www",
      item: ITEM_ID,
      entity: "vm:101",
      account: "runbook",
      name: "www.example.internal:443",
    });
    const preview = p.previews?.[0];
    expect(preview?.kind).toBe("cert-renewal");
    expect(preview?.text).toContain("host: vm:101");
    expect(preview?.text).toContain("'certbot' 'renew'");
    expect(preview?.text).toContain("'systemctl' 'reload' 'nginx'");
    expect(preview?.text).toContain(new Date(START + 3 * DAY).toISOString());
    expect(p.fingerprint).toMatchObject({ notAfter: new Date(START + 3 * DAY).toISOString() });
    expect(p.steps.map((x) => x.kind)).toEqual(["cert.renew"]);
    expect(s.port.runs).toEqual([]);
  });

  it("refuses an item no entry covers, an unknown item and a non-certificate", async () => {
    const s = await setup();
    expect(await codeOf(plan(s, opCaller, "tls-a:certificate:other.example.internal:443"))).toBe(
      "unsupported",
    );
    s.port.entries.set("ghost", {
      ...[...s.port.entries.values()][0]!,
      id: "ghost",
      item: "no:such",
    });
    expect(await codeOf(plan(s, opCaller, "no:such"))).toBe("bad-input");
    expect(await codeOf(s.h.gate.planChange(opCaller, { action: "cert.renew", params: {} }))).toBe(
      "bad-input",
    );
  });

  it("is refused as unsupported when renewal is off (no port wired)", async () => {
    const h = makeHarness();
    expect(
      await codeOf(h.gate.planChange(opCaller, { action: "cert.renew", params: { item: "x" } })),
    ).toBe("unsupported");
  });

  it("a host that is not a host-access entity fails that plan with a clear message", async () => {
    const s = await setup();
    s.port.preview = async () => {
      throw new PortError(
        "NotFound",
        "the host vm:101 is not a host-access entity with a runbook account",
      );
    };
    const err = await plan(s).then(
      () => null,
      (e: unknown) => e as Error,
    );
    expect(isGateError(err) && err.code).toBe("unsupported");
    expect(err?.message).toMatch(/not a host-access entity/);
  });
});

describe("operator only", () => {
  it("an agent may plan one but cannot apply it, and nothing runs", async () => {
    const s = await setup();
    const p = await plan(s, agentCaller);
    const approved = await s.h.gate.approve(operator, "Op", p.id, p.version);
    expect(await codeOf(s.h.gate.applyChange(agentCaller, approved.id, { waitSec: 1 }))).toBe(
      "not-operator",
    );
    expect(s.port.runs).toEqual([]);
  });

  it("runs nothing while the plan is pending or approved, only on apply", async () => {
    const s = await setup();
    const p = await plan(s);
    await s.h.gate.approve(operator, "Op", p.id, p.version);
    expect(s.port.runs).toEqual([]);
  });
});

describe("applying cert.renew", () => {
  it("runs once, re-checks the item, and succeeds when not-after moved", async () => {
    const s = await setup();
    const done = await approveAndApply(s, await plan(s));
    expect(s.port.runs).toEqual(["www"]);
    expect(done.status).toBe("applied");
    expect(done.outcome).toBe("succeeded");
    expect(done.steps[0]?.message).toContain(new Date(START + 90 * DAY).toISOString());
    const item = (await s.expiry.report()).items.find((i) => i.id === ITEM_ID);
    expect(item?.notAfter).toBe(new Date(START + 90 * DAY).toISOString());
  });

  it("commands that exit 0 with the old not-after still served fail, naming the date", async () => {
    const s = await setup();
    s.port.effect = false;
    const done = await approveAndApply(s, await plan(s));
    expect(done.outcome).toBe("failed");
    expect(done.steps[0]?.message).toBe(
      `the commands exited 0 but the certificate still expires ${new Date(START + 3 * DAY).toISOString()}`,
    );
  });

  it("a non-zero renew fails and says reload did not run; a non-zero reload fails too", async () => {
    const s = await setup();
    s.port.steps = [{ name: "renew", exitCode: 4, outputTail: "no" }];
    const a = await approveAndApply(s, await plan(s));
    expect(a.outcome).toBe("failed");
    expect(a.steps[0]?.message).toMatch(/renew command exited with code 4; reload did not run/);
    const s2 = await setup();
    s2.port.steps = [
      { name: "renew", exitCode: 0, outputTail: "" },
      { name: "reload", exitCode: 1, outputTail: "" },
    ];
    const b = await approveAndApply(s2, await plan(s2));
    expect(b.outcome).toBe("failed");
    expect(b.steps[0]?.message).toMatch(/reload command exited with code 1/);
  });

  it("a lost link is unknown; a refused account is failed", async () => {
    const s = await setup();
    s.port.failWith = new PortError("Unreachable", "the host could not be reached");
    expect((await approveAndApply(s, await plan(s))).outcome).toBe("unknown");
    const s2 = await setup();
    s2.port.failWith = new PortError("Forbidden", "the host refused the runbook account");
    expect((await approveAndApply(s2, await plan(s2))).outcome).toBe("failed");
  });

  it("a certificate renewed elsewhere since the plan is drift, so nothing runs", async () => {
    const s = await setup();
    const p = await plan(s);
    const approved = await s.h.gate.approve(operator, "Op", p.id, p.version);
    s.source.items = s.source.items.map((i) =>
      i.id === ITEM_ID ? { ...i, notAfter: new Date(START + 60 * DAY) } : i,
    );
    await s.expiry.collect(new Date(START + 60_000));
    expect(await codeOf(s.h.gate.applyChange(opCaller, approved.id, { waitSec: 1 }))).not.toBe(
      "no error",
    );
    expect(s.port.runs).toEqual([]);
    const after = await s.h.gate.getPlan(p.id);
    expect(after.status).toBe("invalid");
  });

  it("an edited entry (other commands) is drift too", async () => {
    const s = await setup();
    const p = await plan(s);
    const approved = await s.h.gate.approve(operator, "Op", p.id, p.version);
    const e = s.port.entries.get("www");
    if (e) s.port.entries.set("www", { ...e, renew: ["other", "tool"] });
    expect(await codeOf(s.h.gate.applyChange(opCaller, approved.id, { waitSec: 1 }))).not.toBe(
      "no error",
    );
    expect(s.port.runs).toEqual([]);
  });

  it("records audit entries and a cert.renewed timeline event without any command output", async () => {
    const s = await setup();
    s.port.steps = [
      { name: "renew", exitCode: 0, outputTail: "SECRET-LOOKING-OUTPUT-1234" },
      { name: "reload", exitCode: 0, outputTail: "" },
    ];
    const done = await approveAndApply(s, await plan(s));
    const entries = await s.h.auditEntries();
    expect(JSON.stringify(entries)).not.toContain("SECRET-LOOKING-OUTPUT-1234");
    expect(entries.map((e) => e.tool)).toEqual(
      expect.arrayContaining(["apply_change.intent", "apply_change.outcome"]),
    );
    const outcome = entries.find((e) => e.tool === "apply_change.outcome");
    expect(outcome?.target).toMatchObject({
      kind: "cert-renewal",
      name: "www.example.internal:443",
    });
    const src = createAuditEventSource(s.h.store);
    const { events } = await src.list({ limit: 50 });
    const renewed = events.find((e) => e.kind === "cert.renewed");
    expect(renewed?.outcome).toBe("ok");
    expect(renewed?.summary).toContain("www.example.internal:443");
    expect(renewed?.link).toBe(`/plans/${encodeURIComponent(done.id)}`);
    expect(renewed?.entity).toBe("vm:101");
  });
});
