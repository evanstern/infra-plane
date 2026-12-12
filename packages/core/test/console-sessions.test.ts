// T009: the console session service (spec 062): operator only, one session per VM per operator,
// idle timeout, audited open and close, no frames recorded.
import { describe, expect, it } from "vitest";
import { createAuditService } from "../src/app/audit-service.js";
import {
  CONSOLE_IDLE_MS,
  ConsoleError,
  type ConsoleSessions,
  createConsoleSessions,
} from "../src/app/console-sessions.js";
import type { Actor, AuditEntry } from "../src/domain/audit.js";
import type { ConsoleHandle, ConsoleStream } from "../src/ports/hypervisor.js";
import { agent, operator } from "./support/harness.js";
import { createMiniStore } from "./support/mini-store.js";
import { createStubHypervisor, portError } from "./support/stub-hypervisor.js";

const other: Actor = { kind: "operator", subject: "op-2", issuer: "https://idp.test" };

/** A console stream a test drives by hand. */
const fakeStream = () => {
  const sent: Uint8Array[] = [];
  let onMsg: ((d: Uint8Array) => void) | null = null;
  let onClose: ((r: string | null) => void) | null = null;
  let closed = false;
  const stream: ConsoleStream = {
    send: (d) => {
      sent.push(d);
    },
    onMessage: (l) => {
      onMsg = l;
    },
    onClose: (l) => {
      onClose = l;
    },
    close: () => {
      closed = true;
    },
  };
  return {
    stream,
    sent,
    isClosed: () => closed,
    emit: (d: Uint8Array) => onMsg?.(d),
    remoteClose: (r: string | null) => onClose?.(r),
  };
};

const setup = (over: { connect?: () => Promise<ConsoleStream> } = {}) => {
  const hv = createStubHypervisor();
  hv.caps = { ...hv.caps, console: true };
  const store = createMiniStore();
  let t = Date.parse("2026-01-01T00:00:00.000Z");
  const clock = () => new Date(t);
  const audit = createAuditService(store, clock);
  const timers: { fn: () => void; at: number; live: boolean }[] = [];
  const streams: ReturnType<typeof fakeStream>[] = [];
  const handles: { closed: boolean }[] = [];
  hv.consoleOpener = async () => {
    const fs = fakeStream();
    streams.push(fs);
    const h = { closed: false };
    handles.push(h);
    const handle: ConsoleHandle = {
      connect: over.connect ?? (async () => fs.stream),
      close: async () => {
        h.closed = true;
      },
    };
    return handle;
  };
  const sessions: ConsoleSessions = createConsoleSessions({
    hypervisor: hv,
    audit,
    clock,
    timers: {
      set: (fn, ms) => {
        const rec = { fn, at: t + ms, live: true };
        timers.push(rec);
        return rec;
      },
      clear: (h) => {
        (h as { live: boolean }).live = false;
      },
    },
  });
  return {
    hv,
    sessions,
    streams,
    handles,
    advance: (ms: number) => {
      t += ms;
      for (const rec of [...timers]) {
        if (rec.live && rec.at <= t) {
          rec.live = false;
          rec.fn();
        }
      }
    },
    entries: async () =>
      (await store.query<AuditEntry>("audit", {}, { limit: 100 })).items.sort(
        (a, b) => a.seq - b.seq,
      ),
  };
};

const codeOf = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
  } catch (e) {
    if (e instanceof ConsoleError) return e.code;
    throw e;
  }
  return "no error";
};

const tick = () => new Promise<void>((r) => setTimeout(r, 0));

describe("console open", () => {
  it("opens for an operator on a running VM and audits console.open", async () => {
    const s = setup();
    const session = await s.sessions.open(operator, 101);
    expect(session.vmid).toBe(101);
    expect(session.view().closed).toBeNull();
    const [e] = await s.entries();
    expect(e).toMatchObject({
      tool: "console.open",
      surface: "ui",
      outcome: "succeeded",
      actor: operator,
      target: { vmid: 101 },
    });
  });

  it("holds a frame that arrives before the caller attaches its listener, then replays it", async () => {
    const fs = fakeStream();
    const greeting = new TextEncoder().encode("RFB 003.008\n");
    const stream: ConsoleStream = {
      ...fs.stream,
      onMessage: (l) => {
        fs.stream.onMessage(l);
        l(greeting);
      },
    };
    const s = setup({ connect: async () => stream });
    const session = await s.sessions.open(operator, 101);
    const got: Uint8Array[] = [];
    session.onMessage((d) => got.push(d));
    expect(got).toEqual([greeting]);
  });

  it("refuses a non-operator before touching the hypervisor", async () => {
    const s = setup();
    expect(await codeOf(s.sessions.open(agent, 101))).toBe("forbidden");
    expect(s.streams).toHaveLength(0);
  });

  it("refuses a second console of the same operator on the same VM (console.busy)", async () => {
    const s = setup();
    s.hv.patchVm(102, { status: "running" });
    const a = await s.sessions.open(operator, 101);
    expect(await codeOf(s.sessions.open(operator, 101))).toBe("console.busy");
    // another operator, and the same operator on another VM, are fine
    await s.sessions.open(other, 101);
    await s.sessions.open(operator, 102);
    await a.close("operator");
    await s.sessions.open(operator, 101);
  });

  it("refuses a stopped VM and an unknown one", async () => {
    const s = setup();
    expect(await codeOf(s.sessions.open(operator, 102))).toBe("console.unavailable");
    expect(await codeOf(s.sessions.open(operator, 999))).toBe("not-found");
    expect(s.streams).toHaveLength(0);
  });

  it("refuses when the adapter has no console", async () => {
    const s = setup();
    s.hv.caps = { ...s.hv.caps, console: false };
    expect(await codeOf(s.sessions.open(operator, 101))).toBe("console.unavailable");
  });

  it("maps a refused console sign-in to console.unavailable and releases the slot", async () => {
    const s = setup();
    s.hv.consoleOpener = async () => {
      throw portError("Forbidden", "sign-in refused");
    };
    expect(await codeOf(s.sessions.open(operator, 101))).toBe("console.unavailable");
    const entries = await s.entries();
    expect(entries.map((e) => [e.tool, e.outcome])).toEqual([["console.open", "refused"]]);
  });

  it("maps console-auth-failed seen while opening to console.unavailable", async () => {
    const s = setup();
    s.hv.consoleOpener = async () => ({
      connect: async () => {
        const inner = fakeStream();
        return {
          ...inner.stream,
          onClose: (l) => {
            queueMicrotask(() => l("console-auth-failed"));
          },
        } satisfies ConsoleStream;
      },
      close: async () => undefined,
    });
    expect(await codeOf(s.sessions.open(operator, 101))).toBe("console.unavailable");
    expect((await s.entries()).map((e) => e.tool)).toEqual(["console.open"]);
    expect((await s.entries())[0]?.outcome).toBe("refused");
  });

  it("maps a failed connect to console.unavailable", async () => {
    const s = setup({
      connect: async () => {
        throw portError("Invalid", "handshake failed");
      },
    });
    expect(await codeOf(s.sessions.open(operator, 101))).toBe("console.unavailable");
    expect(s.sessions.active()).toEqual([]);
  });
});

