// Spec 122 T003/T004/T005: the model service: layering of the file and the app's records,
// local-only at save, call and start, the tool-calling probe, the judge check.
import type { ModelProviderFields } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import {
  createModelService,
  GateError,
  type LlmProviderPort,
  type ModelsBaseline,
  NotLocalAddressError,
} from "../src/index.js";
import { loadJudgeCases } from "./support/judge-cases.js";
import { createMiniStore } from "./support/mini-store.js";

const JUDGE_CALIBRATION_CASES = loadJudgeCases();

const NOW = new Date("2026-12-12T12:00:00.000Z");
const operator = { kind: "operator", subject: "op-1", issuer: "https://idp.test" } as const;
const agent = { kind: "agent", keyId: "k1" } as const;

const prov = (url: string, over: Partial<ModelProviderFields> = {}): ModelProviderFields => ({
  adapter: "openai-compatible",
  url,
  toolCalling: "auto",
  ...over,
});

const baseline = (over: Partial<ModelsBaseline> = {}): ModelsBaseline => ({
  providers: {
    local: prov("http://127.0.0.1:11434/v1"),
    lan: prov("http://gpu.example.internal:8000/v1"),
  },
  roles: { answer: { provider: "local", model: "small" } },
  localOnly: false,
  fromFile: true,
  ...over,
});

interface Seen {
  readonly name: string;
  readonly purpose: string;
  readonly model: string | undefined;
}

const dns: Record<string, string[]> = {
  "gpu.example.internal": ["10.0.0.9"],
  "cloud.example.com": ["203.0.113.7"],
};

const setup = (
  b: ModelsBaseline = baseline(),
  opts: {
    tools?: Record<string, boolean>;
    verdict?: (claim: string, excerpt: string) => string;
    bars?: { judgeMinTpr?: number; judgeMinTnr?: number };
  } = {},
) => {
  const store = createMiniStore();
  const seen: Seen[] = [];
  const probed: string[] = [];
  const service = createModelService({
    store,
    clock: () => NOW,
    baseline: b,
    judgeMinAgreement: 0.9,
    judgeCases: JUDGE_CALIBRATION_CASES,
    ...opts.bars,
    resolveHost: async (h) => {
      const v = dns[h];
      if (!v) throw new Error("NXDOMAIN");
      return v;
    },
    createAdapter: (p): LlmProviderPort => ({
      capabilities: () => ({ streaming: true, nativeCitations: false, toolCalling: true }),
      async *stream(req) {
        seen.push({ name: p.name, purpose: req.purpose, model: req.model });
        yield "x";
        return { stopReason: "stop" as const };
      },
      async complete(req) {
        seen.push({ name: p.name, purpose: req.purpose, model: req.model });
        if (req.purpose === "judge" && opts.verdict) {
          const m = /Claim:\n([\s\S]*)\n\nExcerpt:\n([\s\S]*)$/.exec(
            req.messages[req.messages.length - 1]?.content ?? "",
          );
          return opts.verdict(m?.[1] ?? "", m?.[2] ?? "");
        }
        return "supported";
      },
      async completeWithTools() {
        return { kind: "done" as const };
      },
      async probeTools(req) {
        probed.push(`${p.name}:${req.model}`);
        const r = opts.tools?.[`${p.name}:${req.model}`];
        if (r === undefined) throw new Error("down");
        return r;
      },
    }),
    keyAvailable: (r) => r.name !== "MISSING",
  });
  return { store, service, seen, probed };
};

const code = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
  } catch (e) {
    if (e instanceof GateError) return e.code;
    throw e;
  }
  return "none";
};

