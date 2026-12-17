// Cited Q&A wiring (TASK-13, T019): picks the LLM adapter and the context sources from
// configuration. The core sees only the two ports (ADR-0005, ADR-0006, ADR-0015).
//
// `QaAdapterFactories` is the typed seam. Every factory is required: there is no fake fallback,
// so a missing adapter is a compile error, never a silently scripted answer. `realQaFactories`
// plugs in the real adapters (llm-openai, source-akashic, source-hypervisor) and is the default.
// Only `IP_LLM_KIND=fake` and `IP_FAKE_SOURCE` select fakes, and config refuses both in production.
// The readiness probes come from the real adapters that were built (`probes`).

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { APP_PAGE_PATTERNS, type WikiProblemView } from "@infra-plane/contracts";
import type {
  AlertService,
  BackupService,
  ContextEngineService,
  ContextSourcePort,
  DetectorViewsSource,
  EngineRegistration,
  HealthService,
  HypervisorPort,
  LlmProviderPort,
  MemoryPort,
  ModelService,
  RuntimeInventoryService,
  StorageService,
  WikiConfigService,
  WikiPort,
} from "@infra-plane/core";
import { createDemoLlm } from "@infra-plane/llm-fake";
import { createOpenAiLlm } from "@infra-plane/llm-openai";
import { createAkashicSource } from "@infra-plane/source-akashic";
import { createAlertsSource } from "@infra-plane/source-alerts";
import { createBackupsSource } from "@infra-plane/source-backups";
import {
  createFakeSource,
  DEMO_CORPUS,
  DEMO_SOURCE_NAME,
  type FakeSource,
} from "@infra-plane/source-fake";
import { createHealthSource } from "@infra-plane/source-health";
import { createHypervisorSource } from "@infra-plane/source-hypervisor";
import { createMemorySource } from "@infra-plane/source-memory";
import { createRuntimeSource } from "@infra-plane/source-runtime";
import { createStorageSource } from "@infra-plane/source-storage";
import { createWikiFolder, type WikiFolder } from "@infra-plane/wiki-folder";
import type { Config, McpSourceEntry } from "./config.js";
import {
  fakeHistorySource,
  type HistorySourceConfig,
  realHistorySource,
} from "./history-wiring.js";
import { fakeNotesSource, realMcpSource } from "./mcp-sources-wiring.js";
import { buildModels, type ModelsWiringOptions, modelsBaseline } from "./models-wiring.js";

/** The OpenAI adapter's settings. `apiKey` may be read at each call (spec 122: a key by reference). */
export interface OpenAiLlmConfig {
  readonly kind: "openai";
  readonly url: string;
  readonly apiKey: string | (() => string | undefined) | undefined;
  readonly model: string;
  readonly judgeModel: string;
  readonly toolCalling?: boolean;
  readonly timeoutMs?: number;
}
export type AkashicSourceConfig = NonNullable<Config["akashic"]>;
export type AppDocsSourceConfig = NonNullable<Config["appDocs"]>;

/** The repository's docs/help, for development: this file is `apps/server/{src,dist}/`. */
export const defaultAppDocsDir = (): string =>
  fileURLToPath(new URL("../../../docs/help", import.meta.url));

/** The package version, for development; the image sets `IP_APP_VERSION` instead. */
export const packageVersion = (): string => {
  try {
    const pkg = JSON.parse(
      readFileSync(fileURLToPath(new URL("../package.json", import.meta.url)), "utf8"),
    ) as { version?: unknown };
    return typeof pkg.version === "string" ? pkg.version : "0.0.0";
  } catch {
    return "0.0.0";
  }
};

/** A readiness check: resolves when the dependency answers, throws a `PortError` otherwise. */
export type Probe = (deadline: Date) => Promise<void>;

/** A model adapter, with the readiness probe the real one has (test fakes omit it). */
export type LlmAdapter = LlmProviderPort & { probe?: Probe };
/** A source adapter, with the readiness probe the real one has (test fakes omit it). */
export type SourceAdapter = ContextSourcePort & { probe?: Probe };

