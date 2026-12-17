// Spec 183 T003: the runbook-drafts miner, the generated markdown against the real runbook parser,
// and accept -> Runbook change review -> confirm -> draft PR (forge fake). Synthetic data only.
import { describe, expect, it } from "vitest";
import { operationRegistry } from "../src/app/operations/index.js";
import type { OperationServices } from "../src/app/operations/types.js";
import { createQaCapture } from "../src/app/qa-capture.js";
import { createQaConfirmations } from "../src/app/qa-confirmations.js";
import { parseRetroConfig } from "../src/app/retrospective/config.js";
import { RETRO_MINERS } from "../src/app/retrospective/index.js";
import { runbookDraftsMiner } from "../src/app/retrospective/miners/runbook-drafts.js";
import { createRunbookCapture } from "../src/app/retrospective/runbook-capture.js";
import { createRetroRunner } from "../src/app/retrospective/runner.js";
import { createRetroService } from "../src/app/retrospective/service.js";
import type { MinerContext } from "../src/app/retrospective/types.js";
import { readAuditWindow } from "../src/app/retrospective/window.js";
import { parseRunbook } from "../src/app/runbooks/parse.js";
import { createRig, operator, type Rig, system } from "./support/retro-fixtures.js";
import { createStubForge, createStubKnowledge } from "./support/stub-knowledge.js";

const MIN = 60_000;
const SECRET = "hunter2-Sup3rSecretValue99";
const BEARER = "Bearer abcdef0123456789abcdef";

const ctxOf = (rig: Rig, over: Partial<MinerContext> = {}): MinerContext => ({
  now: rig.now,
  records: { get: (t, id) => rig.store.get(t, id) },
  gapMinQuestions: 3,
  ...over,
});

const windowOf = async (rig: Rig) => {
  const r = await readAuditWindow(rig.store, { anchor: null, now: rig.now, windowDays: 7 });
  if (!r.ok || !r.window) throw new Error("no window");
  return r.window;
};

/** One session of three steps on a VM, then two hours of quiet. */
const session = async (
  rig: Rig,
  vmid: number,
  actor: typeof operator | typeof system = operator,
) => {
  const base = { actor, outcome: "succeeded" as const, target: { vmid }, vmid };
  await rig.row({
    ...base,
    tool: "vm_snapshot",
    kind: "change",
    args: { vmid, name: `pre-${vmid}`, credential: SECRET },
  });
  rig.advance(MIN);
  await rig.row({ ...base, tool: "get_vm", kind: "read", args: { vmid } });
  rig.advance(MIN);
  await rig.row({ ...base, tool: "vm_restart", kind: "change", args: { vmid, note: BEARER } });
  rig.advance(MIN);
  await rig.row({
    ...base,
    tool: "vm_resize",
    kind: "change",
    args: { vmid, cores: 4, nested: { a: 1 } },
  });
  rig.advance(120 * MIN);
};

describe("runbookDraftsMiner", () => {
  it("proposes a draft runbook for a sequence repeated in 3 sessions, with no secrets", async () => {
    const rig = createRig();
    for (const v of [900, 901, 902]) await session(rig, v);
    const out = await runbookDraftsMiner.mine(await windowOf(rig), ctxOf(rig));
    expect(out).toHaveLength(1);
    const f = out[0];
    expect(f?.facts.operations).toEqual(["vm_snapshot", "get_vm", "vm_restart", "vm_resize"]);
    expect(f?.facts.sessions).toBe(3);
    expect(f?.facts.targets).toEqual(["vm:900", "vm:901", "vm:902"]);
    expect(f?.evidence.length).toBeLessThanOrEqual(12);
    const action = f?.proposal.action;
    if (action?.kind !== "runbook-draft") throw new Error("kind");
    expect(action.path).toMatch(/^runbooks\/.+\.md$/);
    const everything = JSON.stringify([f?.facts, action]);
    expect(everything).not.toContain(SECRET);
    expect(everything).not.toContain("abcdef0123456789");
    expect(action.markdown).toContain("pre-902");
  });

  it("generates markdown the real runbook parser reads as valid cells", async () => {
    const rig = createRig();
    for (const v of [900, 901, 902]) await session(rig, v);
    const out = await runbookDraftsMiner.mine(await windowOf(rig), ctxOf(rig));
    const action = out[0]?.proposal.action;
    if (action?.kind !== "runbook-draft") throw new Error("kind");
    const parsed = parseRunbook(action.markdown, () => null);
    expect(parsed.paramsError).toBeNull();
    expect(parsed.cells.map((c) => c.tool)).toEqual([
      "vm_snapshot",
      "get_vm",
      "vm_restart",
      "vm_resize",
    ]);
    expect(parsed.cells.every((c) => c.reason === null)).toBe(true);
    expect(parsed.params.map((p) => p.name)).toContain("name");
    expect(parsed.cells[0]?.input).toMatchObject({ vmid: "{{vmid}}", name: "{{name}}" });
  });

  it("counts operator rows only, not agent or schedule actors", async () => {
    const rig = createRig();
    for (const v of [900, 901, 902]) await session(rig, v, system);
    expect(await runbookDraftsMiner.mine(await windowOf(rig), ctxOf(rig))).toEqual([]);
  });

  it("skips a sequence an existing runbook already covers", async () => {
    const rig = createRig();
    for (const v of [900, 901, 902]) await session(rig, v);
    const w = await windowOf(rig);
    const covered = ctxOf(rig, {
      runbookCellTools: async () => [["vm_snapshot", "get_vm", "x", "vm_restart", "vm_resize"]],
    });
    expect(await runbookDraftsMiner.mine(w, covered)).toEqual([]);
  });

  it("honours the configured count", async () => {
    const rig = createRig();
    for (const v of [900, 901]) await session(rig, v);
    const w = await windowOf(rig);
    expect(await runbookDraftsMiner.mine(w, ctxOf(rig))).toEqual([]);
    expect(await runbookDraftsMiner.mine(w, ctxOf(rig, { runbookMinCount: 2 }))).toHaveLength(1);
  });
});

