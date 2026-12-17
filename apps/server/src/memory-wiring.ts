// The memory wiki's wiring (spec 179): the adapter chosen by IP_MEMORY, the service the API and the
// assistant tool call, and the daily tick that expires notes. Nothing is built when IP_MEMORY is
// unset (SC5). The git adapter is initialised at start-up, naming docs/memory/git.md on failure.
import {
  type AuditService,
  createMemoryService,
  type GuardPort,
  type MemoryConfig,
  type MemoryPort,
  type MemoryService,
  publicMemoryRemote,
} from "@infra-plane/core";
import { createFakeMemory } from "@infra-plane/memory-fake";
import { createGitMemory } from "@infra-plane/memory-git";

/** How often the tick moves expired notes: once a day. */
export const MEMORY_EXPIRY_EVERY_MS = 24 * 60 * 60_000;

/** The adapter the config names, not yet started; null with IP_MEMORY unset. */
export const buildMemoryPort = (
  config: MemoryConfig,
  env: NodeJS.ProcessEnv = process.env,
): (MemoryPort & { init?: () => Promise<void> }) | null => {
  if (config.adapter === "fake") return createFakeMemory();
  if (config.adapter === "git" && config.git) {
    return createGitMemory({
      dir: config.git.dir,
      ...(config.git.gitBin ? { gitBin: config.git.gitBin } : {}),
      ...(config.git.remote ? { remote: config.git.remote } : {}),
      push: config.git.push,
      ...(config.git.tokenEnv ? { tokenEnv: config.git.tokenEnv } : {}),
      env,
    });
  }
  return null;
};

export interface BuiltMemory {
  readonly service: MemoryService;
  /** Driven by the 30 second ticker; expires notes once a day. */
  readonly tick: () => Promise<void>;
}

export const buildMemory = (d: {
  readonly config: MemoryConfig;
  readonly port: MemoryPort | null;
  readonly clock: () => Date;
  readonly audit: Pick<AuditService, "record">;
  /** The guard chain when one is enabled; absent leaves proposals unscreened. */
  readonly guard?: GuardPort | null;
}): BuiltMemory | null => {
  if (!d.port || d.config.adapter === null) return null;
  const service = createMemoryService({
    port: d.port,
    clock: d.clock,
    ttlDays: d.config.ttlDays,
    audit: d.audit,
    guard: d.guard ?? null,
    location: d.config.git?.dir ?? null,
    remote: d.config.git?.remote ? publicMemoryRemote(d.config.git.remote) : null,
    push: d.config.git?.push ?? false,
  });
  let lastRun = Number.NEGATIVE_INFINITY;
  return {
    service,
    tick: async () => {
      const now = d.clock().getTime();
      if (now - lastRun < MEMORY_EXPIRY_EVERY_MS) return;
      await service.expireDue();
      lastRun = now;
    },
  };
};
