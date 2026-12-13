// Expiry watch wiring (spec 065, ADR-0044): builds the expiry sources the configuration names, the
// expiry service over them and the `expiry.collect` job kind. The core sees only ExpirySourcePort.
// Unset configuration builds nothing and the feature is absent everywhere (the routes answer
// `configured: false`, the operations are left out, no job kind is offered). A Tailscale API key is
// read from the environment variable its entry names, once, here; it is never logged or put in an
// error, and an unset variable refuses by its name only.

import { createPluginExpirySource } from "@infra-plane/adapter-plugin-mcp";
import {
  createExpiryCollectJob,
  createExpiryService,
  type ExpiryService,
  type ExpirySourcePort,
  type InventoryService,
  type JobKind,
  type RecordStorePort,
} from "@infra-plane/core";
import { createDemoExpiry, type FakeExpiry } from "@infra-plane/expiry-fake";
import { createRdapExpiry } from "@infra-plane/expiry-rdap";
import { createTailscaleExpiry } from "@infra-plane/expiry-tailscale";
import { createTlsExpiry } from "@infra-plane/expiry-tls";
import type { Config, Env } from "./config.js";
import { describedOnFirstUse, pluginsFor } from "./plugins-wiring.js";

export interface BuiltExpiry {
  readonly service: ExpiryService;
  /** Registered into the scheduler's job registry; absent everywhere else. */
  readonly job: JobKind;
  /** The cadence `expiry.collect` is seeded with on first start (a duration such as `6h`). */
  readonly collectEvery: string;
  /** The fake sources among the configured ones, for the demo control port. */
  readonly fakes: readonly FakeExpiry[];
}

export interface ExpiryWiringOptions {
  readonly clock: () => Date;
  readonly store: RecordStorePort;
  /** A VM whose name equals a Tailscale device's host name places that device on the VM (D4). */
  readonly inventory?: Pick<InventoryService, "snapshot">;
  /** Where each credential variable is read from. Default: process.env. */
  readonly env?: Env;
  /** Ids of the items a certificate renewal entry covers (spec 111); read each time the report is built. */
  readonly renewableItems?: () => readonly string[];
}

export const buildExpiry = (config: Config, options: ExpiryWiringOptions): BuiltExpiry | null => {
  const ec = config.expiry;
  if (ec === null) return null;
  const env = options.env ?? process.env;
  const common = {
    store: options.store,
    clock: options.clock,
    ...(options.renewableItems ? { renewableItems: options.renewableItems } : {}),
  };
  if (ec.source === "fake") {
    // Demo only: one fake source with a certificate in each state, a domain, a key and tunnels.
    const fake = createDemoExpiry({ clock: options.clock });
    const service = createExpiryService({ ...common, sources: [fake] });
    return {
      service,
      job: createExpiryCollectJob(service),
      collectEvery: "5m",
      fakes: [fake],
    };
  }
  const s = ec.settings;
  const entityOf = (host: string): string | null => {
    const vm = options.inventory?.snapshot().vms.find((v) => v.name === host);
    return vm ? `vm:${vm.ref.vmid}` : null;
  };
  const sources: ExpirySourcePort[] = s.sources.map((src) => {
    if (src.adapter === "plugin") {
      // Spec 126: an out-of-process plugin; the client is shared with the other ports.
      return describedOnFirstUse(
        createPluginExpirySource({
          name: src.name,
          client: pluginsFor(config, env).client(src.plugin),
        }),
      );
    }
    if (src.adapter === "tls") {
      return createTlsExpiry({
        name: src.name,
        targets: src.targets,
        timeoutMs: src.timeoutMs,
      });
    }
    if (src.adapter === "rdap") {
      return createRdapExpiry({
        name: src.name,
        domains: src.domains,
        bootstrapUrl: src.bootstrapUrl,
        timeoutMs: src.timeoutMs,
      });
    }
    const apiKey = env[src.apiKeyEnv];
    if (apiKey === undefined || apiKey === "") {
      throw new Error(`expiry source ${src.name}: variable ${src.apiKeyEnv} is not set`);
    }
    return createTailscaleExpiry({
      name: src.name,
      tailnet: src.tailnet,
      apiKey,
      baseUrl: src.baseUrl,
      timeoutMs: src.timeoutMs,
      entityOf,
    });
  });
  const service = createExpiryService({
    ...common,
    sources,
    fileWindows: s.windows,
    tunnelDownAfterMinutes: s.tunnelDownAfterMinutes,
  });
  return { service, job: createExpiryCollectJob(service), collectEvery: s.collectEvery, fakes: [] };
};