/** Factories for the adapters. All are required. */
export interface QaAdapterFactories {
  llmOpenai: (config: OpenAiLlmConfig) => LlmAdapter;
  sourceAkashic: (config: AkashicSourceConfig, deadlineMs: number) => SourceAdapter;
  sourceHistory: (config: HistorySourceConfig) => SourceAdapter;
  /** The bundled app-docs wiki (spec 096, ADR-0081): its folder and the app's release version. */
  wikiAppDocs: (options: { readonly dir: string; readonly version: string }) => WikiFolder;
  /** One configured MCP search/fetch server (spec 071). */
  sourceMcp: (entry: McpSourceEntry) => SourceAdapter;
  sourceHypervisor: (
    hypervisor: HypervisorPort,
    options: { readonly uiBaseUrl: string },
  ) => SourceAdapter;
  sourceBackups: (backups: BackupService, options: { readonly uiBaseUrl: string }) => SourceAdapter;
  sourceRuntime: (
    runtime: RuntimeInventoryService,
    options: { readonly uiBaseUrl: string },
  ) => SourceAdapter;
  sourceHealth: (health: HealthService, options: { readonly uiBaseUrl: string }) => SourceAdapter;
  sourceStorage: (
    storage: StorageService,
    options: { readonly uiBaseUrl: string },
  ) => SourceAdapter;
  sourceAlerts: (
    alerts: AlertService,
    options: { readonly uiBaseUrl: string; readonly detectors?: DetectorViewsSource },
  ) => SourceAdapter;
  /** The memory wiki's accepted notes (spec 179 D3); absent: the real source. */
  sourceMemory?: (memory: MemoryPort, options: { readonly uiBaseUrl: string }) => SourceAdapter;
}

/** The real adapters, selected by configuration. */
export const realQaFactories: QaAdapterFactories = {
  llmOpenai: (c) =>
    createOpenAiLlm({
      baseUrl: c.url,
      apiKey: c.apiKey,
      model: c.model,
      judgeModel: c.judgeModel,
      toolCalling: c.toolCalling === true,
      ...(c.timeoutMs !== undefined ? { timeoutMs: c.timeoutMs } : {}),
    }),
  sourceAkashic: (c) =>
    createAkashicSource({ name: AKASHIC_SOURCE_NAME, url: c.url, token: c.token }),
  sourceHistory: realHistorySource,
  wikiAppDocs: (o) =>
    createWikiFolder({
      dir: o.dir,
      name: APP_DOCS_WIKI_NAME,
      label: APP_DOCS_WIKI_LABEL,
      version: o.version,
      pages: APP_PAGE_PATTERNS,
    }),
  sourceMcp: realMcpSource,
  sourceHypervisor: (hv, o) =>
    createHypervisorSource(hv, { name: LIVE_SOURCE_NAME, uiBaseUrl: o.uiBaseUrl }),
  sourceBackups: (backups, o) =>
    createBackupsSource(backups, { name: BACKUPS_SOURCE_NAME, uiBaseUrl: o.uiBaseUrl }),
  sourceRuntime: (runtime, o) =>
    createRuntimeSource(runtime, { name: RUNTIME_SOURCE_NAME, uiBaseUrl: o.uiBaseUrl }),
  sourceHealth: (health, o) =>
    createHealthSource(health, { name: HEALTH_SOURCE_NAME, uiBaseUrl: o.uiBaseUrl }),
  sourceStorage: (storage, o) =>
    createStorageSource(storage, { name: STORAGE_SOURCE_NAME, uiBaseUrl: o.uiBaseUrl }),
  sourceAlerts: (alerts, o) =>
    createAlertsSource(alerts, {
      name: ALERTS_SOURCE_NAME,
      uiBaseUrl: o.uiBaseUrl,
      ...(o.detectors ? { detectors: o.detectors } : {}),
    }),
  sourceMemory: (memory, o) =>
    createMemorySource(memory, { name: MEMORY_SOURCE_NAME, uiBaseUrl: o.uiBaseUrl }),
};

/** Readiness probes of the real adapters in use; a key is absent when that dependency is not real. */
export interface QaProbes {
  readonly gateway?: Probe;
  readonly akashic?: Probe;
}

