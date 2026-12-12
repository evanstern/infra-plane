import { describe, expect, it } from "vitest";
import {
  compareNewestFirst,
  decodeCursor,
  encodeCursor,
  entityKindOf,
  isBefore,
  mergeNewestFirst,
  parseEntityKey,
  type TimelineEvent,
} from "../src/domain/timeline.js";

const ev = (id: string, at: string): TimelineEvent => ({
  id,
  at,
  kind: "backup.run",
  actor: { kind: "system" },
  via: null,
  summary: id,
  entity: null,
  outcome: "ok",
  link: null,
  source: "test",
});

describe("merge", () => {
  it("merges newest-first lists by (at desc, id desc)", () => {
    const a = [ev("a:3", "2026-12-10T10:03:00.000Z"), ev("a:1", "2026-12-10T10:01:00.000Z")];
    const b = [ev("b:2", "2026-12-10T10:02:00.000Z"), ev("b:1", "2026-12-10T10:01:00.000Z")];
    expect(mergeNewestFirst([a, b], 10).map((e) => e.id)).toEqual(["a:3", "b:2", "b:1", "a:1"]);
  });

  it("breaks a tie on at by id descending and caps at limit", () => {
    const at = "2026-12-10T10:00:00.000Z";
    const out = mergeNewestFirst([[ev("x:1", at), ev("x:3", at)], [ev("x:2", at)]], 2);
    expect(out.map((e) => e.id)).toEqual(["x:3", "x:2"]);
  });

  it("sorts unsorted input, drops a repeated id, and handles no lists", () => {
    const e1 = ev("a:1", "2026-12-10T10:01:00.000Z");
    const e2 = ev("a:2", "2026-12-10T10:02:00.000Z");
    expect(mergeNewestFirst([[e1, e2], [e2]], 10)).toEqual([e2, e1]);
    expect(mergeNewestFirst([], 5)).toEqual([]);
  });

  it("compares and orders positions", () => {
    const p = { at: "2026-12-10T10:00:00.000Z", id: "m" };
    expect(compareNewestFirst(p, p)).toBe(0);
    expect(isBefore({ at: "2026-12-10T09:59:00.000Z", id: "z" }, p)).toBe(true);
    expect(isBefore({ at: p.at, id: "a" }, p)).toBe(true);
    expect(isBefore({ at: p.at, id: "z" }, p)).toBe(false);
    expect(isBefore(p, p)).toBe(false);
  });
});

describe("cursor", () => {
  it("round-trips a position", () => {
    const p = { at: "2026-12-10T10:00:00.000Z", id: "audit:abc" };
    const c = encodeCursor(p);
    expect(c).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decodeCursor(c)).toEqual(p);
  });

  it("rejects a cursor that does not decode", () => {
    const enc = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");
    for (const bad of [
      "",
      "not a cursor!",
      "%%%",
      Buffer.from("not json").toString("base64url"),
      enc(null),
      enc([]),
      enc({ at: "2026-12-10T10:00:00.000Z" }),
      enc({ at: "nope", id: "x" }),
      enc({ at: "2026-12-10T10:00:00.000Z", id: "" }),
      enc({ at: 5, id: "x" }),
    ]) {
      expect(decodeCursor(bad)).toBeNull();
    }
  });
});

describe("entity keys", () => {
  it("parses the three kinds and refuses the rest", () => {
    expect(parseEntityKey("vm:101")).toBe("vm:101");
    expect(parseEntityKey("node:node-a")).toBe("node:node-a");
    expect(parseEntityKey("service:db")).toBe("service:db");
    expect(parseEntityKey("stack:docker-example-01/demo-shop")).toBe(
      "stack:docker-example-01/demo-shop",
    );
    expect(parseEntityKey("workload:docker-example-01/abc123")).toBe(
      "workload:docker-example-01/abc123",
    );
    for (const bad of [
      "stack:demo-shop",
      "stack:/demo-shop",
      "stack:host/",
      "workload:host",
      "workload:/x",
    ]) {
      expect(parseEntityKey(bad)).toBeNull();
    }
    for (const bad of ["vm:0", "vm:x", "vm:", "node:", "host:a", "", "101"]) {
      expect(parseEntityKey(bad)).toBeNull();
    }
    expect(entityKindOf("vm:101")).toBe("vm");
    expect(entityKindOf("service:db")).toBe("service");
    expect(entityKindOf("node:n")).toBe("node");
    expect(entityKindOf("stack:h/s")).toBe("stack");
    expect(entityKindOf("workload:h/w")).toBe("workload");
  });

  it("parses the share key by instance and share, and refuses a key without both", () => {
    expect(parseEntityKey("share:nas-a/media")).toBe("share:nas-a/media");
    expect(parseEntityKey("share:nas-a/media/sub")).toBe("share:nas-a/media/sub");
    for (const bad of ["share:", "share:media", "share:nas-a/", "share:/media"]) {
      expect(parseEntityKey(bad)).toBeNull();
    }
    expect(entityKindOf("share:nas-a/media")).toBe("share");
  });
});
