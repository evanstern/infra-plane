// TASK-98 T001: the Inbox's pure rules (spec 034 D3, D4, D6): ranking, the fact fingerprint and
// how dispositions hide and return items.
import { describe, expect, it } from "vitest";
import {
  applyDispositions,
  countsOf,
  type Disposition,
  fingerprintOf,
  type InboxGroup,
  type InboxItem,
  MAX_SNOOZE_DAYS,
  rank,
  validateReason,
  validateUntil,
} from "../src/domain/inbox.js";
import { isGateError } from "../src/domain/plan.js";

const NOW = new Date("2026-12-11T12:00:00.000Z");
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const op = { kind: "operator", subject: "op-1", issuer: "https://idp.test" } as const;

const item = (
  id: string,
  group: InboxGroup,
  since: Date | null,
  fingerprint = "fp",
): InboxItem => ({
  id,
  kind: id.split(":")[0] as string,
  group,
  pill: { family: "Backup flag", state: "overdue" },
  title: `title ${id}`,
  entity: { kind: "vm", id: "101", name: "web", href: "/estate/vms/101" },
  since,
  sinceWord: "waiting",
  deadline: null,
  rankReason: "reason",
  fingerprint,
  action: { label: "Open", href: "/x" },
  secondary: null,
  evidence: [],
  report: { label: "Report", href: "/r" },
  note: null,
});

const disp = (over: Partial<Disposition> & Pick<Disposition, "itemId" | "kind">): Disposition => ({
  id: over.itemId,
  version: 1,
  createdAt: NOW,
  reason: "because",
  until: null,
  fingerprint: "fp",
  actor: op,
  at: NOW.toISOString(),
  ...over,
});

describe("rank", () => {
  it("orders by group, then oldest since first, then id", () => {
    const items = [
      item("c:1", "when-you-can", new Date(NOW.getTime() - DAY)),
      item("b:2", "this-week", new Date(NOW.getTime() - HOUR)),
      item("b:1", "this-week", new Date(NOW.getTime() - 3 * HOUR)),
      item("a:1", "cannot-wait", new Date(NOW.getTime() - HOUR)),
      item("b:0", "this-week", null),
    ];
    expect(rank(items).map((i) => i.id)).toEqual(["a:1", "b:1", "b:2", "b:0", "c:1"]);
  });

  it("does not move an item between groups as time passes (Q3: no escalation)", () => {
    const old = item("a:1", "when-you-can", new Date(NOW.getTime() - 400 * DAY));
    expect(rank([old])[0]?.group).toBe("when-you-can");
  });

  it("does not change its input", () => {
    const items = [item("b:1", "this-week", NOW), item("a:1", "cannot-wait", NOW)];
    rank(items);
    expect(items.map((i) => i.id)).toEqual(["b:1", "a:1"]);
  });
});

describe("countsOf", () => {
  it("counts per group and in total", () => {
    const c = countsOf([
      item("a:1", "cannot-wait", NOW),
      item("a:2", "cannot-wait", NOW),
      item("b:1", "this-week", NOW),
    ]);
    expect(c).toEqual({ total: 3, "cannot-wait": 2, "this-week": 1, "when-you-can": 0 });
  });
});

describe("fingerprintOf", () => {
  it("is stable for equal facts whatever the key order", () => {
    expect(fingerprintOf([{ a: 1, b: ["x"] }, "k"])).toBe(fingerprintOf([{ b: ["x"], a: 1 }, "k"]));
  });
  it("changes when a fact changes", () => {
    expect(fingerprintOf(["verification-failed", "b1"])).not.toBe(
      fingerprintOf(["verification-failed", "b2"]),
    );
  });
  it("reads dates by their instant", () => {
    expect(fingerprintOf([NOW])).toBe(fingerprintOf([new Date(NOW.getTime())]));
  });
});

