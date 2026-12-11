// Workload-runtime wiring (spec 044, T014): builds the adapters named by the configuration and the
// runtime inventory over them. The core sees only the WorkloadRuntimePort. Unset configuration
// builds nothing and the feature is absent everywhere (FR-014). Tokens are read from the
// environment variable each host names, once, here; they are never logged or put in an error.
import { readFileSync } from "node:fs";
import {
  createRuntimeInventoryService,
  type RuntimeHostConfig,
  type RuntimeInventoryService,
} from "@infra-plane/core";
import { createDockerRuntime } from "@infra-plane/runtime-docker";
import { createDemoRuntimes, createFakeRuntime, type FakeRuntime } from "@infra-plane/runtime-fake";
import type { Config, Env, RuntimeHostEntry } from "./config.js";

export interface BuiltRuntime {
  readonly inventory: RuntimeInventoryService;
  /** The fake runtimes among the hosts, for the demo control port. */
  readonly fakes: readonly FakeRuntime[];
}

export interface RuntimeWiringOptions {
  readonly clock: () => Date;
  /** Where each host's `tokenEnv` is read from. Default: process.env. */
  readonly env?: Env;
  /** Reads a certificate file. Default: UTF-8 from disk. */
  readonly readFile?: (path: string) => string;
}

const hostConfigOf = (
  h: RuntimeHostEntry,
  opts: Required<Pick<RuntimeWiringOptions, "env" | "readFile">> & { clock: () => Date },
): RuntimeHostConfig & { fake?: FakeRuntime } => {
  const vmid = h.vmid ?? null;
  if (h.kind === "fake") {
    const fake = createFakeRuntime({ name: h.name, kind: "fake", clock: opts.clock });
    return { port: fake, vmid, fake };
  }
  const token = h.tokenEnv !== undefined ? opts.env[h.tokenEnv] : undefined;
  const ca = h.caFile !== undefined ? opts.readFile(h.caFile) : undefined;
  const cert = h.certFile !== undefined ? opts.readFile(h.certFile) : undefined;
  const key = h.keyFile !== undefined ? opts.readFile(h.keyFile) : undefined;
  const tls = {
    ...(ca !== undefined ? { ca } : {}),
    ...(cert !== undefined ? { cert } : {}),
    ...(key !== undefined ? { key } : {}),
  };
  return {
    port: createDockerRuntime({
      name: h.name,
      baseUrl: h.url as string,
      ...(token ? { token } : {}),
      ...(Object.keys(tls).length > 0 ? { tls } : {}),
      clock: opts.clock,
    }),
    vmid,
  };
};

/** The runtime inventory for the configuration, or null when no runtime is configured. */
export const buildRuntime = (
  config: Config,
  options: RuntimeWiringOptions,
): BuiltRuntime | null => {
  const rc = config.runtime;
  if (rc === null) return null;
  const opts = {
    clock: options.clock,
    env: options.env ?? process.env,
    readFile: options.readFile ?? ((p: string) => readFileSync(p, "utf8")),
  };
  let hosts: (RuntimeHostConfig & { fake?: FakeRuntime })[];
  if (rc.source === "fake") {
    // Demo only: fake hosts placed on the fake hypervisor's VMs.
    hosts = createDemoRuntimes({ clock: opts.clock }).map((d) => ({
      port: d.runtime,
      vmid: d.vmid,
      fake: d.runtime,
    }));
  } else {
    hosts = rc.hosts.map((h) => hostConfigOf(h, opts));
  }
  const inventory = createRuntimeInventoryService(
    hosts.map(({ port, vmid }) => ({ port, vmid: vmid ?? null })),
    { clock: opts.clock, intervalMs: rc.pollSeconds * 1000 },
  );
  return {
    inventory,
    fakes: hosts.flatMap((h) => (h.fake ? [h.fake] : [])),
  };
};