describe("layering over the baseline", () => {
  it("lists the file's providers and roles with their source", async () => {
    const { service } = setup();
    await service.load();
    const l = await service.list();
    expect(l.fromFile).toBe(true);
    expect(l.providers.map((p) => [p.name, p.source, p.local])).toEqual([
      ["lan", "file", true],
      ["local", "file", true],
    ]);
    const answer = l.roles.find((r) => r.role === "answer");
    expect(answer).toMatchObject({ provider: "local", model: "small", source: "file" });
    expect(l.roles.find((r) => r.role === "judge")).toMatchObject({
      provider: "local",
      model: "small",
      fallback: true,
    });
  });

  it("the guard role falls back to the judge role, then to the answer role (spec 173 D2)", async () => {
    const { service } = setup(
      baseline({
        roles: {
          answer: { provider: "local", model: "small" },
          judge: { provider: "lan", model: "judge-m" },
        },
      }),
    );
    await service.load();
    const l = await service.list();
    expect(l.roles.find((r) => r.role === "guard")).toMatchObject({
      provider: "lan",
      model: "judge-m",
      fallback: true,
    });
    const bare = setup();
    await bare.service.load();
    expect((await bare.service.list()).roles.find((r) => r.role === "guard")).toMatchObject({
      provider: "local",
      model: "small",
      fallback: true,
    });
  });

  it("an app record overrides the file entry of the same name, and applies at once", async () => {
    const { service, seen } = setup();
    await service.load();
    const set = await service.setProvider(
      operator,
      "local",
      { url: "http://127.0.0.1:9999/v1", toolCalling: "off" },
      null,
    );
    expect(set.previous).toBeNull();
    expect(set.provider).toMatchObject({ source: "app", overridden: true, version: 1 });
    await service.llm.complete({
      purpose: "answer",
      messages: [],
      maxTokens: 1,
      deadline: new Date(NOW.getTime() + 1000),
    });
    expect(seen).toEqual([{ name: "local", purpose: "answer", model: "small" }]);
    const l = await service.list();
    expect(l.providers.find((p) => p.name === "local")).toMatchObject({
      url: "http://127.0.0.1:9999/v1",
      toolCalling: "off",
    });
  });

  it("removing the app record falls back to the file; the inverse restores it", async () => {
    const { service } = setup();
    await service.load();
    await service.setProvider(operator, "local", { url: "http://127.0.0.1:9999/v1" }, null);
    const removed = await service.removeProvider(operator, "local");
    expect(removed.removed.url).toBe("http://127.0.0.1:9999/v1");
    const after = await service.list();
    expect(after.providers.find((p) => p.name === "local")).toMatchObject({
      source: "file",
      url: "http://127.0.0.1:11434/v1",
    });
    // The inverse of a removal is a create with the removed fields.
    const back = await service.setProvider(operator, "local", removed.removed, null);
    expect(back.provider.url).toBe("http://127.0.0.1:9999/v1");
  });

  it("an app-only provider can be added and removed", async () => {
    const { service } = setup();
    await service.load();
    await service.setProvider(operator, "extra", { url: "http://10.1.1.1:8000/v1" }, null);
    expect((await service.list()).providers.map((p) => p.name)).toContain("extra");
    await service.removeProvider(operator, "extra");
    expect((await service.list()).providers.map((p) => p.name)).not.toContain("extra");
  });

  it("refuses to remove an app-only provider a role still uses", async () => {
    const { service } = setup();
    await service.load();
    await service.setProvider(operator, "extra", { url: "http://10.1.1.1:8000/v1" }, null);
    await service.setRole(operator, "draft", { provider: "extra", model: "tiny" });
    expect(await code(service.removeProvider(operator, "extra"))).toBe("models.in_use");
  });

  it("a role record overrides the file; null drops it; the inverse is the previous value", async () => {
    const { service } = setup();
    await service.load();
    const r = await service.setRole(operator, "answer", { provider: "lan", model: "big" });
    expect(r.previous).toBeNull();
    expect(r.role).toMatchObject({ provider: "lan", model: "big", source: "app", version: 1 });
    expect(r.role.fileValue).toEqual({ provider: "local", model: "small" });
    const dropped = await service.setRole(operator, "answer", null);
    expect(dropped.previous).toEqual({ provider: "lan", model: "big" });
    expect(dropped.role).toMatchObject({ provider: "local", source: "file" });
  });

  it("each role goes to its own provider and model", async () => {
    const { service, seen } = setup();
    await service.load();
    await service.setRole(operator, "judge", { provider: "lan", model: "judge-m" });
    await service.setRole(operator, "draft", { provider: "lan", model: "draft-m" });
    const ask = (purpose: "answer" | "judge" | "draft" | "tools") =>
      service.llm.complete({
        purpose,
        messages: [],
        maxTokens: 1,
        deadline: new Date(NOW.getTime() + 1000),
      });
    await ask("answer");
    await ask("judge");
    await ask("draft");
    await ask("tools");
    expect(seen.map((s) => `${s.purpose}:${s.name}:${s.model}`)).toEqual([
      "answer:local:small",
      "judge:lan:judge-m",
      "draft:lan:draft-m",
      "tools:local:small",
    ]);
  });

  it("refuses an unknown provider, a stale version, a bad name and a non-operator", async () => {
    const { service } = setup();
    await service.load();
    expect(await code(service.setRole(operator, "judge", { provider: "ghost", model: "m" }))).toBe(
      "models.not_found",
    );
    await service.setProvider(operator, "extra", { url: "http://10.1.1.1:8000/v1" }, null);
    expect(
      await code(service.setProvider(operator, "extra", { url: "http://10.1.1.2:8000/v1" }, null)),
    ).toBe("models.conflict");
    expect(
      await code(service.setProvider(operator, "extra", { url: "http://10.1.1.2:8000/v1" }, 7)),
    ).toBe("models.conflict");
    expect(
      await code(service.setProvider(operator, "Bad Name", { url: "http://10.1.1.1/v1" }, null)),
    ).toBe("models.invalid");
    expect(await code(service.setProvider(operator, "x", { url: "not a url" }, null))).toBe(
      "models.invalid",
    );
    expect(await code(service.setProvider(agent, "x", { url: "http://10.1.1.1/v1" }, null))).toBe(
      "not-operator",
    );
  });

  it("names a key and never returns one", async () => {
    const { service } = setup();
    await service.load();
    const r = await service.setProvider(
      operator,
      "keyed",
      { url: "http://10.1.1.1/v1", keyEnv: "MISSING" },
      null,
    );
    expect(r.provider.key).toEqual({ kind: "env", name: "MISSING" });
    expect(r.provider.keyAvailable).toBe(false);
    expect(JSON.stringify(await service.list())).not.toMatch(/sk-|secret/i);
  });
});

