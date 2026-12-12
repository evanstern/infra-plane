// Host hygiene wiring (spec 048): builds the HostFactsPort named by the configuration, the hygiene
// service over it and the stored facts, and the `hygiene.collect` job kind. The core sees only
// HostFactsPort. Unset configuration builds nothing: the feature is absent (the routes answer empty
// and `configured: false`, the operations are left out, no job kind is offered). Private keys are
// read in host-wiring.ts, which builds the facts port and the write port together.
import {
  createHygieneCollectJob,
  createHygieneService,
  type HostActionsPort,
  type HostFactsPort,
  type HygieneService,
  type InventoryService,
  type JobKind,
  type RecordStorePort,
} from "@infra-plane/core";
import type { Config, Env } from "./config.js";
import { buildHostPorts } from "./host-wiring.js";

export interface BuiltHygiene {
  readonly port: HostFactsPort;
  readonly service: HygieneService;
  /** Registered into the scheduler's job registry; absent everywhere else. */
  readonly job: JobKind;
}

export interface HygieneWiringOptions {
  readonly clock: () => Date;
  readonly store: RecordStorePort;
  readonly inventory: Pick<InventoryService, "snapshot">;
  /** Where each target's key variable is read from. Default: process.env. */
  readonly env?: Env;
  /**
   * The facts port to use in place of building one from the configuration: the one the write gate
   * shares (host-wiring.ts), or a test's.
   */
  readonly port?: HostFactsPort;
  /** The host-actions port the write gate shares: its targets are the hosts that can be patched. */
  readonly actions?: Pick<HostActionsPort, "targets">;
}

/** The hygiene service and job for the configuration, or null when hygiene is not configured. */
export const buildHygiene = (
  config: Config,
  options: HygieneWiringOptions,
): BuiltHygiene | null => {
  const hc = config.hygiene;
  if (hc === null && !options.port) return null;
  // The port the host ports built (shared with the write gate), or the one a test hands in.
  const port: HostFactsPort | undefined =
    options.port ??
    buildHostPorts(config, {
      clock: options.clock,
      store: options.store,
      ...(options.env ? { env: options.env } : {}),
    })?.facts;
  if (!port) return null;
  const service = createHygieneService({
    store: options.store,
    port,
    inventory: options.inventory,
    clock: options.clock,
    ...(options.actions ? { actions: options.actions } : {}),
  });
  const job = createHygieneCollectJob({
    port,
    store: options.store,
    inventory: options.inventory,
    clock: options.clock,
  });
  return { port, service, job };
};
