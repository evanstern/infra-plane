import { describe, expect, it } from "vitest";
import { createRfbStream, RFB_VERSION, type RfbSocket, vncAuthResponse } from "../src/rfb.js";

const hex = (b: Uint8Array): string => Buffer.from(b).toString("hex");

describe("vnc authentication", () => {
  it("matches an independent single-DES vector (openssl, legacy provider)", () => {
    // key = "secret" zero-padded to 8 bytes with each byte's bits reversed; challenge "0123456789abcdef".
    expect(hex(vncAuthResponse(Buffer.from("0123456789abcdef"), "secret"))).toBe(
      "752440ee2bfcc2a0d9013fd20371e23b",
    );
  });
});

/** A scripted upstream: returns the socket the shim wraps and a way to push bytes at it. */
const harness = () => {
  const sent: Buffer[] = [];
  let onData: (d: Uint8Array) => void = () => {};
  let onClose: () => void = () => {};
  let closed = false;
  const socket: RfbSocket = {
    send: (d) => {
      sent.push(Buffer.from(d));
    },
    close: () => {
      closed = true;
    },
    onData: (l) => {
      onData = l;
    },
    onClose: (l) => {
      onClose = l;
    },
  };
  return {
    socket,
    sent,
    push: (d: Uint8Array | string) => onData(typeof d === "string" ? Buffer.from(d, "latin1") : d),
    end: () => onClose(),
    isClosed: () => closed,
  };
};

describe("rfb shim", () => {
  it("authenticates upstream with the ticket and offers the browser no authentication", () => {
    const h = harness();
    const stream = createRfbStream(h.socket, "ticket-password");
    const seen: Buffer[] = [];
    stream.onMessage((d) => seen.push(Buffer.from(d)));
    // Split chunks on purpose: a byte at a time for the version.
    for (const ch of "RFB 003.008\n") h.push(ch);
    expect(h.sent[0]?.toString("latin1")).toBe("RFB 003.008\n");
    h.push(Uint8Array.of(1, 2));
    expect(hex(h.sent[1] ?? Buffer.alloc(0))).toBe("02");
    const challenge = Buffer.from("0123456789abcdef");
    h.push(challenge);
    expect(hex(h.sent[2] ?? Buffer.alloc(0))).toBe(
      hex(vncAuthResponse(challenge, "ticket-password")),
    );
    expect(seen).toHaveLength(0);
    h.push(Uint8Array.of(0, 0, 0, 0));
    expect(seen[0]?.toString("latin1")).toBe(RFB_VERSION);
    // Browser side.
    stream.send(Buffer.from("RFB 003.008\n"));
    expect(hex(seen[1] ?? Buffer.alloc(0))).toBe("0101");
    stream.send(Uint8Array.of(1));
    expect(hex(seen[2] ?? Buffer.alloc(0))).toBe("00000000");
    // Open: bytes pass through unchanged, both ways, and none of the earlier ones went upstream.
    stream.send(Uint8Array.of(1));
    expect(h.sent).toHaveLength(4);
    expect(hex(h.sent[3] ?? Buffer.alloc(0))).toBe("01");
    h.push("server-init");
    expect(seen[3]?.toString("latin1")).toBe("server-init");
    expect(Buffer.concat(seen).includes(Buffer.from("ticket-password"))).toBe(false);
  });

  it("closes with a reason when the hypervisor refuses the response", () => {
    const h = harness();
    const stream = createRfbStream(h.socket, "pw");
    const reasons: (string | null)[] = [];
    stream.onClose((r) => reasons.push(r));
    h.push("RFB 003.008\n");
    h.push(Uint8Array.of(1, 2));
    h.push(Buffer.alloc(16));
    h.push(Uint8Array.of(0, 0, 0, 1));
    expect(reasons).toEqual(["console-auth-failed"]);
    expect(h.isClosed()).toBe(true);
  });

  it("closes on an unsupported version, an empty security list and a lost socket", () => {
    for (const [bytes, reason] of [
      ["RFB 003.003\n", "unsupported-rfb"],
      [Buffer.concat([Buffer.from("RFB 003.008\n"), Buffer.from([0])]), "console-refused"],
    ] as const) {
      const h = harness();
      const stream = createRfbStream(h.socket, "pw");
      const reasons: (string | null)[] = [];
      stream.onClose((r) => reasons.push(r));
      h.push(bytes);
      expect(reasons).toEqual([reason]);
    }
    const h = harness();
    const stream = createRfbStream(h.socket, "pw");
    const reasons: (string | null)[] = [];
    stream.onClose((r) => reasons.push(r));
    h.end();
    stream.close();
    expect(reasons).toEqual(["closed"]);
  });

  it("times out a handshake that never finishes", async () => {
    const h = harness();
    const stream = createRfbStream(h.socket, "pw", 10);
    const reason = new Promise<string | null>((r) => stream.onClose(r));
    expect(await reason).toBe("handshake-timeout");
  });
});