describe("local-only", () => {
  const cloud = baseline({
    providers: {
      local: prov("http://127.0.0.1:11434/v1"),
      cloud: prov("https://cloud.example.com/v1"),
    },
    roles: {
      answer: { provider: "local", model: "small" },
      draft: { provider: "cloud", model: "c" },
    },
  });

  it("start reports each provider that is not on a private address", async () => {
    const { service } = setup({ ...cloud, localOnly: true });
    const problems = await service.startupProblems();
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('"cloud"');
    expect(problems[0]).toContain("203.0.113.7");
    expect(await setup(cloud).service.startupProblems()).toEqual([]);
  });

  it("refuses to turn on while a provider is not local, and names it", async () => {
    const { service } = setup(cloud);
    await service.load();
    const err = await service.setLocalOnly(operator, true).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(GateError);
    expect((err as GateError).code).toBe("models.not_local");
    expect((err as GateError).message).toContain("203.0.113.7");
  });

  it("refuses a save that points at a public address, names the address, and allows a private one", async () => {
    const { service } = setup(baseline({ localOnly: true }));
    await service.load();
    const err = await service
      .setProvider(operator, "pub", { url: "https://203.0.113.50/v1" }, null)
      .catch((e: unknown) => e);
    expect((err as GateError).code).toBe("models.not_local");
    expect((err as GateError).message).toContain("203.0.113.50");
    await service.setProvider(operator, "ok", { url: "http://[fd00::5]:8000/v1" }, null);
  });

  it.each([
    "http://10.2.3.4/v1",
    "http://172.20.0.1/v1",
    "http://192.168.7.7/v1",
    "http://100.101.102.103/v1",
    "http://[fe80::1]/v1",
    "http://[fc00::1]/v1",
    "http://127.0.0.1/v1",
  ])("accepts %s when local-only", async (url) => {
    const { service } = setup(baseline({ localOnly: true }));
    await service.load();
    await service.setProvider(operator, "p", { url }, null);
  });

  it("at call time a provider that now resolves to a public address is refused", async () => {
    const { service, seen } = setup(baseline({ localOnly: true }));
    await service.load();
    dns["moved.example.internal"] = ["10.9.9.9"];
    await service.setProvider(operator, "moved", { url: "http://moved.example.internal/v1" }, null);
    await service.setRole(operator, "draft", { provider: "moved", model: "m" });
    const ask = () =>
      service.llm.complete({
        purpose: "draft",
        messages: [],
        maxTokens: 1,
        deadline: new Date(NOW.getTime() + 1000),
      });
    await ask();
    dns["moved.example.internal"] = ["198.51.100.9"];
    await expect(ask()).rejects.toBeInstanceOf(NotLocalAddressError);
    delete dns["moved.example.internal"];
    // A name that cannot be resolved counts as not local.
    await expect(ask()).rejects.toBeInstanceOf(NotLocalAddressError);
    expect(seen.filter((s) => s.name === "moved")).toHaveLength(1);
  });

  it("the switch itself is an app record that survives a reload", async () => {
    const { service } = setup();
    await service.load();
    const r = await service.setLocalOnly(operator, true);
    expect(r).toEqual({ localOnly: true, previous: null });
    expect((await service.list()).localOnly).toMatchObject({
      value: true,
      source: "app",
      version: 1,
    });
  });
});

