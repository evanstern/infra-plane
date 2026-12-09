import { describe, expect, it } from "vitest";
import {
  type AuditBody,
  type AuditEntry,
  canonicalJson,
  computeHash,
  GENESIS_HASH,
  verifyChain,
} from "../src/domain/audit.js";

const build = (n: number): AuditEntry[] => {
  const out: AuditEntry[] = [];
  let prevHash = GENESIS_HASH;
  for (let seq = 0; seq < n; seq++) {
    const at = new Date(Date.UTC(2026, 0, 1, 0, 0, seq));
    const base: AuditBody = {
      id: `urn:infra-plane:audit:${seq}`,
      version: 1,
      createdAt: at,
      seq,
      at,
      actor: { kind: "agent", keyId: "k1" },
      surface: "mcp",
      tool: "vm.list",
      target: null,
      args: { n: seq },
      planId: null,
      outcome: "allowed",
      reason: null,
      prevHash,
    };
    const entry = { ...base, hash: computeHash(base) };
    out.push(entry);
    prevHash = entry.hash;
  }
  return out;
};

describe("canonicalJson", () => {
  it("sorts keys, formats dates and drops whitespace", () => {
    expect(canonicalJson({ b: 1, a: { d: 1, c: [2, { z: 1, y: 2 }] } })).toBe(
      '{"a":{"c":[2,{"y":2,"z":1}],"d":1},"b":1}',
    );
    expect(canonicalJson({ t: new Date("2026-01-01T00:00:00.000Z") })).toBe(
      '{"t":"2026-01-01T00:00:00.000Z"}',
    );
  });
  it("omits undefined object members", () => {
    expect(canonicalJson({ a: undefined, b: null })).toBe('{"b":null}');
  });
});

describe("computeHash", () => {
  it("ignores version and hash but covers other fields", () => {
    const [e] = build(1);
    if (!e) throw new Error("no entry");
    const { hash, ...rest } = e;
    expect(computeHash({ ...rest, version: 99 })).toBe(hash);
    expect(computeHash({ ...rest, tool: "other" })).not.toBe(hash);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("verifyChain", () => {
  it("accepts an intact chain and an empty one", () => {
    expect(verifyChain(build(5))).toEqual({ intact: true });
    expect(verifyChain([])).toEqual({ intact: true });
  });

  it("detects a tampered field at its seq", () => {
    const e = build(5);
    e[3] = { ...(e[3] as AuditEntry), outcome: "refused" };
    expect(verifyChain(e)).toMatchObject({ intact: false, firstBrokenSeq: 3 });
  });

  it("detects a deleted entry", () => {
    const e = build(5);
    e.splice(2, 1);
    expect(verifyChain(e)).toMatchObject({ intact: false, firstBrokenSeq: 2 });
  });

  it("detects a deleted first entry", () => {
    const e = build(3);
    e.shift();
    expect(verifyChain(e)).toMatchObject({ intact: false, firstBrokenSeq: 0 });
  });

  it("detects reordering", () => {
    const e = build(5);
    [e[1], e[2]] = [e[2] as AuditEntry, e[1] as AuditEntry];
    expect(verifyChain(e)).toMatchObject({ intact: false, firstBrokenSeq: 1 });
  });

  it("detects an altered prevHash", () => {
    const e = build(5);
    e[4] = { ...(e[4] as AuditEntry), prevHash: "f".repeat(64) };
    expect(verifyChain(e)).toMatchObject({ intact: false, firstBrokenSeq: 4 });
  });
});
