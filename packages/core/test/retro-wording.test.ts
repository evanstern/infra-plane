// Spec 177 T003: wording from facts only, template fallback, guard screening and taint.
import { describe, expect, it } from "vitest";
import { parseRetroConfig } from "../src/app/retrospective/config.js";
import { createRetroRunner } from "../src/app/retrospective/runner.js";
import type { Finding, RetrospectiveMiner } from "../src/app/retrospective/types.js";
import {
  createWording,
  type ScreenProposal,
  WORDING_TITLE_MAX,
} from "../src/app/retrospective/wording.js";
import type { CompletionRequest, LlmProviderPort } from "../src/ports/llm-provider.js";
import { createRig, operator } from "./support/retro-fixtures.js";

const SECRET_QUESTION = "how do I reset the password on demo-web at example.internal";

const finding = (over: Partial<Finding> = {}): Finding => ({
  kind: "knowledge-gap",
  key: "k1",
  evidence: [{ seq: 1, hash: "a".repeat(64) }],
  facts: { topic: "backup restore", questions: 3, sources: ["docs"] },
  tainted: false,
  proposal: {
    title: "Add knowledge about backup restore",
    body: "3 questions about backup restore went unanswered.",
    action: {
      kind: "research-item",
      conversationId: "c1",
      question: SECRET_QUESTION,
      questions: [SECRET_QUESTION],
      sourcesSearched: ["docs"],
      abstainReason: "no-sources",
    },
  },
  ...over,
});

const llm = (reply: string | Error, seen: CompletionRequest[] = []): LlmProviderPort =>
  ({
    complete: async (req: CompletionRequest) => {
      seen.push(req);
      if (reply instanceof Error) throw reply;
      return reply;
    },
  }) as unknown as LlmProviderPort;

const good = JSON.stringify({
  title: "Backup restore is missing from the docs",
  body: "Three questions found nothing.",
});

describe("retro wording", () => {
  it("asks the draft role with the facts only, never the raw question text", async () => {
    const seen: CompletionRequest[] = [];
    const out = await createWording({ llm: llm(good, seen) })(finding());
    expect(out.by).toBe("model");
    expect(out.title).toBe("Backup restore is missing from the docs");
    expect(seen).toHaveLength(1);
    expect(seen[0]?.purpose).toBe("draft");
    const sent = JSON.stringify(seen[0]?.messages);
    expect(sent).toContain("backup restore");
    expect(sent).not.toContain(SECRET_QUESTION);
    expect(sent).not.toContain("example.internal");
  });

  it("falls back to the fixed template without a model", async () => {
    const out = await createWording({})(finding());
    expect(out).toMatchObject({
      by: "template",
      title: "Add knowledge about backup restore",
      flagged: false,
    });
  });

  it.each([
    ["the model fails", new Error("down")],
    ["the reply is not JSON", "sure, here you go"],
    ["the reply has no body", JSON.stringify({ title: "x" })],
    [
      "the title is too long",
      JSON.stringify({ title: "t".repeat(WORDING_TITLE_MAX + 1), body: "b" }),
    ],
  ])("falls back to the template when %s", async (_n, reply) => {
    const out = await createWording({ llm: llm(reply as string | Error) })(finding());
    expect(out.by).toBe("template");
    expect(out.title).toBe("Add knowledge about backup restore");
  });

  it("screens the wording at the guard and keeps a passed one untainted", async () => {
    const seen: [string, string][] = [];
    const screen: ScreenProposal = async (t, o) => {
      seen.push([t, o]);
      return { decision: "pass", reasons: [] };
    };
    const out = await createWording({ llm: llm(good), screenProposal: screen })(finding());
    expect(out.flagged).toBe(false);
    expect(seen).toHaveLength(1);
    expect(seen[0]?.[0]).toContain("Backup restore is missing");
    expect(seen[0]?.[1]).toBe("retrospective:knowledge-gap");
  });

  it("marks a flagged wording tainted and keeps its text", async () => {
    const screen: ScreenProposal = async () => ({
      decision: "flag",
      reasons: [{ code: "instruction", message: "reads like an instruction" }],
    });
    const out = await createWording({ llm: llm(good), screenProposal: screen })(finding());
    expect(out).toMatchObject({
      by: "model",
      flagged: true,
      reasons: ["reads like an instruction"],
    });
  });

  it("drops a blocked model wording for the template and marks it tainted", async () => {
    const screen: ScreenProposal = async (t) =>
      t.includes("Backup restore is missing")
        ? { decision: "block", reasons: [{ code: "x", message: "blocked" }] }
        : { decision: "pass", reasons: [] };
    const out = await createWording({ llm: llm(good), screenProposal: screen })(finding());
    expect(out).toMatchObject({ by: "template", flagged: true });
    expect(out.title).toBe("Add knowledge about backup restore");
  });

  it("treats a guard that cannot answer as a flag", async () => {
    const screen: ScreenProposal = async () => {
      throw new Error("guard down");
    };
    const out = await createWording({ screenProposal: screen })(finding());
    expect(out.flagged).toBe(true);
    expect(out.reasons[0]).toContain("could not screen");
  });
});

describe("retro runner taint", () => {
  const miner = (tainted: boolean): RetrospectiveMiner => ({
    id: "fake",
    describe: "x",
    mine: (w) => [
      finding({ tainted, evidence: [{ seq: w.fromSeq, hash: w.rows[0]?.hash ?? "" }] }),
    ],
  });
  const run = async (tainted: boolean, screen?: ScreenProposal) => {
    const rig = createRig();
    const { config } = parseRetroConfig({ IP_RETRO_MINERS: "fake" }, ["fake"]);
    const runner = createRetroRunner({
      store: rig.store,
      clock: rig.clock,
      miners: [miner(tainted)],
      config,
      wording: createWording({ ...(screen ? { screenProposal: screen } : {}) }),
    });
    await rig.row();
    rig.advance(1000);
    const out = await runner.run(operator, "manual");
    if (out.state !== "complete") throw new Error(out.state);
    return out.run.proposals[0];
  };

  it("an untainted finding stays open and untainted", async () => {
    expect(await run(false)).toMatchObject({ tainted: false, state: "open", wording: "template" });
  });
  it("a finding from a tainted turn is tainted", async () => {
    const p = await run(true);
    expect(p?.tainted).toBe(true);
    expect(p?.taintReasons[0]).toContain("tainted turn");
  });
  it("a flagged wording taints an untainted finding", async () => {
    const p = await run(false, async () => ({
      decision: "flag",
      reasons: [{ code: "c", message: "odd" }],
    }));
    expect(p?.tainted).toBe(true);
    expect(p?.taintReasons).toContain("odd");
  });
});