describe("tool-calling probe", () => {
  it("auto asks once per provider and model, caches, and shows the state", async () => {
    const { service, probed } = setup(baseline(), { tools: { "local:small": true } });
    await service.load();
    expect(service.toolsAvailable()).toBe(false);
    await service.refreshProbes();
    expect(probed).toEqual(["local:small"]);
    expect(service.toolsAvailable()).toBe(true);
    const l = await service.list();
    expect(l.roles.find((r) => r.role === "tools")).toMatchObject({
      toolCalling: "available",
      probe: { state: "ok" },
    });
  });

  it("a model without tool calling reads as unavailable", async () => {
    const { service } = setup(baseline(), { tools: { "local:small": false } });
    await service.load();
    await service.refreshProbes();
    expect(service.toolsAvailable()).toBe(false);
    expect((await service.list()).roles.find((r) => r.role === "answer")).toMatchObject({
      toolCalling: "unavailable",
      probe: { state: "no-tools" },
    });
  });

  it("a failed probe is an error, not an answer: tools stay off and unchecked", async () => {
    const { service } = setup();
    await service.load();
    await service.refreshProbes();
    expect(service.toolsAvailable()).toBe(false);
    const r = (await service.list()).roles.find((x) => x.role === "answer");
    expect(r).toMatchObject({ toolCalling: "unchecked", probe: { state: "error" } });
  });

  it("on and off are the operator's word and are never probed", async () => {
    const { service, probed } = setup(
      baseline({
        providers: {
          local: prov("http://127.0.0.1:1/v1", { toolCalling: "on" }),
          lan: prov("http://10.0.0.2/v1", { toolCalling: "off" }),
        },
        roles: {
          answer: { provider: "lan", model: "a" },
          tools: { provider: "local", model: "t" },
        },
      }),
    );
    await service.load();
    await service.refreshProbes();
    expect(probed).toEqual([]);
    expect(service.toolsAvailable()).toBe(true);
  });

  it("a role change triggers a re-probe of the new model", async () => {
    const { service, probed } = setup(baseline(), {
      tools: { "local:small": true, "lan:big": false },
    });
    await service.load();
    await service.refreshProbes();
    await service.setRole(operator, "tools", { provider: "lan", model: "big" });
    await service.idle();
    expect(probed).toContain("lan:big");
    expect(service.toolsAvailable()).toBe(false);
  });
});

