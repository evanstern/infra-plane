// The memory Inbox kinds (spec 179 D5, D6).
import type { MemoryNote } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { memoryExpiring, memoryProposed } from "../src/app/inbox/kinds/memory.js";
import { ctxOf } from "./support/inbox-fixtures.js";

const note = (over: Partial<MemoryNote> = {}): MemoryNote => ({
  id: "01HZ0000000000000000000001",
  state: "pending",
  title: "Backup share",
  body: "BODY-MUST-NOT-APPEAR the backup share is mounted read-only on purpose",
  tags: [],
  createdAt: "2026-12-11T10:00:00.000Z",
  expiresAt: null,
  version: 1,
  provenance: {
    proposer: { kind: "assistant", id: "assistant" },
    auditSeqs: [{ seq: 12, hash: "abc" }],
    tainted: false,
    verdicts: [],
  },
  ...over,
});

const flagged = (): MemoryNote =>
  note({
    id: "01HZ0000000000000000000002",
    provenance: {
      proposer: { kind: "assistant", id: "assistant" },
      auditSeqs: [],
      tainted: true,
      verdicts: [
        {
          decision: "flag",
          reasons: [{ code: "instruction-in-data", message: "an instruction" }],
          spans: [],
          adapter: "memory",
          ms: 0,
        },
      ],
    },
  });

const blocked = (): MemoryNote =>
  note({
    id: "01HZ0000000000000000000003",
    provenance: {
      proposer: { kind: "agent", id: "k1" },
      auditSeqs: [],
      tainted: true,
      verdicts: [
        {
          decision: "block",
          reasons: [{ code: "exfil-url", message: "a url" }],
          spans: [],
          adapter: "memory",
          ms: 0,
        },
      ],
    },
  });

describe("memory.proposed", () => {
  it("files nothing when memory is off", async () => {
    expect(await memoryProposed.collect(ctxOf())).toEqual([]);
    expect(await memoryExpiring.collect(ctxOf())).toEqual([]);
  });

  it("files one When-you-can item per pending note, with the Open link and no body", async () => {
    const items = await memoryProposed.collect(
      ctxOf({ memory: { pending: [note(), flagged(), blocked()], expiring: [] } }),
    );
    expect(items.map((i) => [i.id, i.pill.state, i.group])).toEqual([
      ["memory.proposed:01HZ0000000000000000000001", "proposed", "when-you-can"],
      ["memory.proposed:01HZ0000000000000000000002", "needs-review", "when-you-can"],
      ["memory.proposed:01HZ0000000000000000000003", "blocked", "when-you-can"],
    ]);
    const [clean, review, held] = items as [
      (typeof items)[0],
      (typeof items)[0],
      (typeof items)[0],
    ];
    expect(clean.pill.family).toBe("Memory");
    expect(clean.action).toEqual({
      label: "Open",
      href: "/memory?note=01HZ0000000000000000000001",
    });
    expect(clean.title).toBe("Memory note: Backup share");
    expect(review.title).toBe("Memory note to review: Backup share");
    expect(review.evidence.map((e) => e.fact).join("\n")).toContain("Needs your review");
    expect(review.evidence.map((e) => e.fact).join("\n")).toContain("instruction-in-data");
    expect(held.evidence.map((e) => e.fact).join("\n")).toContain("can only be dropped");
    expect(clean.evidence.map((e) => e.fact).join("\n")).toContain("#12");
    expect(JSON.stringify(items)).not.toContain("BODY-MUST-NOT-APPEAR");
  });

  it("changes its fingerprint when the note changes", async () => {
    const a = await memoryProposed.collect(ctxOf({ memory: { pending: [note()], expiring: [] } }));
    const b = await memoryProposed.collect(
      ctxOf({ memory: { pending: [note({ version: 2 })], expiring: [] } }),
    );
    expect(a[0]?.fingerprint).not.toBe(b[0]?.fingerprint);
  });
});

describe("memory.expiring", () => {
  it("lists the notes expiring soon in one This-week item", async () => {
    const soon = note({
      state: "accepted",
      acceptedAt: "2026-06-20T10:00:00.000Z",
      expiresAt: "2026-12-20T10:00:00.000Z",
    });
    const items = await memoryExpiring.collect(
      ctxOf({ memory: { pending: [], expiring: [soon] } }),
    );
    expect(items).toHaveLength(1);
    const item = items[0];
    expect(item?.id).toBe("memory.expiring:notes");
    expect(item?.group).toBe("this-week");
    expect(item?.title).toBe("1 memory note expires within 14 days");
    expect(item?.evidence[0]?.fact).toBe("Backup share expires 2026-12-20");
    expect(item?.deadline?.toISOString()).toBe("2026-12-20T10:00:00.000Z");
    expect(JSON.stringify(items)).not.toContain("BODY-MUST-NOT-APPEAR");
  });
});
