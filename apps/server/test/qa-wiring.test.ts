import {
  createBackupService,
  createInventoryService,
  DEFAULT_SUBJECTS_CONFIG,
} from "@infra-plane/core";
import { createFakeHypervisor } from "@infra-plane/hypervisor-fake";
import { createFakeLlm } from "@infra-plane/llm-fake";
import { createFakeSource } from "@infra-plane/source-fake";
import { createMemoryStore } from "@infra-plane/store-memory";
import { describe, expect, it } from "vitest";
import { type Env, loadConfig } from "../src/config.js";
import { buildQaPorts } from "../src/qa-wiring.js";

const base: Env = {
  IP_PUBLIC_URL: "http://localhost:8080",
  IP_DATABASE_URL: "postgres://ip:ip-db-pass@db.example.internal/ip",
  IP_SESSION_SECRET: "s3cr3t-value-that-is-long-enough-123456",
  IP_OIDC_ISSUER: "https://id.example.internal",
  IP_OIDC_CLIENT_ID: "infra-plane",
  IP_OIDC_CLIENT_SECRET: "client-secret-value",
  IP_OIDC_OPERATOR_GROUP: "ops",
  IP_HYPERVISOR: "fake",
  // The app-docs source is on by default (spec 096); the cases below that list sources turn it off.
  IP_APP_DOCS: "off",
};
const openai: Env = {
  ...base,
  IP_LLM_KIND: "openai",
  IP_LLM_URL: "https://llm.example.internal/v1",
  IP_LLM_MODEL: "model-a",
};
const akashic: Env = { IP_AKASHIC_URL: "https://akashic.example.internal/mcp" };
const hv = createFakeHypervisor();