describe("judge check", () => {
  const right = (claim: string): string =>
    JUDGE_CALIBRATION_CASES.find((c) => c.claim === claim)?.verdict === "supported"
      ? "SUPPORTED"
      : "UNSUPPORTED";

  it("measures TPR and TNR over the calibration cases and stores them with the model", async () => {
    const { service } = setup(baseline(), { verdict: () => "supported" });
    await service.load();
    const c = await service.runJudgeCheck(operator);
    expect(c.total).toBe(JUDGE_CALIBRATION_CASES.length);
    expect(c.correct).toBe(JUDGE_CALIBRATION_CASES.length / 2);
    expect(c.agreement).toBeCloseTo(0.5);
    // A judge that says "supported" to everything accepts every good claim and catches no bad one.
    expect(c.tnr).toMatchObject({ hits: 45, total: 45, parse: 0, rate: 1 });
    expect(c.tpr).toMatchObject({ hits: 0, total: 45, parse: 0, rate: 0 });
    expect(c.tpr?.low).toBeCloseTo(0, 10);
    expect(c.tpr?.high).toBeCloseTo(0.0787, 3);
    expect(c.tnr?.low).toBeCloseTo(0.9213, 3);
    expect(c.tnr?.high).toBeCloseTo(1, 10);
    expect(c).toMatchObject({
      provider: "local",
      model: "small",
      stale: false,
      legacy: false,
      belowBar: true,
      below: ["tpr"],
      unparsed: 0,
    });
    const again = await service.judgeCheck();
    expect(again?.agreement).toBeCloseTo(0.5);
    expect(again?.tpr?.rate).toBe(0);
    expect((await service.list()).judge).toMatchObject({
      minAgreement: 0.9,
      minTpr: 0.9,
      minTnr: 0.9,
    });
  });

  it("a judge that says unsupported to everything misses the TNR bar, not the TPR bar", async () => {
    const { service } = setup(baseline(), { verdict: () => "unsupported" });
    await service.load();
    const c = await service.runJudgeCheck(operator);
    expect(c.tpr?.rate).toBe(1);
    expect(c.tnr?.rate).toBe(0);
    expect(c.below).toEqual(["tnr"]);
  });

  it("holds each rate to its own bar", async () => {
    const { service } = setup(baseline(), {
      verdict: () => "unsupported",
      bars: { judgeMinTpr: 0.99, judgeMinTnr: 0 },
    });
    await service.load();
    const c = await service.runJudgeCheck(operator);
    expect(c.below).toEqual([]);
    expect(c.belowBar).toBe(false);
    expect(service.judgeMinTpr).toBe(0.99);
    expect(service.judgeMinTnr).toBe(0);
  });

  it("an imperfect judge misses both bars and the intervals bracket the rates", async () => {
    // Wrong on every third case; the cases alternate in label, so both labels suffer.
    let n = 0;
    const { service } = setup(baseline(), {
      verdict: (claim) =>
        n++ % 3 !== 0 ? right(claim) : right(claim) === "SUPPORTED" ? "UNSUPPORTED" : "SUPPORTED",
    });
    await service.load();
    const c = await service.runJudgeCheck(operator);
    expect(c.below).toEqual(["tpr", "tnr"]);
    for (const r of [c.tpr, c.tnr]) {
      expect(r?.low).toBeLessThanOrEqual(r?.rate ?? 0);
      expect(r?.high).toBeGreaterThanOrEqual(r?.rate ?? 1);
    }
  });

  it("shows a result stored before the rates as agreement only, and stale", async () => {
    const { service, store } = setup(baseline(), { verdict: () => "supported" });
    await service.load();
    await store.put("model-config", {
      id: "judge-check:judge",
      version: 1,
      createdAt: NOW,
      kind: "judge-check",
      name: "judge",
      removed: false,
      updatedAt: NOW.toISOString(),
      updatedBy: "operator:op-1",
      value: {
        agreement: 0.7,
        correct: 14,
        total: 20,
        unparsed: 1,
        at: NOW.toISOString(),
        provider: "local",
        model: "small",
        fingerprint: JSON.stringify(["http://127.0.0.1:11434/v1", "openai-compatible", "small"]),
      },
    });
    const c = await service.judgeCheck();
    expect(c).toMatchObject({
      agreement: 0.7,
      total: 20,
      legacy: true,
      stale: true,
      tpr: null,
      tnr: null,
      belowBar: true,
      below: ["agreement"],
    });
  });

  it("counts an unreadable reply as a miss, and says how many", async () => {
    const { service } = setup(baseline(), { verdict: () => "hmm, hard to say" });
    await service.load();
    const c = await service.runJudgeCheck(operator);
    expect(c.unparsed).toBe(JUDGE_CALIBRATION_CASES.length);
    expect(c.correct).toBe(0);
    // Parse failures are counted apart and are not hits.
    expect(c.tpr).toMatchObject({ hits: 0, parse: 45, total: 45 });
    expect(c.tnr).toMatchObject({ hits: 0, parse: 45, total: 45 });
  });

  it("a perfect judge is not below the bar", async () => {
    const { service } = setup(baseline(), {
      verdict: (claim) => right(claim),
    });
    await service.load();
    const c = await service.runJudgeCheck(operator);
    expect(c.agreement).toBe(1);
    expect(c.belowBar).toBe(false);
  });

  it("a change of the judge role marks the result stale", async () => {
    const { service } = setup(baseline(), { verdict: () => "supported" });
    await service.load();
    await service.runJudgeCheck(operator);
    await service.setRole(operator, "judge", { provider: "lan", model: "other" });
    expect((await service.judgeCheck())?.stale).toBe(true);
    await service.setRole(operator, "judge", null);
    expect((await service.judgeCheck())?.stale).toBe(false);
  });

  it("is operator only", async () => {
    const { service } = setup();
    await service.load();
    expect(await code(service.runJudgeCheck(agent))).toBe("not-operator");
  });
});

