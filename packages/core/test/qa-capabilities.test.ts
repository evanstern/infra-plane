// Spec 094 (TASK-118): what the app can do comes from the turn's tools, not from notes.
import { describe, expect, it } from "vitest";
import { buildCapabilitiesChunk, CAPABILITIES_MAX_CHARS } from "../src/app/qa-capabilities.js";
import {
  type AnyOperation,
  operationRegistry,
  profileOrBase,
  resolveProfileToolSet,
} from "../src/index.js";
import { collect, operator, readAnswer } from "./support/qa-harness.js";
import { createStubSource } from "./support/stub-source.js";
import { setupToolTurn } from "./support/tool-turn.js";

const NOW = new Date("2026-12-12T09:00:00.000Z");
const clock = () => NOW;
const features = { hypervisor: { taskLog: true } };

const opsOf = (profileId: string): AnyOperation[] => [
  ...resolveProfileToolSet(operationRegistry, profileOrBase(profileId as never), features)
    .operations,
];

const chunkOf = (profileId: string) =>
  buildCapabilitiesChunk({
    profile: profileOrBase(profileId as never),
    operations: opsOf(profileId),
    clock,
  });

describe("D1: the capabilities chunk", () => {
  it("on the VM profile lists snapshot.delete, record writes and read tools, as a live chunk", () => {
    const c = chunkOf("estate.vm");
    expect(c).not.toBeNull();
    expect(c?.source).toBe("live:capabilities");
    expect(c?.title).toBe("What the app can do on this view");
    expect(c?.kind).toBe("live");
    expect(c?.updatedAt).toBe(NOW.toISOString());
    expect(c?.text).toContain("the VM view");
    expect(c?.text).toContain("snapshot.delete");
    expect(c?.text).toContain("start_investigation");
    expect(c?.text).toContain("get_vm");
  });

  it("on the Inbox lists vm.backup and names the VM page for snapshot.delete", () => {
    const c = chunkOf("inbox");
    expect(c?.text).toContain("vm.backup");
    expect(c?.text).not.toMatch(/- snapshot\.delete/);
    expect(c?.text).toContain("Plan kinds not listed here may be offered on other pages:");
    expect(c?.text).toMatch(/snapshot\.delete: [^;]*VM/);
  });

  it("with no profile says 'this page' and lists every plan kind", () => {
    const ops = [
      ...resolveProfileToolSet(operationRegistry, profileOrBase("estate.vm" as never), features)
        .operations,
    ];
    const c = buildCapabilitiesChunk({ operations: ops, clock });
    expect(c?.text).toContain("this page");
    expect(c?.text).toContain("snapshot.delete");
    expect(c?.text).toContain("iac.apply");
    expect(c?.text).not.toContain("not listed here");
  });

  it("is absent when no operations were offered", () => {
    expect(buildCapabilitiesChunk({ operations: [], clock })).toBeNull();
  });

  it("stays within the cap, dropping read-tool ids first", () => {
    const base = chunkOf("estate.vm");
    const many = [
      ...opsOf("estate.vm"),
      ...Array.from({ length: 200 }, (_, i) => ({
        ...(operationRegistry.get("get_vm") as AnyOperation),
        id: `read_tool_number_${i}`,
      })),
    ];
    const c = buildCapabilitiesChunk({
      profile: profileOrBase("estate.vm" as never),
      operations: many,
      clock,
    });
    expect(c?.text.length).toBeLessThanOrEqual(CAPABILITIES_MAX_CHARS);
    expect(c?.text).not.toContain("Read tools offered");
    expect(c?.text).toContain("snapshot.delete");
    expect(base?.text.length).toBeLessThanOrEqual(CAPABILITIES_MAX_CHARS);
  });
});

describe("the turn: absence", () => {
  it("a turn with tool calling off carries no capabilities source or rule", async () => {
    const { makeQa } = await import("./support/qa-harness.js");
    const h = makeQa({ answer: () => ["Backups run nightly [S1]."] });
    const claim = await h.qa.claim(operator, { question: "when do backups run nightly" });
    await h.qa.run(claim, collect().emit);
    const text = h.llm.calls.flatMap((r) => r.messages.map((m) => m.content)).join("\n");
    expect(text).not.toContain("live:capabilities");
    expect(text).not.toContain("11. A claim about what the app can");
  });
});

describe("the live case: a note denies an action the view offers", () => {
  const NOTE = "The app has no snapshot delete action. Remove snapshots by hand on the hypervisor.";
  const turn = async (answer?: (m: readonly { content: string }[]) => string[]) => {
    const notes = createStubSource({
      name: "docs",
      items: [{ id: "old-note", title: "Snapshot notes", content: NOTE }],
    });
    const t = setupToolTurn({ script: [], sources: [notes], ...(answer ? { answer } : {}) });
    const claim = await t.h.qa.claim(operator, {
      question: "can the app delete snapshots",
      profileId: "estate.vm",
      context: { vmid: 101 },
    });
    const sink = collect();
    await t.h.qa.run(claim, sink.emit);
    return { t, rec: await readAnswer(t.h, claim.answer.id) };
  };
  const prompt = (t: Awaited<ReturnType<typeof turn>>["t"]) =>
    t.h.llm.calls.flatMap((r) => r.messages.map((m) => m.content)).join("\n");

  it("sends the capabilities chunk, the rule and the denying note to the answer model", async () => {
    const { t } = await turn();
    const text = prompt(t);
    expect(text).toContain("source=live:capabilities");
    expect(text).toMatch(/\[S\d+\] kind=live source=live:capabilities/);
    expect(text).toContain("snapshot.delete");
    expect(text).toContain("11. A claim about what the app can or cannot do");
    expect(text).toContain("no snapshot delete action");
    expect(text).toMatch(/kind=document source=docs/);
  });

  it("stores the disagreement with live provenance when the model states it", async () => {
    const { rec } = await turn((messages) => {
      const text = messages.map((m) => m.content).join("\n");
      const live = /\[(S\d+)\] kind=live source=live:capabilities/.exec(text)?.[1];
      const note = /\[(S\d+)\] kind=document/.exec(text)?.[1];
      return [
        `The note is out of date: the app can delete snapshots [${live}] [${note}] [${note} differs ${live}].`,
      ];
    });
    const s = rec.sentences.find((x) => x.disagreement);
    expect(s?.disagreement).toBeDefined();
    expect(s?.provenance).toBe("observed");
  });
});