const setup = async (opts: { capture: boolean }) => {
  const rig = createRig();
  const { config } = parseRetroConfig({ IP_RETRO_MINERS: "runbook-drafts" }, [
    ...RETRO_MINERS.map((m) => m.id),
  ]);
  const forge = createStubForge();
  const services = {
    store: rig.store,
    audit: rig.audit,
    clock: rig.clock,
    knowledgeStore: createStubKnowledge(),
    forgeChange: { port: forge, repos: ["example/infra"] },
  } as unknown as OperationServices;
  const base = {
    store: rig.store,
    registry: operationRegistry,
    services: () => services,
    clock: rig.clock,
  };
  const capture = createQaCapture({ ...base, llm: null });
  const confirmations = createQaConfirmations(base);
  const runbooks = createRunbookCapture({
    store: rig.store,
    clock: rig.clock,
    capture: () => capture,
    repos: () => (opts.capture ? ["example/infra"] : []),
  });
  const runner = createRetroRunner({
    store: rig.store,
    clock: rig.clock,
    miners: RETRO_MINERS,
    config,
    runbookCaptureOn: () => runbooks.available(),
  });
  const service = createRetroService({
    store: rig.store,
    clock: rig.clock,
    runner,
    audit: rig.audit,
    inbox: { openResearch: async () => ({}) as never },
    evalDrafts: { create: async () => ({}) as never },
    runbooks,
  });
  for (const v of [900, 901, 902]) await session(rig, v);
  return { rig, service, forge, confirmations };
};

describe("accepting a runbook-draft proposal", () => {
  it("opens the Runbook change review; only confirming there opens a draft PR", async () => {
    const s = await setup({ capture: true });
    const out = await s.service.runNow(operator);
    if (out.state !== "complete") throw new Error(out.state);
    expect(out.run.proposals).toHaveLength(1);
    const done = await s.service.accept(operator, out.run.id, "p1");
    expect(done.proposal.state).toBe("accepted");
    expect(s.forge.opened).toHaveLength(0);

    const conv = done.proposal.resultId as string;
    const page = await s.rig.store.query<{
      id: string;
      version: number;
      createdAt: Date;
      confirmation?: {
        id: string;
        operation: string;
        input: { path: string; content: string; repo: string };
      };
    }>("answer", { where: { conversationId: conv } }, { limit: 5 });
    const answer = page.items[0];
    const pending = answer?.confirmation;
    expect(pending?.operation).toBe("forge_open_runbook_change");
    expect(pending?.input.repo).toBe("example/infra");
    expect(pending?.input.content).toContain("```infra-plane tool=vm_snapshot");

    await s.confirmations.confirm(operator, answer?.id as string, pending?.id as string);
    expect(s.forge.opened).toHaveLength(1);
    expect(s.forge.opened[0]?.draft).toBe(true);
    expect(s.forge.opened[0]?.files[0]?.path).toBe(pending?.input.path);
    expect(s.forge.opened[0]?.files[0]?.content).toBe(pending?.input.content);
    expect(s.forge.opened[0]?.body).toContain("audit:");
  });

  it("is skipped and counted when runbook capture is not configured", async () => {
    const s = await setup({ capture: false });
    const out = await s.service.runNow(operator);
    if (out.state !== "complete") throw new Error(out.state);
    expect(out.run.proposals).toHaveLength(0);
    expect(out.run.skipped).toEqual({ "runbook-drafts: capture-off": 1 });
  });
});