describe("test and off-LAN report", () => {
  it("test runs one short completion and keeps the last result", async () => {
    const { service, seen } = setup();
    await service.load();
    const r = await service.test(operator, "local");
    expect(r).toMatchObject({ ok: true, model: "small", at: NOW.toISOString() });
    expect(seen.at(-1)).toMatchObject({ name: "local", model: "small" });
    expect(
      (await service.list()).providers.find((p) => p.name === "local")?.lastTest,
    ).toMatchObject({
      ok: true,
    });
    expect((await service.test(operator, "lan", "m")).ok).toBe(true);
    expect(await code(service.test(operator, "ghost"))).toBe("models.not_found");
  });

  it("test says so when local-only refuses the address", async () => {
    const { service } = setup(
      baseline({
        providers: { cloud: prov("https://cloud.example.com/v1") },
        roles: { answer: { provider: "cloud", model: "c" } },
        localOnly: true,
      }),
    );
    const r = await service.test(operator, "cloud");
    expect(r.ok).toBe(false);
    expect(r.detail).toContain("not a local address");
  });

  it("lists every endpoint that is not private, models and integrations, with what is sent", async () => {
    const store = createMiniStore();
    const service = createModelService({
      store,
      clock: () => NOW,
      baseline: baseline({
        providers: {
          local: prov("http://127.0.0.1:11434/v1"),
          cloud: prov("https://cloud.example.com/v1"),
        },
        roles: { answer: { provider: "local", model: "m" } },
      }),
      judgeMinAgreement: 0.9,
      resolveHost: async (h) => dns[h] ?? [],
      createAdapter: () => null,
      integrations: () => [
        { name: "GitHub", url: "https://api.example.com/v3", sends: "Repository reads." },
        { name: "Registry", url: "http://10.0.0.8:5000", sends: "Image names." },
      ],
    });
    await service.load();
    const report = (await service.list()).offLan;
    expect(report.map((i) => i.name)).toEqual(["Model provider cloud", "GitHub"]);
    expect(report[0]).toMatchObject({ kind: "model", endpoint: "https://cloud.example.com" });
    expect(report[1]).toMatchObject({ kind: "integration", sends: "Repository reads." });
  });
});
