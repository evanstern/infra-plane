// Model providers and roles wiring (spec 122, ADR-0110): the baseline under the app's records
// (IP_LLM_FILE, or the old IP_LLM_* variables as one provider named `default`), the adapters, DNS
// for the local-only check, and the list of other integrations for the off-LAN report. A key is
// read from the variable or file a provider names at the moment of use; nothing here logs one.

import { lookup } from "node:dns/promises";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { ModelProviderFields } from "@infra-plane/contracts";
import {
  createModelService,
  type EffectiveProvider,
  type HostResolver,
  type LlmProviderPort,
  type ModelService,
  type ModelsBaseline,
  type OffLanSource,
  parseJudgeCalibration,
  type RecordStorePort,
} from "@infra-plane/core";
import { createDemoLlm } from "@infra-plane/llm-fake";
import type { Config } from "./config.js";
import type { LlmAdapter, OpenAiLlmConfig } from "./qa-wiring.js";

/** The legacy provider's name (spec 122 D2): the old IP_LLM_* variables mean this provider. */
export const LEGACY_PROVIDER = "default";
/** Where a legacy fake provider points: loopback, never called. */
const FAKE_URL = "http://127.0.0.1/v1";

/** `evals/judge/calibration.json` at the repository root (and at /app in the image). */
export const JUDGE_CALIBRATION_FILE = fileURLToPath(
  new URL("../../../evals/judge/calibration.json", import.meta.url),
);

/** Reads and validates the judge's built-in calibration cases (spec 176 D1). */
export const loadJudgeCalibration = (file = JUDGE_CALIBRATION_FILE) =>
  parseJudgeCalibration(JSON.parse(readFileSync(file, "utf8")));

export interface ModelsWiringOptions {
  readonly store: RecordStorePort;
  readonly clock: () => Date;
  /** DNS for the local-only check. Default: the system resolver. */
  readonly resolveHost?: HostResolver;
  /** Where key variables are read from. Default: process.env. */
  readonly env?: Readonly<Record<string, string | undefined>>;
  /** Reads a key file. Default: the file system. */
  readonly readFile?: (path: string) => string;
}

export const systemResolver: HostResolver = async (host) =>
  (await lookup(host, { all: true, verbatim: true })).map((a) => a.address);

/** The configuration under the app's records, or null when no model is configured at all. */
export const modelsBaseline = (config: Config): ModelsBaseline | null => {
  const file = config.models.file;
  if (file) {
    return {
      providers: file.providers,
      roles: file.roles,
      localOnly: file.localOnly,
      fromFile: true,
    };
  }
  const llm = config.llm;
  if (!llm) return null;
  if (llm.kind === "fake") {
    return {
      providers: {
        [LEGACY_PROVIDER]: { adapter: "fake", url: FAKE_URL, toolCalling: "on" },
      },
      roles: { answer: { provider: LEGACY_PROVIDER, model: "fake" } },
      localOnly: false,
      fromFile: false,
    };
  }
  const provider: ModelProviderFields = {
    adapter: "openai-compatible",
    url: llm.url,
    ...(llm.apiKey !== undefined ? { keyEnv: "IP_LLM_API_KEY" } : {}),
    toolCalling: llm.toolCalling === true ? "on" : "off",
  };
  return {
    providers: { [LEGACY_PROVIDER]: provider },
    roles: {
      answer: { provider: LEGACY_PROVIDER, model: llm.model },
      ...(llm.judgeModel !== llm.model
        ? { judge: { provider: LEGACY_PROVIDER, model: llm.judgeModel } }
        : {}),
    },
    localOnly: false,
    fromFile: false,
  };
};

/** Reads a named key, or undefined when it cannot be read now. Never logged. */
const keyReader =
  (f: ModelProviderFields, o: Required<Pick<ModelsWiringOptions, "env" | "readFile">>) =>
  (): string | undefined => {
    try {
      if (f.keyEnv !== undefined) return o.env[f.keyEnv] || undefined;
      if (f.keyFile !== undefined) return o.readFile(f.keyFile).replace(/\r?\n$/, "") || undefined;
    } catch {
      // An unreadable key file is "key not available"; the call then fails at the gateway.
    }
    return undefined;
  };

export interface ModelsAdapterFactories {
  readonly llmOpenai: (config: OpenAiLlmConfig) => LlmAdapter;
}

