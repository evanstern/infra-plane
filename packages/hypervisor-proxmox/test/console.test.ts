import { describe, expect, it } from "vitest";
import { createProxmoxHypervisor } from "../src/index.js";
import {
  FIXTURE_AUTH_TICKET,
  FIXTURE_CONSOLE_PASSWORD,
  FIXTURE_CONSOLE_USER,
  FIXTURE_CSRF,
  FIXTURE_SERVER_INIT,
  FIXTURE_TOKEN_ID,
  FIXTURE_TOKEN_SECRET,
  startPveFixture,
} from "./fixtures/pve-fixture-server.js";

const setup = async (password = FIXTURE_CONSOLE_PASSWORD) => {
  const fixture = await startPveFixture();
  const hv = createProxmoxHypervisor({
    baseUrl: fixture.baseUrl,
    tokenId: FIXTURE_TOKEN_ID,
    tokenSecret: FIXTURE_TOKEN_SECRET,
    console: { user: FIXTURE_CONSOLE_USER, password },
  });
  return { fixture, hv };
};
const a = (vmid: number) => ({ node: "pve-a", vmid });
const text = (d: Uint8Array) => Buffer.from(d).toString("latin1");

/** Collects frames and lets a test wait for the next one. */
const tap = (stream: {
  onMessage(l: (d: Uint8Array) => void): void;
  onClose(l: (r: string | null) => void): void;
}) => {
  const frames: Buffer[] = [];
  const waiters: (() => void)[] = [];
  let closeReason: string | null | undefined;
  stream.onMessage((d) => {
    frames.push(Buffer.from(d));
    for (const w of waiters.splice(0)) w();
  });
  stream.onClose((r) => {
    closeReason = r;
    for (const w of waiters.splice(0)) w();
  });
  const next = async (n: number): Promise<Buffer> => {
    const deadline = Date.now() + 5_000;
    while (frames.length < n) {
      if (Date.now() > deadline) throw new Error(`no frame ${n}`);
      await new Promise<void>((r) => {
        waiters.push(r);
        setTimeout(r, 50);
      });
    }
    return frames[n - 1] ?? Buffer.alloc(0);
  };
  return { frames, next, closed: () => closeReason };
};

describe("proxmox console (fixture; unverified against a live host)", () => {
  it("logs in as the console user, opens a vnc proxy and pipes the socket", async () => {
    const { fixture, hv } = await setup();
    try {
      const handle = await hv.openConsole?.(a(101));
      expect(fixture.consoleLogins).toEqual([FIXTURE_CONSOLE_USER]);
      expect(fixture.bodies.get("POST /nodes/pve-a/qemu/101/vncproxy")).toBe("websocket=1");
      const stream = await handle?.connect();
      if (!stream) throw new Error("no stream");
      const t = tap(stream);
      expect(text(await t.next(1))).toBe("RFB 003.008\n");
      stream.send(Buffer.from("RFB 003.008\n"));
      expect([...(await t.next(2))]).toEqual([1, 1]);
      stream.send(Uint8Array.of(1));
      expect([...(await t.next(3))]).toEqual([0, 0, 0, 0]);
      stream.send(Uint8Array.of(1));
      expect(text(await t.next(4))).toBe(FIXTURE_SERVER_INIT);
      stream.send(Buffer.from("hi"));
      expect(text(await t.next(5))).toBe("ECHO:hi");

      // The upgrade carried the auth cookie and the session's ticket; the browser side got neither.
      const up = fixture.upgrades[0];
      expect(up?.cookie).toBe(`PVEAuthCookie=${encodeURIComponent(FIXTURE_AUTH_TICKET)}`);
      expect(up?.url).toMatch(
        /^\/api2\/json\/nodes\/pve-a\/qemu\/101\/vncwebsocket\?port=\d+&vncticket=/,
      );
      expect(up?.protocols).toBe("binary");
      const seen = Buffer.concat(t.frames).toString("latin1");
      for (const secret of [
        ...fixture.vncTickets,
        FIXTURE_AUTH_TICKET,
        FIXTURE_CSRF,
        FIXTURE_CONSOLE_PASSWORD,
        FIXTURE_TOKEN_SECRET,
      ]) {
        expect(seen.includes(secret)).toBe(false);
      }
      expect(JSON.stringify(handle)).not.toContain(FIXTURE_CONSOLE_PASSWORD);

      await handle?.close();
      expect(t.closed()).toBe("closed");
      await handle?.close();
    } finally {
      await fixture.close();
    }
  });

  it("refuses with Forbidden and no credential in the message when the console sign-in fails", async () => {
    const { fixture, hv } = await setup("wrong-password-value");
    try {
      const err = await hv.openConsole?.(a(101)).then(
        () => null,
        (e: unknown) => e as { code: string; message: string },
      );
      expect(err?.code).toBe("Forbidden");
      expect(err?.message).not.toContain("wrong-password-value");
      expect(fixture.upgrades).toEqual([]);
    } finally {
      await fixture.close();
    }
  });

  it("answers Conflict for a stopped VM and NotFound for a missing one, before signing in", async () => {
    const { fixture, hv } = await setup();
    try {
      await expect(hv.openConsole?.(a(102))).rejects.toMatchObject({ code: "Conflict" });
      await expect(hv.openConsole?.(a(999))).rejects.toMatchObject({ code: "NotFound" });
      expect(fixture.consoleLogins).toEqual([]);
    } finally {
      await fixture.close();
    }
  });

  it("refuses connect() once the handle is closed", async () => {
    const { fixture, hv } = await setup();
    try {
      const handle = await hv.openConsole?.(a(101));
      await handle?.close();
      await expect(handle?.connect()).rejects.toMatchObject({ code: "Conflict" });
    } finally {
      await fixture.close();
    }
  });

  it("connect() fails Unreachable when the console socket cannot open", async () => {
    const { fixture, hv } = await setup();
    try {
      const handle = await hv.openConsole?.(a(101));
      await fixture.close();
      await expect(handle?.connect()).rejects.toMatchObject({ code: "Unreachable" });
    } finally {
      await fixture.close();
    }
  });
});
