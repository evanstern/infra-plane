// RFB (VNC) handshake shim for the console (spec 062, ADR-0034). The hypervisor's console socket
// is protected by VNC authentication whose password is the per-session ticket. That ticket must
// not leave the adapter, so the adapter answers the hypervisor's challenge itself and presents the
// browser a socket that offers no authentication: the operator's session cookie already gated it.
import { createCipheriv } from "node:crypto";
import type { ConsoleStream } from "@infra-plane/core";

/** The browser sees this greeting; the security handshake below it is the shim's own. */
export const RFB_VERSION = "RFB 003.008\n";

const reverseBits = (b: number): number => {
  let r = 0;
  for (let i = 0; i < 8; i++) r |= ((b >> i) & 1) << (7 - i);
  return r;
};

/**
 * The VNC authentication response: the 16-byte challenge encrypted with single DES under the
 * password's first 8 bytes, each byte bit-reversed. Single DES is not in OpenSSL 3's default
 * provider, so it runs as two-key triple DES with both keys equal, which is the same function.
 */
export const vncAuthResponse = (challenge: Uint8Array, password: string): Uint8Array => {
  const pw = Buffer.alloc(8);
  Buffer.from(password, "latin1").copy(pw, 0, 0, 8);
  const key = Buffer.from(pw.map(reverseBits));
  const cipher = createCipheriv("des-ede-ecb", Buffer.concat([key, key]), null);
  cipher.setAutoPadding(false);
  return Buffer.concat([cipher.update(challenge.subarray(0, 16)), cipher.final()]);
};

/** The socket the shim wraps: the few parts of a WebSocket it needs. */
export interface RfbSocket {
  send(data: Uint8Array): void;
  close(): void;
  onData(listener: (data: Uint8Array) => void): void;
  onClose(listener: () => void): void;
}

type Phase =
  | "up-version"
  | "up-security-types"
  | "up-challenge"
  | "up-result"
  | "down-version"
  | "down-security"
  | "open";

const HANDSHAKE_TIMEOUT_MS = 10_000;

/**
 * Wraps `socket` as a `ConsoleStream`. Upstream (hypervisor) the shim performs the RFB 3.7/3.8
 * handshake with VNC authentication using `password`; downstream (browser) it speaks RFB 3.8 with
 * security type None. After both handshakes every byte passes through unchanged. The password
 * appears nowhere in what the stream delivers, and a failure closes the stream with a reason code.
 */
export const createRfbStream = (
  socket: RfbSocket,
  password: string,
  timeoutMs: number = HANDSHAKE_TIMEOUT_MS,
): ConsoleStream => {
  const messageListeners: ((d: Uint8Array) => void)[] = [];
  const closeListeners: ((r: string | null) => void)[] = [];
  const pending: Uint8Array[] = [];
  let closed: { reason: string | null } | null = null;
  let phase: Phase = "up-version";
  let up = Buffer.alloc(0);
  let down = Buffer.alloc(0);
  let upstreamVersion = RFB_VERSION;
  let timer: NodeJS.Timeout | undefined;

  const finish = (reason: string | null): void => {
    if (closed) return;
    closed = { reason };
    if (timer) clearTimeout(timer);
    for (const l of closeListeners) l(reason);
    socket.close();
  };
  const emit = (data: Uint8Array): void => {
    if (closed) return;
    if (messageListeners.length === 0) pending.push(data);
    else for (const l of messageListeners) l(data);
  };

  const takeUp = (n: number): Buffer | null => {
    if (up.length < n) return null;
    const out = up.subarray(0, n);
    up = up.subarray(n);
    return out;
  };

  const stepUp = (): boolean => {
    switch (phase) {
      case "up-version": {
        const v = takeUp(12);
        if (!v) return false;
        const text = v.toString("latin1");
        if (text !== "RFB 003.008\n" && text !== "RFB 003.007\n") {
          finish("unsupported-rfb");
          return false;
        }
        upstreamVersion = text;
        socket.send(Buffer.from(text, "latin1"));
        phase = "up-security-types";
        return true;
      }
      case "up-security-types": {
        const count = up[0];
        if (count === undefined) return false;
        if (count === 0) {
          finish("console-refused");
          return false;
        }
        const types = takeUp(1 + count);
        if (!types) return false;
        const offered = [...types.subarray(1)];
        if (offered.includes(2)) {
          socket.send(Uint8Array.of(2));
          phase = "up-challenge";
        } else if (offered.includes(1)) {
          socket.send(Uint8Array.of(1));
          // RFB 3.7 sends no SecurityResult after None.
          if (upstreamVersion === "RFB 003.007\n") {
            phase = "down-version";
            emit(Buffer.from(RFB_VERSION, "latin1"));
          } else {
            phase = "up-result";
          }
        } else {
          finish("unsupported-security");
          return false;
        }
        return true;
      }
      case "up-challenge": {
        const challenge = takeUp(16);
        if (!challenge) return false;
        socket.send(vncAuthResponse(challenge, password));
        phase = "up-result";
        return true;
      }
      case "up-result": {
        const r = takeUp(4);
        if (!r) return false;
        if (r.readUInt32BE(0) !== 0) {
          finish("console-auth-failed");
          return false;
        }
        phase = "down-version";
        emit(Buffer.from(RFB_VERSION, "latin1"));
        return true;
      }
      case "down-version":
      case "down-security":
      case "open":
        return false;
    }
  };

  const stepDown = (): boolean => {
    switch (phase) {
      case "down-version": {
        if (down.length < 12) return false;
        if (!down.subarray(0, 4).equals(Buffer.from("RFB ", "latin1"))) {
          finish("bad-client-version");
          return false;
        }
        down = down.subarray(12);
        // One security type offered: None.
        emit(Uint8Array.of(1, 1));
        phase = "down-security";
        return true;
      }
      case "down-security": {
        if (down.length < 1) return false;
        down = down.subarray(1);
        // SecurityResult: OK.
        emit(Uint8Array.of(0, 0, 0, 0));
        phase = "open";
        return true;
      }
      default:
        return false;
    }
  };

  const pump = (): void => {
    for (;;) {
      if (closed) return;
      if (phase === "open") {
        if (up.length > 0) {
          emit(up);
          up = Buffer.alloc(0);
        }
        if (down.length > 0) {
          socket.send(down);
          down = Buffer.alloc(0);
        }
        return;
      }
      const progressed = phase.startsWith("up-") ? stepUp() : stepDown();
      if (!progressed) return;
    }
  };

  socket.onData((d) => {
    up = Buffer.concat([up, d]);
    pump();
  });
  socket.onClose(() => finish("closed"));
  timer = setTimeout(() => {
    if (phase !== "open") finish("handshake-timeout");
  }, timeoutMs);
  timer.unref();

  return {
    send(data) {
      if (closed) return;
      down = Buffer.concat([down, data]);
      pump();
    },
    onMessage(listener) {
      messageListeners.push(listener);
      while (pending.length > 0) {
        const d = pending.shift();
        if (d) listener(d);
      }
    },
    onClose(listener) {
      if (closed) queueMicrotask(() => listener(closed?.reason ?? null));
      else closeListeners.push(listener);
    },
    close() {
      finish("closed");
    },
  };
};
