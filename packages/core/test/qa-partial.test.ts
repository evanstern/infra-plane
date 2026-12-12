// SC-005 and spec US2 scenario 2: one slow or failed source never blocks the others.
import { describe, expect, it } from "vitest";
import { ask, makeQa, readAnswer } from "./support/qa-harness.js";
import { createStubSource } from "./support/stub-source.js";

const partial = () => makeQa({ answer: () => ["Backups run nightly [S1]."] });

describe("partial source failure", () => {
  it("a timed-out source is named, and the answer cites the source that responded (SC-005)", async () => {
    const h = partial();
    h.live.delayMs = 5000;
    const started = Date.now();
    const { events, result, claim, level3 } = await ask(h, "backups nightly");
    await level3;
    // Bounded by the 200 ms source deadline, not the 5 s delay.
    expect(Date.now() - started).toBeLessThan(2000);
    expect(events[1]).toMatchObject({
      type: "sources",
      data: { searched: ["docs", "hypervisor"], timedOut: ["hypervisor"], failed: [] },
    });
    expect(result.answer.state).toBe("answered");
    const stored = await readAnswer(h, claim.answer.id);
    expect(stored.sources).toEqual({
      routed: ["docs", "hypervisor"],
      timedOut: ["hypervisor"],
      failed: [],
      optedIn: [],
    });
    const cited = stored.sentences.flatMap((s) => s.citations.map((c) => c.handle));
    expect(cited).toEqual(["S1"]);
    expect(stored.handles.find((x) => x.handle === "S1")?.source).toBe("docs");
  });

  it("a failed source is named as failed, not timed out, and the answer still cites the other", async () => {
    const h = partial();
    h.live.down = true;
    const { events, claim, level3 } = await ask(h, "backups nightly");
    await level3;
    expect(events[1]).toMatchObject({
      data: { searched: ["docs", "hypervisor"], timedOut: [], failed: ["hypervisor"] },
    });
    const stored = await readAnswer(h, claim.answer.id);
    expect(stored.state).toBe("answered");
    expect(stored.sources).toEqual({
      routed: ["docs", "hypervisor"],
      timedOut: [],
      failed: ["hypervisor"],
      optedIn: [],
    });
    expect(stored.sentences[0]?.citations[0]?.handle).toBe("S1");
  });

  it("a timed-out docs source leaves the live source to answer", async () => {
    const slow = createStubSource({
      name: "docs",
      items: [{ id: "runbook", content: "Backups run nightly." }],
    });
    slow.delayMs = 5000;
    const live = createStubSource({
      name: "hypervisor",
      kind: "live",
      items: [{ id: "inventory", title: "Inventory", content: "vm-1 running node-a" }],
      hitIds: ["inventory"],
    });
    const h2 = makeQa({ answer: () => ["The vm runs on node-a [S1]."] }, { sources: [slow, live] });
    const { events, claim, level3 } = await ask(h2, "which node does vm-1 run on");
    await level3;
    expect(events[1]).toMatchObject({
      data: { searched: ["docs", "hypervisor"], timedOut: ["docs"], failed: [] },
    });
    const stored = await readAnswer(h2, claim.answer.id);
    expect(stored.state).toBe("answered");
    expect(stored.handles.find((x) => x.handle === "S1")).toMatchObject({
      source: "hypervisor",
      kind: "live",
    });
  });
});
