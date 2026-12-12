import { randomUUID } from "node:crypto";
import { HOST_ERROR_WORDS } from "@infra-plane/contracts";
import { HostFactsError } from "@infra-plane/core";
import { describe, expect, it } from "vitest";
import { mapSshError, type SshFailureState, wordOf } from "../src/index.js";

const clean = (): SshFailureState => ({ hostKey: null, timedOut: false });
const sys = (code: string) => Object.assign(new Error(`connect ${code} 192.0.2.10:22`), { code });
const lvl = (level: string, message = "x") => Object.assign(new Error(message), { level });

describe("ssh error mapping", () => {
  it.each([
    ["connection refused", sys("ECONNREFUSED"), "unreachable"],
    ["name not found", sys("ENOTFOUND"), "unreachable"],
    ["no route", sys("EHOSTUNREACH"), "unreachable"],
    ["reset", sys("ECONNRESET"), "unreachable"],
    ["connect timeout", sys("ETIMEDOUT"), "timeout"],
    [
      "handshake timeout",
      lvl("client-timeout", "Timed out while waiting for handshake"),
      "timeout",
    ],
    [
      "all methods failed",
      lvl("client-authentication", "All configured authentication methods failed"),
      "unauthorized",
    ],
    [
      "bad private key",
      new Error("Cannot parse privateKey: Unsupported key format"),
      "unauthorized",
    ],
    [
      "no common algorithm",
      lvl("handshake", "Handshake failed: no matching key exchange algorithm"),
      "unsupported",
    ],
    ["socket error", lvl("client-socket", "Socket error"), "unreachable"],
    ["something else", new Error("boom"), "unreachable"],
  ])("%s", (_name, err, word) => {
    expect(wordOf(err, clean())).toBe(word);
  });

  it("a host key refusal wins over whatever error the client then raises", () => {
    expect(
      wordOf(lvl("handshake", "Handshake failed: signature verification failed"), {
        hostKey: "mismatch",
        timedOut: false,
      }),
    ).toBe("host-key-mismatch");
    const unknown = mapSshError(null, { hostKey: "unknown", timedOut: false });
    expect(unknown.word).toBe("host-key-mismatch");
    expect(unknown.message).toContain("no entry");
  });

  it("a fired deadline is a timeout", () => {
    expect(mapSshError(null, { hostKey: null, timedOut: true }).word).toBe("timeout");
  });

  it("every result is one of the five words and no message repeats the client's text", () => {
    const sentinel = `sentinel-value-${randomUUID()}`;
    const errs = [sys("ECONNREFUSED"), lvl("client-authentication", sentinel), new Error(sentinel)];
    for (const e of errs) {
      const mapped = mapSshError(e, clean());
      expect(HOST_ERROR_WORDS).toContain(mapped.word);
      expect(mapped.message).not.toContain(sentinel);
      expect(mapped.message).not.toContain("192.0.2.10");
    }
  });

  it("passes a HostFactsError through unchanged", () => {
    const e = new HostFactsError("unsupported", "kept");
    expect(mapSshError(e, clean())).toBe(e);
  });
});