describe("applyDispositions", () => {
  const a = item("k:a", "cannot-wait", NOW);
  const b = item("k:b", "this-week", NOW);

  it("shows every item when there are no dispositions", () => {
    const r = applyDispositions([a, b], [], NOW);
    expect(r.visible).toEqual([a, b]);
    expect(r.snoozed).toEqual([]);
    expect(r.dismissed).toEqual([]);
  });

  it("hides a snoozed item until its end time, then returns it", () => {
    const until = new Date(NOW.getTime() + HOUR).toISOString();
    const d = disp({ itemId: "k:a", kind: "snooze", until });
    const during = applyDispositions([a, b], [d], NOW);
    expect(during.visible.map((i) => i.id)).toEqual(["k:b"]);
    expect(during.snoozed.map((h) => h.item.id)).toEqual(["k:a"]);
    expect(during.snoozed[0]?.disposition.until?.toISOString()).toBe(until);
    const after = applyDispositions([a, b], [d], new Date(NOW.getTime() + HOUR));
    expect(after.visible.map((i) => i.id)).toEqual(["k:a", "k:b"]);
    expect(after.snoozed).toEqual([]);
  });

  it("hides a dismissed item while its fingerprint holds, and returns it when it changes", () => {
    const d = disp({ itemId: "k:a", kind: "dismiss", fingerprint: "fp" });
    expect(applyDispositions([a], [d], NOW).dismissed.map((h) => h.item.id)).toEqual(["k:a"]);
    const changed = item("k:a", "cannot-wait", NOW, "fp-2");
    const r = applyDispositions([changed], [d], NOW);
    expect(r.visible.map((i) => i.id)).toEqual(["k:a"]);
    expect(r.dismissed).toEqual([]);
  });

  it("returns an item whose disposition was cleared (undo)", () => {
    const d = disp({ itemId: "k:a", kind: "cleared" });
    expect(applyDispositions([a], [d], NOW).visible.map((i) => i.id)).toEqual(["k:a"]);
  });

  it("ignores a disposition for an item that is gone", () => {
    const d = disp({ itemId: "k:gone", kind: "dismiss" });
    const r = applyDispositions([a], [d], NOW);
    expect(r.visible).toEqual([a]);
    expect(r.dismissed).toEqual([]);
  });

  it("reads a disposition whose at field came back as a string or a Date", () => {
    const d = disp({ itemId: "k:a", kind: "dismiss" });
    const r = applyDispositions([a], [d], NOW);
    expect(r.dismissed[0]?.disposition.at.toISOString()).toBe(NOW.toISOString());
  });
});

describe("validation", () => {
  const code = (fn: () => unknown): string | null => {
    try {
      fn();
      return null;
    } catch (e) {
      return isGateError(e) ? e.code : "other";
    }
  };

  it("needs a reason of 1 to 500 characters", () => {
    expect(validateReason("  needs a window  ")).toBe("needs a window");
    expect(code(() => validateReason(""))).toBe("bad-input");
    expect(code(() => validateReason("   "))).toBe("bad-input");
    expect(code(() => validateReason(42))).toBe("bad-input");
    expect(code(() => validateReason("x".repeat(501)))).toBe("bad-input");
    expect(code(() => validateReason("x".repeat(500)))).toBeNull();
  });

  it("needs an end time in the future and within 90 days", () => {
    const ok = new Date(NOW.getTime() + DAY);
    expect(validateUntil(ok.toISOString(), NOW).getTime()).toBe(ok.getTime());
    expect(code(() => validateUntil(NOW.toISOString(), NOW))).toBe("bad-input");
    expect(code(() => validateUntil(new Date(NOW.getTime() - 1).toISOString(), NOW))).toBe(
      "bad-input",
    );
    expect(code(() => validateUntil("not a time", NOW))).toBe("bad-input");
    expect(
      code(() => validateUntil(new Date(NOW.getTime() + (MAX_SNOOZE_DAYS + 1) * DAY), NOW)),
    ).toBe("bad-input");
    expect(
      code(() => validateUntil(new Date(NOW.getTime() + MAX_SNOOZE_DAYS * DAY), NOW)),
    ).toBeNull();
  });
});
