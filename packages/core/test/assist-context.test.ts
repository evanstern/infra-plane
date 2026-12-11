// Spec 042 T003 (AC #2): context is ids; the server validates them strictly and reads the facts again.
import { describe, expect, it } from "vitest";
import {
  checkAssistContext,
  type InboxItem,
  type OperationServices,
  operationRegistry,
  profileOrBase,
  readContextChunks,
} from "../src/index.js";
import { operator } from "./support/qa-harness.js";

const item = {
  id: "plan.pending:p1",
  kind: "plan.pending",
  group: "cannot-wait",
  pill: { family: "plan", state: "pending" },
  title: "vm.reboot on vm-example-01: plan waiting for approval",
  entity: { kind: "vm", id: "101", name: "vm-example-01", href: "/estate/vms/101" },
  since: new Date("2026-12-11T10:00:00.000Z"),
  sinceWord: "waiting",
  deadline: null,
  rankReason: "Cannot wait: a plan is waiting for approval.",
  fingerprint: "abc",
  action: { label: "Open the plan", href: "/plans/p1" },
  secondary: null,
  evidence: [
    {
      fact: "The plan expires soon",
      source: "gate",
      at: new Date("2026-12-11T10:00:00.000Z"),
      stale: false,
    },
  ],
  report: { label: "Report", href: "/inbox" },
  note: null,
} as unknown as InboxItem;

const services = {
  inbox: {
    item: async (id: string) => {
      if (id !== item.id) throw new Error("gone");
      return { item, disposition: null };
    },
  },
} as unknown as OperationServices;
const clock = () => new Date("2026-12-11T12:00:00.000Z");

describe("checkAssistContext", () => {
  it("accepts ids and rejects unknown keys with a message", () => {
    const p = profileOrBase("inbox.item");
    expect(checkAssistContext(p, { itemId: "a:b" })).toEqual({
      ok: true,
      context: { itemId: "a:b" },
    });
    const bad = checkAssistContext(p, { itemId: "a:b", title: "a fact" });
    expect(bad.ok).toBe(false);
    expect(checkAssistContext(p, undefined).ok).toBe(false);
    expect(checkAssistContext(profileOrBase("base"), undefined)).toEqual({ ok: true, context: {} });
  });
});

describe("readContextChunks", () => {
  it("reads the item again through the inbox service into a live chunk", async () => {
    const chunks = await readContextChunks(
      profileOrBase("inbox.item"),
      { itemId: item.id },
      operationRegistry,
      services,
      operator,
      clock,
    );
    expect(chunks).toHaveLength(1);
    expect(chunks[0]).toMatchObject({
      source: "live:inbox_item",
      kind: "live",
      title: `inbox_item · item ${item.id}`,
    });
    expect(chunks[0]?.text).toContain("Cannot wait: a plan is waiting for approval.");
  });

  it("adds nothing for an id that cannot be read, or a profile with no ids", async () => {
    expect(
      await readContextChunks(
        profileOrBase("inbox.item"),
        { itemId: "nope:x" },
        operationRegistry,
        services,
        operator,
        clock,
      ),
    ).toEqual([]);
    expect(
      await readContextChunks(
        profileOrBase("base"),
        {},
        operationRegistry,
        services,
        operator,
        clock,
      ),
    ).toEqual([]);
    expect(
      await readContextChunks(
        profileOrBase("inbox"),
        {},
        operationRegistry,
        services,
        operator,
        clock,
      ),
    ).toEqual([]);
  });
});