/** Builds the model service over the baseline, with adapters from the factories. */
export const buildModels = (
  config: Config,
  baseline: ModelsBaseline,
  factories: ModelsAdapterFactories,
  options: ModelsWiringOptions,
): ModelService => {
  const env = options.env ?? process.env;
  const readFile = options.readFile ?? ((p: string) => readFileSync(p, "utf8"));
  const wiring = { env, readFile };
  const legacyKey =
    config.models.file === null && config.llm?.kind === "openai" ? config.llm.apiKey : undefined;

  const createAdapter = (p: EffectiveProvider): LlmProviderPort | null => {
    if (p.fields.adapter === "fake") return createDemoLlm();
    // A model name is chosen per call by the router; this one is only the adapter's default.
    const hint = Object.values(baseline.roles).find((r) => r?.provider === p.name)?.model ?? "";
    const judgeHint = baseline.roles.judge?.provider === p.name ? baseline.roles.judge.model : hint;
    const useLegacy = p.name === LEGACY_PROVIDER && p.source === "file" && legacyKey !== undefined;
    return factories.llmOpenai({
      kind: "openai",
      url: p.fields.url,
      apiKey: useLegacy ? () => legacyKey : keyReader(p.fields, wiring),
      model: hint,
      judgeModel: judgeHint,
      // The router decides whether tools are used; the adapter always offers them.
      toolCalling: true,
      ...(p.fields.timeoutMs !== undefined ? { timeoutMs: p.fields.timeoutMs } : {}),
    });
  };

  return createModelService({
    store: options.store,
    clock: options.clock,
    baseline,
    judgeMinAgreement: config.models.judgeMinAgreement,
    judgeMinTpr: config.models.judgeMinTpr,
    judgeMinTnr: config.models.judgeMinTnr,
    judgeCases: loadJudgeCalibration(),
    resolveHost: options.resolveHost ?? systemResolver,
    createAdapter,
    keyAvailable: (ref) => {
      if (ref.kind === "env") {
        if (ref.name === "IP_LLM_API_KEY" && legacyKey !== undefined) return true;
        return (env[ref.name] ?? "") !== "";
      }
      try {
        return readFile(ref.name).trim() !== "";
      } catch {
        return false;
      }
    },
    integrations: () => offLanSources(config),
  });
};

/**
 * The other integrations' endpoints for the off-LAN report (spec 122 D3). It reads the
 * configuration only: URLs and what each integration sends, never a token.
 */
export const offLanSources = (config: Config): OffLanSource[] => {
  const out: OffLanSource[] = [];
  const add = (name: string, url: string | undefined, sends: string): void => {
    if (url && !out.some((o) => o.name === name && o.url === url)) out.push({ name, url, sends });
  };
  if (config.hypervisor.kind === "proxmox") {
    add("Hypervisor API", config.hypervisor.url, "Inventory and task requests; plans you approve.");
  }
  add("Akashic knowledge", config.akashic?.url, "Search queries made for questions.");
  add("GitHub history", config.history?.apiUrl, "Repository and pull request reads.");
  add("GitHub runbook changes", config.change?.apiUrl, "Draft pull requests for runbook changes.");
  add("GitHub fix pull requests", config.agentPr?.apiUrl, "Draft fix pull requests.");
  for (const s of config.mcpSources) {
    add(`MCP source ${s.name}`, s.url, "Search queries and fetches made for questions.");
  }
  if (config.expiry?.source === "file") {
    for (const s of config.expiry.settings.sources) {
      if (s.adapter === "tailscale") {
        add("Tailscale API", "https://api.tailscale.com", "Device key expiry reads (API key).");
      } else if (s.adapter === "rdap") {
        add(
          "RDAP",
          "https://data.iana.org/rdap/dns.json",
          "The domain names you list, for expiry.",
        );
      }
    }
  }
  if (config.imageUpdates?.source === "file") {
    for (const s of config.imageUpdates.sources) {
      if (s.adapter === "renovate-pr") {
        add("GitHub pull requests (image updates)", "https://api.github.com", "Repository reads.");
      } else if (s.adapter === "registry") {
        for (const r of s.registries) {
          add(`Registry ${r.host}`, `https://${r.host}`, "Image names and tags.");
        }
      }
    }
  }
  if (config.mcpUpstreams?.source === "file") {
    for (const u of config.mcpUpstreams.entries) {
      add(`MCP upstream ${u.name}`, u.url, "Tool calls passed through the gateway.");
    }
  }
  if (config.alerts?.source === "file") {
    for (const n of config.alerts.config.notifiers ?? []) {
      add(`Notifier ${n.name}`, n.url, "Push notifications for alerts.");
    }
  }
  return out;
};