export interface QaPorts {
  /** Null when no model is configured: the Q&A surface answers "model unavailable". */
  readonly llm: LlmProviderPort | null;
  /** Model providers and roles (spec 122); present when `llm` is the router over them. */
  readonly models?: ModelService;
  /** Akashic (when configured), the history source and the MCP sources (when configured), the live-state source, the backups source, the runtime source, then the health source and the alerts source. */
  readonly sources: readonly ContextSourcePort[];
  readonly sourceDeadlineMs: number;
  readonly maxTurns: number;
  /** Token budget for each level-3 judge call. */
  readonly judgeMaxTokens: number;
  /**
   * The external context engines among `sources` (spec 082 D1): Akashic when configured, each MCP
   * source, and in the demo the scripted document source and the notes. Built-in sources are never
   * listed. Absent: no engine.
   */
  readonly engines?: readonly EngineRegistration[];
  /** Set by `withEngines`: the service that observes and reports the engines. */
  readonly engineService?: ContextEngineService;
  /** Demo only: the scripted document source, for its control port. Absent otherwise. */
  readonly fakeSource?: FakeSource;
  /** The wikis the docs tools read, by name (spec 096): the bundled app-docs unless `IP_APP_DOCS=off`. */
  readonly wikis?: ReadonlyMap<string, WikiPort>;
  /** What is wrong with the wikis at start, one line each; the server logs them (spec 096 D3). */
  readonly wikiProblems?: readonly string[];
  /** The bundled wiki as `withWikis` layers the configured ones over it (spec 121). */
  readonly wikiBundled?: {
    readonly port?: WikiPort;
    readonly problems: readonly WikiProblemView[];
    readonly error?: string;
  };
  /** Set by `withWikis`: the wiki settings service, whose live map is `wikis` (spec 121). */
  readonly wikiConfig?: WikiConfigService;
  /** Probes behind `/readyz`. */
  readonly probes: QaProbes;
}

export const AKASHIC_SOURCE_NAME = "akashic";
/** The bundled wiki's name, and the label its citations show (spec 096, ADR-0081). */
export const APP_DOCS_WIKI_NAME = "app-docs";
export const APP_DOCS_WIKI_LABEL = "App docs";
export const LIVE_SOURCE_NAME = "hypervisor";
export const BACKUPS_SOURCE_NAME = "backups";
export const RUNTIME_SOURCE_NAME = "runtime";
export const HEALTH_SOURCE_NAME = "health";
export const STORAGE_SOURCE_NAME = "storage";
export const ALERTS_SOURCE_NAME = "alerts";
export const HISTORY_SOURCE_NAME = "history";
export const MEMORY_SOURCE_NAME = "memory";

