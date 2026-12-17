// Contract suite for MemoryPort (spec 179 D1). Every adapter runs it: the pending / accepted /
// expired states, versions, undo, expiry, and above all SC1: search and currentVersion never
// answer for a pending, dropped or expired note.
import { type MemoryNote, memoryNoteSchema } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { isPortError, type MemoryPort, newMemoryId } from "../../src/index.js";

export interface MemoryHarness {
  readonly port: MemoryPort;
  cleanup(): Promise<void>;
}

const T0 = new Date("2026-12-17T10:00:00.000Z");
const at = (minutes: number): Date => new Date(T0.getTime() + minutes * 60_000);
const WINDOW = 15 * 60_000;

const provenance = {
  proposer: { kind: "assistant" as const, id: "assistant" },
  conversationId: "urn:infra-plane:conversation:0198",
  auditSeqs: [{ seq: 4, hash: "abc123" }],
  tainted: false,
  verdicts: [],
};

export const memoryContract = (name: string, make: () => Promise<MemoryHarness>): void => {
  describe(`MemoryPort contract: ${name}`, () => {
    const withPort = async (fn: (port: MemoryPort) => Promise<void>): Promise<void> => {
      const h = await make();
      try {
        await fn(h.port);
      } finally {
        await h.cleanup();
      }
    };

    const propose = (
      port: MemoryPort,
      title: string,
      body: string,
      minutes = 0,
      tags: string[] = [],
    ): Promise<MemoryNote> =>
      port.propose({
        draft: { title, body, tags },
        provenance,
        by: "system",
        at: at(minutes),
      });

    const accept = (port: MemoryPort, n: MemoryNote, minutes = 1) =>
      port.accept(n.id, {
        expectedVersion: n.version,
        by: "operator:ada",
        at: at(minutes),
        expiresAt: at(minutes + 60 * 24 * 180),
      });

    it("proposes a valid pending note at version 1", async () => {
      await withPort(async (port) => {
        const n = await propose(
          port,
          "Backup share",
          "The backup share is read-only on purpose.",
          0,
          ["backup"],
        );
        expect(memoryNoteSchema.parse(n)).toEqual(n);
        expect(n.state).toBe("pending");
        expect(n.version).toBe(1);
        expect(n.expiresAt).toBeNull();
        expect(n.tags).toEqual(["backup"]);
        expect(n.provenance.auditSeqs).toEqual([{ seq: 4, hash: "abc123" }]);
        expect(await port.get(n.id)).toEqual(n);
      });
    });

    it("answers null for a note that does not exist", async () => {
      await withPort(async (port) => {
        expect(await port.get(newMemoryId(T0))).toBeNull();
        expect(await port.currentVersion(newMemoryId(T0))).toBeNull();
      });
    });

    it("lists one state, newest first, in pages", async () => {
      await withPort(async (port) => {
        const a = await propose(port, "First", "one", 0);
        const b = await propose(port, "Second", "two", 1);
        const c = await propose(port, "Third", "three", 2);
        const first = await port.list({ state: "pending", limit: 2 });
        expect(first.items.map((n) => n.id)).toEqual([c.id, b.id]);
        expect(first.nextCursor).not.toBeNull();
        const second = await port.list({
          state: "pending",
          limit: 2,
          cursor: first.nextCursor ?? "",
        });
        expect(second.items.map((n) => n.id)).toEqual([a.id]);
        expect(second.nextCursor).toBeNull();
        expect((await port.list({ state: "accepted" })).items).toEqual([]);
      });
    });

    it("accepts a pending note once, with its expiry, and bumps the version", async () => {
      await withPort(async (port) => {
        const n = await propose(port, "Kernel", "Restart the media stack after a kernel update.");
        const res = await accept(port, n);
        expect(res.undoToken?.length).toBeGreaterThan(0);
        expect(res.note?.state).toBe("accepted");
        expect(res.note?.version).toBe(2);
        expect(res.note?.acceptedBy).toBe("operator:ada");
        expect(res.note?.acceptedAt).toBe(at(1).toISOString());
        expect(res.note?.expiresAt).toBe(at(1 + 60 * 24 * 180).toISOString());
        expect(await port.currentVersion(n.id)).toBe(2);
        expect((await port.list({ state: "pending" })).items).toEqual([]);
        expect(
          await port
            .accept(n.id, { expectedVersion: 2, by: "x", at: at(2), expiresAt: at(9) })
            .catch((e) => e),
        ).toSatisfy((e: unknown) => isPortError(e, "Conflict"));
      });
    });

    it("refuses a change made on an old version", async () => {
      await withPort(async (port) => {
        const n = await propose(port, "Old", "version check");
        await expect(
          port.accept(n.id, { expectedVersion: 7, by: "x", at: at(1), expiresAt: at(9) }),
        ).rejects.toSatisfy((e: unknown) => isPortError(e, "VersionConflict"));
        await expect(port.drop(n.id, { expectedVersion: 7, by: "x", at: at(1) })).rejects.toSatisfy(
          (e: unknown) => isPortError(e, "VersionConflict"),
        );
        expect((await port.get(n.id))?.state).toBe("pending");
      });
    });

    it("refuses a change to a note that is not there", async () => {
      await withPort(async (port) => {
        await expect(
          port.accept(newMemoryId(T0), {
            expectedVersion: 1,
            by: "x",
            at: at(1),
            expiresAt: at(9),
          }),
        ).rejects.toSatisfy((e: unknown) => isPortError(e, "NotFound"));
        await expect(
          port.drop(newMemoryId(T0), { expectedVersion: 1, by: "x", at: at(1) }),
        ).rejects.toSatisfy((e: unknown) => isPortError(e, "NotFound"));
      });
    });

    it("drops a pending note: it is gone", async () => {
      await withPort(async (port) => {
        const n = await propose(port, "Dropped", "dropme");
        const res = await port.drop(n.id, { expectedVersion: 1, by: "operator:ada", at: at(1) });
        expect(res.note).toBeNull();
        expect(await port.get(n.id)).toBeNull();
        expect((await port.list({ state: "pending" })).items).toEqual([]);
      });
    });

    it("only drops a pending note", async () => {
      await withPort(async (port) => {
        const n = await propose(port, "Kept", "keepme");
        const acc = await accept(port, n);
        await expect(
          port.drop(n.id, { expectedVersion: acc.note?.version ?? 0, by: "x", at: at(2) }),
        ).rejects.toSatisfy((e: unknown) => isPortError(e, "Conflict"));
      });
    });

    it("undoes an accept: the note is pending again and not searchable", async () => {
      await withPort(async (port) => {
        const n = await propose(port, "Undo accept", "zebra marker text");
        const acc = await accept(port, n, 1);
        const back = await port.undo(n.id, acc.undoToken ?? "", {
          by: "operator:ada",
          at: at(5),
          windowMs: WINDOW,
        });
        expect(back.state).toBe("pending");
        expect(back.acceptedAt).toBeUndefined();
        expect(back.expiresAt).toBeNull();
        expect(back.version).toBeGreaterThan(acc.note?.version ?? 0);
        expect(await port.search("zebra", 5)).toEqual([]);
      });
    });

    it("undoes a drop: the note is restored as pending", async () => {
      await withPort(async (port) => {
        const n = await propose(port, "Undo drop", "restore this body");
        const dropped = await port.drop(n.id, {
          expectedVersion: 1,
          by: "operator:ada",
          at: at(1),
        });
        const back = await port.undo(n.id, dropped.undoToken ?? "", {
          by: "operator:ada",
          at: at(3),
          windowMs: WINDOW,
        });
        expect(back.state).toBe("pending");
        expect(back.title).toBe("Undo drop");
        expect(back.body).toBe("restore this body");
        expect(back.provenance).toEqual(n.provenance);
        expect((await port.get(n.id))?.state).toBe("pending");
      });
    });

    it("refuses an undo after the window and an undo that was already used", async () => {
      await withPort(async (port) => {
        const n = await propose(port, "Late", "late undo");
        const acc = await accept(port, n, 1);
        await expect(
          port.undo(n.id, acc.undoToken ?? "", { by: "x", at: at(1 + 16), windowMs: WINDOW }),
        ).rejects.toSatisfy((e: unknown) => isPortError(e, "Invalid"));
        await port.undo(n.id, acc.undoToken ?? "", { by: "x", at: at(1 + 5), windowMs: WINDOW });
        await expect(
          port.undo(n.id, acc.undoToken ?? "", { by: "x", at: at(1 + 6), windowMs: WINDOW }),
        ).rejects.toSatisfy((e: unknown) => isPortError(e, "Conflict"));
      });
    });

    it("refuses an undo when the note moved on, and a token for another note", async () => {
      await withPort(async (port) => {
        const a = await propose(port, "A", "alpha body");
        const b = await propose(port, "B", "beta body");
        const accA = await accept(port, a, 1);
        await expect(
          port.undo(b.id, accA.undoToken ?? "", { by: "x", at: at(2), windowMs: WINDOW }),
        ).rejects.toSatisfy(
          (e: unknown) => isPortError(e, "Invalid") || isPortError(e, "Conflict"),
        );
        await port.renew(a.id, {
          expectedVersion: accA.note?.version ?? 0,
          by: "x",
          at: at(3),
          expiresAt: at(60 * 24 * 400),
        });
        await expect(
          port.undo(a.id, accA.undoToken ?? "", { by: "x", at: at(4), windowMs: WINDOW }),
        ).rejects.toSatisfy((e: unknown) => isPortError(e, "Conflict"));
      });
    });

    it("renews an accepted note with a new expiry", async () => {
      await withPort(async (port) => {
        const n = await propose(port, "Renew", "renew me");
        const acc = await accept(port, n, 1);
        const newExpiry = at(60 * 24 * 365);
        const res = await port.renew(n.id, {
          expectedVersion: acc.note?.version ?? 0,
          by: "operator:ada",
          at: at(2),
          expiresAt: newExpiry,
        });
        expect(res.note?.state).toBe("accepted");
        expect(res.note?.expiresAt).toBe(newExpiry.toISOString());
        expect(res.note?.version).toBe((acc.note?.version ?? 0) + 1);
        await expect(
          port.renew(n.id, { expectedVersion: 1, by: "x", at: at(3), expiresAt: at(9) }),
        ).rejects.toSatisfy((e: unknown) => isPortError(e, "VersionConflict"));
      });
    });

    it("expires accepted notes at or past their expiry and no others", async () => {
      await withPort(async (port) => {
        const soon = await propose(port, "Soon", "soonword");
        const later = await propose(port, "Later", "laterword");
        await port.accept(soon.id, { expectedVersion: 1, by: "x", at: at(1), expiresAt: at(100) });
        await port.accept(later.id, {
          expectedVersion: 1,
          by: "x",
          at: at(1),
          expiresAt: at(1000),
        });
        expect(await port.expire(at(99), "system")).toEqual([]);
        expect(await port.expire(at(100), "system")).toEqual([soon.id]);
        expect((await port.get(soon.id))?.state).toBe("expired");
        expect((await port.list({ state: "expired" })).items.map((x) => x.id)).toEqual([soon.id]);
        expect((await port.list({ state: "accepted" })).items.map((x) => x.id)).toEqual([later.id]);
        expect(await port.currentVersion(soon.id)).toBeNull();
        expect(await port.expire(at(100), "system")).toEqual([]);
      });
    });

    it("SC1: search and currentVersion never return a pending, dropped or expired note", async () => {
      await withPort(async (port) => {
        const pending = await propose(port, "Pending", "shared-term pending", 0);
        const dropped = await propose(port, "Dropped", "shared-term dropped", 1);
        const expiring = await propose(port, "Expired", "shared-term expired", 2);
        const kept = await propose(port, "Accepted", "shared-term accepted", 3);
        await port.drop(dropped.id, { expectedVersion: 1, by: "x", at: at(4) });
        await port.accept(expiring.id, {
          expectedVersion: 1,
          by: "x",
          at: at(5),
          expiresAt: at(10),
        });
        await port.accept(kept.id, { expectedVersion: 1, by: "x", at: at(5), expiresAt: at(5000) });
        await port.expire(at(11), "system");
        const hits = await port.search("shared-term", 10);
        expect(hits.map((h) => h.id)).toEqual([kept.id]);
        expect(hits.every((h) => h.state === "accepted")).toBe(true);
        expect(await port.currentVersion(pending.id)).toBeNull();
        expect(await port.currentVersion(dropped.id)).toBeNull();
        expect(await port.currentVersion(expiring.id)).toBeNull();
        expect(await port.currentVersion(kept.id)).toBe(2);
      });
    });

    it("ranks by matched terms, then recency, and limits", async () => {
      await withPort(async (port) => {
        const one = await propose(port, "Disk", "alpha only", 0);
        const two = await propose(port, "Disk", "alpha beta", 1);
        const three = await propose(port, "Disk", "alpha only newer", 2);
        for (const [i, n] of [one, two, three].entries()) {
          await port.accept(n.id, {
            expectedVersion: 1,
            by: "x",
            at: at(10 + i),
            expiresAt: at(9999),
          });
        }
        const hits = await port.search("alpha beta", 10);
        expect(hits.map((h) => h.id)).toEqual([two.id, three.id, one.id]);
        expect((await port.search("alpha beta", 1)).map((h) => h.id)).toEqual([two.id]);
        expect(await port.search("", 5)).toEqual([]);
        expect(await port.search("   ", 5)).toEqual([]);
        expect(await port.search("nomatchatall", 5)).toEqual([]);
      });
    });

    it("matches title and tags as well as the body", async () => {
      await withPort(async (port) => {
        const n = await propose(port, "Zigbee dongle", "Plugged into the rack.", 0, ["radio"]);
        await port.accept(n.id, { expectedVersion: 1, by: "x", at: at(1), expiresAt: at(9999) });
        expect((await port.search("zigbee", 5)).map((h) => h.id)).toEqual([n.id]);
        expect((await port.search("radio", 5)).map((h) => h.id)).toEqual([n.id]);
      });
    });

    it("counts notes per state", async () => {
      await withPort(async (port) => {
        const a = await propose(port, "A", "aaa");
        await propose(port, "B", "bbb");
        await port.accept(a.id, { expectedVersion: 1, by: "x", at: at(1), expiresAt: at(9999) });
        expect(await port.counts()).toEqual({ pending: 1, accepted: 1, expired: 0 });
      });
    });
  });
};