describe("console open, hypervisor down", () => {
  it("reports an unreachable hypervisor as unreachable", async () => {
    const s = setup();
    s.hv.consoleOpener = async () => {
      throw portError("Unreachable", "no route");
    };
    expect(await codeOf(s.sessions.open(operator, 101))).toBe("unreachable");
  });
});

describe("console traffic and close", () => {
  it("pipes bytes both ways and never records them", async () => {
    const s = setup();
    const session = await s.sessions.open(operator, 101);
    const got: Uint8Array[] = [];
    session.onMessage((d) => got.push(d));
    session.send(new TextEncoder().encode("TYPED-SECRET"));
    s.streams[0]?.emit(new TextEncoder().encode("SCREEN-BYTES"));
    expect(s.streams[0]?.sent).toHaveLength(1);
    expect(got).toHaveLength(1);
    await session.close("operator");
    expect(JSON.stringify(await s.entries())).not.toMatch(/TYPED-SECRET|SCREEN-BYTES/);
  });

  it("closes on request: audits console.close with reason and duration, once", async () => {
    const s = setup();
    const session = await s.sessions.open(operator, 101);
    const reasons: (string | null)[] = [];
    session.onClose((r) => reasons.push(r));
    s.advance(42_000);
    await session.close("operator");
    await session.close("operator");
    expect(reasons).toEqual(["operator"]);
    expect(s.streams[0]?.isClosed()).toBe(true);
    expect(s.handles[0]?.closed).toBe(true);
    const closes = (await s.entries()).filter((e) => e.tool === "console.close");
    expect(closes).toHaveLength(1);
    expect(closes[0]).toMatchObject({
      outcome: "succeeded",
      actor: operator,
      target: { vmid: 101 },
      args: { reason: "operator", durationSec: 42 },
    });
    expect(session.view().reason).toBe("operator");
    expect(session.view().closed).not.toBeNull();
  });

  it("closes after 15 minutes without traffic, and traffic resets the clock", async () => {
    const s = setup();
    expect(CONSOLE_IDLE_MS).toBe(15 * 60_000);
    const session = await s.sessions.open(operator, 101);
    s.advance(14 * 60_000);
    session.send(new Uint8Array([1]));
    s.advance(14 * 60_000);
    expect(session.view().closed).toBeNull();
    s.streams[0]?.emit(new Uint8Array([2]));
    s.advance(14 * 60_000);
    expect(session.view().closed).toBeNull();
    s.advance(60_000 + 1);
    await tick();
    expect(session.view().reason).toBe("idle");
    const close = (await s.entries()).find((e) => e.tool === "console.close");
    expect(close?.args).toMatchObject({ reason: "idle" });
  });

  it("records vm-stopped when the hypervisor ends the stream so", async () => {
    const s = setup();
    const session = await s.sessions.open(operator, 101);
    s.streams[0]?.remoteClose("vm-stopped");
    await tick();
    expect(session.view().reason).toBe("vm-stopped");
    expect(s.handles[0]?.closed).toBe(true);
  });

  it("records any other remote end as error", async () => {
    const s = setup();
    const session = await s.sessions.open(operator, 101);
    s.streams[0]?.remoteClose("handshake-timeout");
    await tick();
    expect(session.view().reason).toBe("error");
  });

  it("lists open sessions and frees the slot on close", async () => {
    const s = setup();
    const session = await s.sessions.open(operator, 101);
    expect(s.sessions.active().map((v) => v.vmid)).toEqual([101]);
    await session.close("operator");
    expect(s.sessions.active()).toEqual([]);
  });
});
