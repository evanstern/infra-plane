import { describe, expect, it } from "vitest";
import {
  HOST_ERROR_WORDS,
  hostEntitySchema,
  hostFactsSchema,
  MAX_HOST_UPDATES,
} from "../src/index.js";

const FP = "SHA256:RZPTdX1bx+xZ96iymsjY7LZR62Gn6SXy2kJX7bxgG8Q";

const facts = {
  entity: "vm:9001",
  collectedAt: "2026-12-12T10:00:00.000Z",
  os: { family: "ubuntu", version: "22.04", name: "Ubuntu 22.04.4 LTS" },
  packageManager: "apt",
  updates: {
    pending: 2,
    security: 1,
    items: [
      { name: "openssl", version: "3.0.2", security: true },
      { name: "vim", version: "8.2", security: false },
    ],
    truncated: false,
  },
  reboot: { required: true, reason: "new kernel" },
  accounts: [{ name: "root", uid: 0, shell: "/bin/bash", passwordSet: false }],
  keys: [
    { fingerprint: FP, type: "ssh-ed25519", comment: "admin@example.internal", accounts: ["root"] },
  ],
  unreadable: [{ part: "passwords", reason: "needs the sudo rule" }],
};

describe("host hygiene contracts", () => {
  it("accepts well-formed facts and parts that could not be read", () => {
    expect(hostFactsSchema.parse(facts).entity).toBe("vm:9001");
    const bare = {
      ...facts,
      os: null,
      updates: null,
      reboot: null,
      accounts: null,
      keys: null,
    };
    expect(hostFactsSchema.safeParse(bare).success).toBe(true);
  });

  it("names exactly five error words", () => {
    expect([...HOST_ERROR_WORDS]).toEqual([
      "unreachable",
      "unauthorized",
      "host-key-mismatch",
      "timeout",
      "unsupported",
    ]);
  });

  it("accepts vm and node entities only", () => {
    for (const ok of ["vm:9001", "node:node-a", "node:pve.example"]) {
      expect(hostEntitySchema.safeParse(ok).success).toBe(true);
    }
    for (const bad of ["vm:0", "vm:abc", "node:", "host:x", "vm:9001 ", "9001"]) {
      expect(hostEntitySchema.safeParse(bad).success).toBe(false);
    }
  });

  it("has no field for a key body or a password hash: unknown fields are refused", () => {
    expect(
      hostFactsSchema.safeParse({
        ...facts,
        keys: [{ ...facts.keys[0], body: "AAAAC3NzaC1lZDI1NTE5AAAA" }],
      }).success,
    ).toBe(false);
    expect(
      hostFactsSchema.safeParse({
        ...facts,
        accounts: [{ ...facts.accounts[0], passwordHash: "$6$salt$hash" }],
      }).success,
    ).toBe(false);
    expect(hostFactsSchema.safeParse({ ...facts, extra: 1 }).success).toBe(false);
  });

  it("refuses a fingerprint that is not SHA-256 and more than 200 listed updates", () => {
    expect(
      hostFactsSchema.safeParse({
        ...facts,
        keys: [{ ...facts.keys[0], fingerprint: "MD5:aa:bb" }],
      }).success,
    ).toBe(false);
    const many = Array.from({ length: MAX_HOST_UPDATES + 1 }, (_, i) => ({
      name: `p${i}`,
      version: "1",
      security: false,
    }));
    expect(
      hostFactsSchema.safeParse({
        ...facts,
        updates: { pending: many.length, security: 0, items: many, truncated: true },
      }).success,
    ).toBe(false);
  });
});