describe("Q&A wiring", () => {
  it("wires no model and only the live source by default", () => {
    const qa = buildQaPorts(loadConfig(base), hv);
    expect(qa.llm).toBeNull();
    expect(qa.sources.map((s) => s.name)).toEqual(["hypervisor"]);
    expect(qa.sources[0]?.capabilities().kind).toBe("live");
    expect(qa.sourceDeadlineMs).toBe(4000);
    expect(qa.maxTurns).toBe(10);
    expect(qa.judgeMaxTokens).toBe(256);
  });

  it("adds the app-docs source by default as an exact-version document source (spec 096)", async () => {
    const qa = buildQaPorts(
      loadConfig({ ...base, IP_APP_DOCS: "on", IP_APP_VERSION: "1.4.0" }),
      hv,
    );
    expect(qa.sources.map((s) => s.name)).toEqual(["app-docs", "hypervisor"]);
    expect(qa.sources[0]?.capabilities()).toEqual({
      currentVersion: true,
      versionBasis: "exact",
      kind: "document",
    });
    const hits = await qa.sources[0]?.search("create a schedule", new Date(Date.now() + 2000));
    expect(hits?.[0]?.id).toBe("schedules-and-agents#create-a-schedule");
    const item = await qa.sources[0]?.fetch(hits?.[0]?.id ?? "", new Date(Date.now() + 2000));
    expect(item?.ref.version).toBe("1.4.0");
  });

  it("leaves the app-docs source out when IP_APP_DOCS=off", () => {
    const qa = buildQaPorts(loadConfig(base), hv);
    expect(qa.sources.map((s) => s.name)).toEqual(["hypervisor"]);
  });

  it("adds Akashic only when its URL is set; the live source is always last and on", () => {
    const qa = buildQaPorts(loadConfig({ ...base, ...akashic }), hv);
    expect(qa.sources.map((s) => s.name)).toEqual(["akashic", "hypervisor"]);
  });

  it("adds the history source after Akashic when repositories are configured (spec 070)", () => {
    const qa = buildQaPorts(
      loadConfig({
        ...base,
        ...akashic,
        IP_HISTORY_REPOS: "example/infra",
        IP_GITHUB_TOKEN: "ghp-placeholder-token",
      }),
      hv,
    );
    expect(qa.sources.map((s) => s.name)).toEqual(["akashic", "history", "hypervisor"]);
    expect(qa.sources[1]?.capabilities().kind).toBe("document");
  });

  it("adds the fake history source next to the demo documents under IP_FAKE_SOURCE", async () => {
    const qa = buildQaPorts(loadConfig({ ...base, IP_FAKE_SOURCE: "true" }), hv);
    expect(qa.sources.map((s) => s.name)).toEqual(["docs", "history", "notes", "hypervisor"]);
    const hits = await qa.sources[1]?.search(
      "why is demo-web configured like this",
      new Date(Date.now() + 2000),
    );
    expect(hits?.some((h) => h.id.startsWith("pr:example/infra#"))).toBe(true);
  });

  it("every configured LLM adapter declares nativeCitations: false", () => {
    for (const env of [{ ...base, IP_LLM_KIND: "fake" }, openai]) {
      const qa = buildQaPorts(loadConfig(env), hv);
      expect(qa.llm).not.toBeNull();
      expect(qa.llm?.capabilities().nativeCitations).toBe(false);
    }
  });

  it("selects the real adapters by default when the configuration names them", async () => {
    const qa = buildQaPorts(loadConfig({ ...openai, ...akashic }), hv);
    expect(qa.llm).not.toBeNull();
    expect(qa.llm?.capabilities()).toEqual({ streaming: true, nativeCitations: false });
    const [doc, live] = qa.sources;
    expect(doc?.name).toBe("akashic");
    expect(doc?.capabilities().versionBasis).toBe("as-indexed");
    expect(live?.name).toBe("hypervisor");
    expect(live?.capabilities().versionBasis).toBe("live");
    // The live source links to this UI by the configured public URL.
    const vm = await live?.fetch("vm/node-a/9001", new Date(Date.now() + 2000));
    expect(vm?.ref.url).toBe("http://localhost:8080/vms/9001");
  });

  it("returns the probes of the real adapters it built, and none for fakes or unset", () => {
    expect(buildQaPorts(loadConfig(base), hv).probes).toEqual({});
    expect(buildQaPorts(loadConfig({ ...base, IP_LLM_KIND: "fake" }), hv).probes).toEqual({});
    const real = buildQaPorts(loadConfig({ ...openai, ...akashic }), hv);
    expect(typeof real.probes.gateway).toBe("function");
    expect(typeof real.probes.akashic).toBe("function");
    const gatewayOnly = buildQaPorts(loadConfig(openai), hv);
    expect(typeof gatewayOnly.probes.gateway).toBe("function");
    expect(gatewayOnly.probes.akashic).toBeUndefined();
    const demo = buildQaPorts(
      loadConfig({ ...base, IP_FAKE_SOURCE: "true", IP_LLM_KIND: "fake" }),
      hv,
    );
    expect(demo.probes).toEqual({});
  });

  it("takes the probes from the factories' adapters, and tolerates adapters without one", async () => {
    const calls: string[] = [];
    const llm = Object.assign(createFakeLlm(), {
      probe: async () => {
        calls.push("gateway");
      },
    });
    const doc = Object.assign(createFakeSource({ name: "akashic" }), {
      probe: async () => {
        calls.push("akashic");
      },
    });
    const qa = buildQaPorts(loadConfig({ ...openai, ...akashic }), hv, {
      llmOpenai: () => llm,
      sourceAkashic: () => doc,
      sourceHypervisor: () => createFakeSource({ name: "hypervisor", kind: "live" }),
      sourceBackups: () => createFakeSource({ name: "backups", kind: "live" }),
      sourceRuntime: () => createFakeSource({ name: "runtime", kind: "live" }),
      sourceHealth: () => createFakeSource({ name: "health", kind: "live" }),
      sourceStorage: () => createFakeSource({ name: "storage", kind: "live" }),
      sourceAlerts: () => createFakeSource({ name: "alerts", kind: "live" }),
      sourceHistory: () => createFakeSource({ name: "history", kind: "document" }),
      sourceAppDocs: () => createFakeSource({ name: "app-docs", kind: "document" }),
      sourceMcp: (e) => createFakeSource({ name: e.name, kind: "document" }),
    });
    await qa.probes.gateway?.(new Date());
    await qa.probes.akashic?.(new Date());
    expect(calls).toEqual(["gateway", "akashic"]);
    const bare = buildQaPorts(loadConfig({ ...openai, ...akashic }), hv, {
      llmOpenai: () => createFakeLlm(),
      sourceAkashic: () => createFakeSource({ name: "akashic" }),
      sourceHypervisor: () => createFakeSource({ name: "hypervisor", kind: "live" }),
      sourceBackups: () => createFakeSource({ name: "backups", kind: "live" }),
      sourceRuntime: () => createFakeSource({ name: "runtime", kind: "live" }),
      sourceHealth: () => createFakeSource({ name: "health", kind: "live" }),
      sourceStorage: () => createFakeSource({ name: "storage", kind: "live" }),
      sourceAlerts: () => createFakeSource({ name: "alerts", kind: "live" }),
      sourceHistory: () => createFakeSource({ name: "history", kind: "document" }),
      sourceAppDocs: () => createFakeSource({ name: "app-docs", kind: "document" }),
      sourceMcp: (e) => createFakeSource({ name: e.name, kind: "document" }),
    });
    expect(bare.probes).toEqual({});
  });

  it("uses a real adapter factory when one is supplied", () => {
    const real = createFakeLlm();
    const liveSource = createFakeSource({ name: "hypervisor", kind: "live" });
    const docSource = createFakeSource({ name: "akashic" });
    const qa = buildQaPorts(loadConfig({ ...openai, ...akashic }), hv, {
      llmOpenai: (c) => {
        expect(c.model).toBe("model-a");
        return real;
      },
      sourceAkashic: () => docSource,
      sourceHypervisor: () => liveSource,
      sourceBackups: () => createFakeSource({ name: "backups", kind: "live" }),
      sourceRuntime: () => createFakeSource({ name: "runtime", kind: "live" }),
      sourceHealth: () => createFakeSource({ name: "health", kind: "live" }),
      sourceStorage: () => createFakeSource({ name: "storage", kind: "live" }),
      sourceAlerts: () => createFakeSource({ name: "alerts", kind: "live" }),
      sourceHistory: () => createFakeSource({ name: "history", kind: "document" }),
      sourceAppDocs: () => createFakeSource({ name: "app-docs", kind: "document" }),
      sourceMcp: (e) => createFakeSource({ name: e.name, kind: "document" }),
    });
    expect(qa.llm).toBe(real);
    expect(qa.sources).toEqual([docSource, liveSource]);
  });

  it("registers the backups source after the hypervisor source when a backup service is given", async () => {
    const backups = createBackupService({
      sources: [],
      inventory: createInventoryService(hv, { clock: () => new Date() }),
      subjectsConfig: DEFAULT_SUBJECTS_CONFIG,
      store: createMemoryStore(),
      clock: () => new Date(),
    });
    const qa = buildQaPorts(loadConfig({ ...base, ...akashic }), hv, undefined, backups);
    expect(qa.sources.map((s) => s.name)).toEqual(["akashic", "hypervisor", "backups"]);
    const live = qa.sources[2];
    expect(live?.capabilities()).toEqual({
      currentVersion: true,
      versionBasis: "live",
      kind: "live",
    });
    // The source links to this UI by the configured public URL.
    const item = await live?.fetch("backups", new Date(Date.now() + 2000));
    expect(item?.ref.url).toBe("http://localhost:8080/backups");
  });

  it("selects the scripted demo document source by IP_FAKE_SOURCE, never by default", async () => {
    expect(buildQaPorts(loadConfig(base), hv).fakeSource).toBeUndefined();
    const qa = buildQaPorts(
      loadConfig({ ...base, IP_FAKE_SOURCE: "true", IP_LLM_KIND: "fake" }),
      hv,
    );
    expect(qa.sources.map((s) => s.name)).toEqual(["docs", "history", "notes", "hypervisor"]);
    expect(qa.sources[0]).toBe(qa.fakeSource);
    const hits = await qa.sources[0]?.search(
      "Where is the backup runbook?",
      new Date(Date.now() + 2000),
    );
    expect(hits?.map((h) => h.id)).toEqual(["runbook"]);
    // A question about something else finds nothing in the corpus.
    expect(
      await qa.sources[0]?.search(
        "What is the warranty on the coffee machine?",
        new Date(Date.now() + 2000),
      ),
    ).toEqual([]);
  });
});
