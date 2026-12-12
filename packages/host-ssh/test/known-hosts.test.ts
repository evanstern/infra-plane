import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { checkHostKey, parseKnownHosts } from "../src/index.js";

const keyA = Buffer.from("host-key-a-blob");
const keyB = Buffer.from("host-key-b-blob");
const line = (hosts: string, key: Buffer) => `${hosts} ssh-ed25519 ${key.toString("base64")}`;

describe("known-hosts strict checking", () => {
  it("matches a plain host entry, with comments and blank lines around it", () => {
    const entries = parseKnownHosts(
      `# managed\n\n${line("host-a.example.internal,192.0.2.10", keyA)}\n`,
    );
    expect(checkHostKey(entries, "host-a.example.internal", 22, keyA)).toBe("match");
    expect(checkHostKey(entries, "192.0.2.10", 22, keyA)).toBe("match");
  });

  it("says mismatch for a host with entries that do not hold the key, and unknown for no entry", () => {
    const entries = parseKnownHosts(line("host-a.example.internal", keyA));
    expect(checkHostKey(entries, "host-a.example.internal", 22, keyB)).toBe("mismatch");
    expect(checkHostKey(entries, "host-z.example.internal", 22, keyA)).toBe("unknown");
    expect(checkHostKey([], "host-a.example.internal", 22, keyA)).toBe("unknown");
  });

  it("uses the bracketed form for a non-default port", () => {
    const entries = parseKnownHosts(line("[host-a.example.internal]:2222", keyA));
    expect(checkHostKey(entries, "host-a.example.internal", 2222, keyA)).toBe("match");
    expect(checkHostKey(entries, "host-a.example.internal", 22, keyA)).toBe("unknown");
  });

  it("supports hashed host fields", () => {
    const salt = Buffer.from("0123456789abcdef0123");
    const hash = createHmac("sha1", salt).update("host-h.example.internal").digest();
    const entries = parseKnownHosts(
      line(`|1|${salt.toString("base64")}|${hash.toString("base64")}`, keyA),
    );
    expect(checkHostKey(entries, "host-h.example.internal", 22, keyA)).toBe("match");
    expect(checkHostKey(entries, "host-i.example.internal", 22, keyA)).toBe("unknown");
  });

  it("ignores markers and malformed lines rather than trusting them", () => {
    const entries = parseKnownHosts(
      `@cert-authority *.example.internal ssh-ed25519 ${keyA.toString("base64")}\nhost-only\n`,
    );
    expect(entries).toEqual([]);
  });
});