export const buildQaPorts = (
  config: Config,
  hypervisor: HypervisorPort,
  factories: QaAdapterFactories = realQaFactories,
  /** The backup service; when absent no backups source is registered. */
  backups?: BackupService,
  /** The runtime inventory; when absent (no runtime configured) no runtime source is registered. */
  runtime?: RuntimeInventoryService,
  /** The health service; when absent (no source and no runtime) no health source is registered. */
  health?: HealthService,
  /** The storage service; when absent (no storage configured) no storage source is registered. */
  storage?: StorageService,
  /** The alert service; when absent (alerts not configured) no alerts source is registered. */
  alerts?: { readonly service: AlertService; readonly detectors?: DetectorViewsSource },
  /**
   * Model providers and roles (spec 122): given, the model is the router over the effective set
   * and `QaPorts.models` is the service behind Settings > Models. Absent, the configured adapter
   * is used directly (a caller without a record store).
   */
  modelsOptions?: ModelsWiringOptions,
  /** The memory wiki (spec 179); when absent (IP_MEMORY unset) no memory source is registered. */
  memory?: MemoryPort,
): QaPorts => {
  let llm: LlmProviderPort | null = null;
  let gateway: Probe | undefined;
  let models: ModelService | undefined;
  const baseline = modelsOptions ? modelsBaseline(config) : null;
  if (modelsOptions && baseline) {
    models = buildModels(config, baseline, factories, modelsOptions);
    llm = models.llm;
    const answer = baseline.roles.answer;
    if (answer && baseline.providers[answer.provider]?.adapter === "openai-compatible") {
      const router = models.llm;
      gateway = (deadline) => router.probe(deadline);
    }
  } else {
    if (config.llm?.kind === "fake") llm = createDemoLlm();
    if (config.llm?.kind === "openai") {
      const adapter = factories.llmOpenai(config.llm);
      llm = adapter;
      gateway = adapter.probe?.bind(adapter);
    }
  }

  const sources: ContextSourcePort[] = [];
  const engines: EngineRegistration[] = [];
  const engine = (adapter: string, port: ContextSourcePort, deadlineMs?: number): void => {
    engines.push({
      name: port.name,
      adapter,
      port,
      ...(deadlineMs !== undefined ? { deadlineMs } : {}),
    });
  };
  let fakeSource: FakeSource | undefined;
  let akashic: Probe | undefined;
  if (config.fakeSource) {
    // Demo only: a scripted document source stands in for Akashic (IP_FAKE_SOURCE).
    fakeSource = createFakeSource({ name: DEMO_SOURCE_NAME, kind: "document", items: DEMO_CORPUS });
    sources.push(fakeSource);
    engine("akashic", fakeSource);
    // The demo's commits and pull requests ride along with the demo documents (spec 070 D5).
    sources.push(fakeHistorySource());
    // The demo's personal notes: searched only when the operator opts in (spec 071).
    const notes = fakeNotesSource();
    sources.push(notes);
    engine("source-mcp", notes);
  } else if (config.akashic) {
    const adapter = factories.sourceAkashic(config.akashic, config.sourceDeadlineMs);
    sources.push(adapter);
    engine("akashic", adapter);
    akashic = adapter.probe?.bind(adapter);
  }
  // Commits and pull requests of the configured repositories (spec 070), next to the documents.
  if (config.history) sources.push(factories.sourceHistory(config.history));
  // MCP search/fetch servers from IP_MCP_SOURCES_FILE (spec 071), after the other documents.
  for (const entry of config.mcpSources) {
    const adapter = factories.sourceMcp(entry);
    sources.push(adapter);
    engine("source-mcp", adapter, entry.timeoutMs);
  }
  // The hypervisor connection is always configured, so the live-state source is always on.
  sources.push(factories.sourceHypervisor(hypervisor, { uiBaseUrl: config.publicUrl }));
  // Backup state is live too, so it follows the hypervisor source (spec 030, R9).
  if (backups) sources.push(factories.sourceBackups(backups, { uiBaseUrl: config.publicUrl }));
  // Workload state is live too (spec 044); the source exists only when a runtime is configured.
  if (runtime) sources.push(factories.sourceRuntime(runtime, { uiBaseUrl: config.publicUrl }));

  // Health is live too (spec 045); the source exists only when the service does.
  if (health) sources.push(factories.sourceHealth(health, { uiBaseUrl: config.publicUrl }));

  // Storage is live too (spec 060); the source exists only when the service does.
  if (storage) sources.push(factories.sourceStorage(storage, { uiBaseUrl: config.publicUrl }));
  // Alert groups are live too (spec 059); the source exists only when alerts are configured.
  if (alerts) {
    sources.push(
      factories.sourceAlerts(alerts.service, {
        uiBaseUrl: config.publicUrl,
        ...(alerts.detectors ? { detectors: alerts.detectors } : {}),
      }),
    );
  }

  // The memory wiki's accepted notes (spec 179 D3); the source exists only when memory is on. It
  // reads accepted notes only, so a pending note never reaches a prompt.
  if (memory) {
    const make = factories.sourceMemory ?? realQaFactories.sourceMemory;
    if (make) sources.push(make(memory, { uiBaseUrl: config.publicUrl }));
  }

  // The app's own docs wiki (spec 096, ADR-0081): read through the docs tools, on unless
  // IP_APP_DOCS=off. A malformed wiki still serves its valid notes; an unreadable folder turns the
  // tools off and says why.
  const wikis = new Map<string, WikiPort>();
  const wikiProblems: string[] = [];
  let wikiBundled: QaPorts["wikiBundled"];
  if (config.appDocs) {
    try {
      const wiki = factories.wikiAppDocs({
        dir: config.appDocs.dir ?? defaultAppDocsDir(),
        version: config.appDocs.version ?? packageVersion(),
      });
      wikis.set(wiki.describe().name, wiki);
      const found = wiki.validate();
      for (const p of found) wikiProblems.push(`${p.note ?? "INDEX.md"}: ${p.message}`);
      wikiBundled = {
        port: wiki,
        problems: found.map((p) => ({ note: p.note, message: p.message })),
      };
    } catch (e) {
      const message = e instanceof Error ? e.message : "the app docs wiki could not be read";
      wikiProblems.push(message);
      wikiBundled = { problems: [], error: message };
    }
  }

  return {
    llm,
    ...(models ? { models } : {}),
    sources,
    engines,
    ...(wikis.size > 0 ? { wikis } : {}),
    ...(wikiProblems.length > 0 ? { wikiProblems } : {}),
    ...(wikiBundled ? { wikiBundled } : {}),
    sourceDeadlineMs: config.sourceDeadlineMs,
    maxTurns: config.qaMaxTurns,
    judgeMaxTokens: config.qaJudgeMaxTokens,
    ...(fakeSource ? { fakeSource } : {}),
    probes: {
      ...(gateway ? { gateway } : {}),
      ...(akashic ? { akashic } : {}),
    },
  };
};
