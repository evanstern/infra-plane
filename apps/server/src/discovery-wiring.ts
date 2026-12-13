// Discovery wiring (spec 129, ADR-0120): builds the passive instances, the scan instance, the
// source-of-truth port and the known sources IP_DISCOVERY_FILE (or the demo's IP_DISCOVERY=fake)
// names, and the discovery service over them. Unset configuration builds nothing and the feature is
// absent everywhere (no Unadopted group, no scan or adopt, list_discovered_devices left out of every
// tool set). A Pi-hole password and a NetBox token are named by environment variables the adapters
// read themselves; nothing secret is read here or logged.
import { readFileSync } from "node:fs";
import type { DiscoveryFile } from "@infra-plane/contracts";
import {
  type CatalogService,
  createDiscoveryService,
  createHypervisorDiscovery,
  createRuntimeDiscovery,
  type DiscoveryPort,
  type DiscoveryService,
  type HostAccessService,
  type HypervisorPort,
  type KnownSource,
  type NetworkService,
  type RecordStorePort,
  type RuntimeInventoryService,
  type ScanSubnet,
  type SourceOfTruthPort,
} from "@infra-plane/core";
import {
  createDemoDiscovery,
  DEMO_SUBNET,
  type DemoDiscovery,
  type DiscoveryControl,
  startDiscoveryControl,
} from "@infra-plane/discovery-fake";
import { createNmapDiscovery } from "@infra-plane/discovery-nmap";
import { createPiholeDiscovery } from "@infra-plane/discovery-pihole";
import { createNetboxSourceOfTruth } from "@infra-plane/sot-netbox";
import type { Config, Env } from "./config.js";
import { caFetch } from "./network-wiring.js";

export interface DiscoveryWiringOptions {
  readonly store: RecordStorePort;
  readonly clock: () => Date;
  readonly hypervisor: HypervisorPort;
  /** The runtime inventory, for the runtime instance; absent when no runtime host is configured. */
  readonly runtime?: Pick<RuntimeInventoryService, "runtimes"> | null;
  readonly hostAccess?: Pick<HostAccessService, "targets"> | undefined;
  /** The network service, whose A records make addresses known. */
  readonly network?: Pick<NetworkService, "records"> | null;
  /** The catalog, reached late (adopt writes it). */
  readonly catalog: () => CatalogService | undefined;
  readonly env?: Env;
  /** Test seam: how a file (a CA) is read. Default: node:fs. */
  readonly readFile?: (path: string) => string;
}

export interface DiscoveryWiring {
  readonly service: DiscoveryService;
  /** The demo's fakes, for the control port; null for a file configuration. */
  readonly demo: DemoDiscovery | null;
}

const IPV4 = /^\d{1,3}(?:\.\d{1,3}){3}$/;

const fetchFor = (
  url: string,
  caFile: string | undefined,
  insecure: boolean | undefined,
  readFile: (p: string) => string,
): typeof fetch | undefined => {
  if (!url.startsWith("https:")) return undefined;
  if (caFile === undefined && insecure !== true) return undefined;
  return caFetch(caFile === undefined ? undefined : readFile(caFile), insecure === true);
};

const knownSourcesOf = (opts: DiscoveryWiringOptions): KnownSource[] => {
  const out: KnownSource[] = [];
  const access = opts.hostAccess;
  if (access) {
    out.push({
      name: "host-access",
      read: async () => ({
        macs: [],
        ips: (await access.targets()).map((t) => t.address).filter((a) => IPV4.test(a)),
      }),
    });
  }
  const network = opts.network;
  if (network) {
    out.push({
      name: "dns-records",
      read: async () => {
        const res = await network.records();
        const ips = res.rows
          .filter((r) => r.type === "A")
          .map((r) => r.live ?? r.declared ?? "")
          .filter((v) => IPV4.test(v));
        return { macs: [], ips };
      },
    });
  }
  return out;
};

const fromFile = (
  settings: DiscoveryFile,
  opts: DiscoveryWiringOptions,
): {
  instances: DiscoveryPort[];
  subnets: ScanSubnet[];
  sot: { port: SourceOfTruthPort; intervalMs: number } | null;
} => {
  const readFile = opts.readFile ?? ((p: string) => readFileSync(p, "utf8"));
  const env = opts.env ?? process.env;
  const instances: DiscoveryPort[] = [];
  const scanNames: string[] = [];
  const allow = (settings.scan?.subnets ?? []).map((s) => s.cidr);
  for (const i of settings.instances) {
    switch (i.kind) {
      case "pihole-dhcp": {
        const f = fetchFor(i.url, i.caFile, i.insecureTls, readFile);
        instances.push(
          createPiholeDiscovery({
            instance: i.name,
            url: i.url,
            passwordEnv: i.passwordEnv,
            env,
            clock: opts.clock,
            ...(f ? { fetch: f } : {}),
          }),
        );
        break;
      }
      case "hypervisor":
        instances.push(
          createHypervisorDiscovery({
            instance: i.name,
            hypervisor: opts.hypervisor,
            clock: opts.clock,
          }),
        );
        break;
      case "runtime": {
        const runtime = opts.runtime;
        instances.push(
          createRuntimeDiscovery({
            instance: i.name,
            clock: opts.clock,
            runtimes: () => [...(runtime?.runtimes().values() ?? [])].map((e) => e.port),
          }),
        );
        break;
      }
      case "scan-nmap":
        scanNames.push(i.name);
        instances.push(
          createNmapDiscovery({
            instance: i.name,
            allow,
            clock: opts.clock,
            ...(i.binary !== undefined ? { binary: i.binary } : {}),
            ...(i.timeoutSec !== undefined ? { timeoutSec: i.timeoutSec } : {}),
            ...(settings.scan?.maxPrefix !== undefined
              ? { maxPrefix: settings.scan.maxPrefix }
              : {}),
            ...(settings.scan?.ports !== undefined ? { ports: settings.scan.ports } : {}),
          }),
        );
        break;
      default:
        break;
    }
  }
  const subnets: ScanSubnet[] = (settings.scan?.subnets ?? []).map((s) => ({
    cidr: s.cidr,
    probes: s.probes ?? ["ping", "tcp-top"],
    instance: s.instance ?? (scanNames[0] as string),
  }));
  let sot: { port: SourceOfTruthPort; intervalMs: number } | null = null;
  const s = settings.sourceOfTruth;
  if (s?.kind === "netbox") {
    const f = fetchFor(s.url, s.caFile, s.insecureTls, readFile);
    sot = {
      port: createNetboxSourceOfTruth({
        instance: "netbox",
        url: s.url,
        tokenEnv: s.tokenEnv,
        env,
        ...(f ? { fetch: f } : {}),
      }),
      intervalMs: (s.intervalMinutes ?? 15) * 60_000,
    };
  }
  return { instances, subnets, sot };
};

export const buildDiscoveryWiring = (
  config: Config,
  opts: DiscoveryWiringOptions,
): DiscoveryWiring | null => {
  const d = config.discovery;
  if (d === null) return null;
  let instances: DiscoveryPort[];
  let subnets: ScanSubnet[];
  let sot: { port: SourceOfTruthPort; intervalMs: number } | null;
  let demo: DemoDiscovery | null = null;
  let forgetDays: number | undefined;
  if (d.source === "fake") {
    demo = createDemoDiscovery({ clock: opts.clock });
    instances = [
      demo.discovery,
      createHypervisorDiscovery({
        instance: "demo-vms",
        hypervisor: opts.hypervisor,
        clock: opts.clock,
      }),
    ];
    subnets = [
      { cidr: DEMO_SUBNET, probes: ["ping", "tcp-top"], instance: demo.discovery.instance },
    ];
    sot = { port: demo.sourceOfTruth, intervalMs: 15 * 60_000 };
  } else {
    ({ instances, subnets, sot } = fromFile(d.settings, opts));
    forgetDays = d.settings.forgetDays;
  }
  const service = createDiscoveryService({
    store: opts.store,
    clock: opts.clock,
    instances,
    subnets,
    ...(forgetDays !== undefined ? { forgetDays } : {}),
    ...(sot ? { sourceOfTruth: sot } : {}),
    knownSources: knownSourcesOf(opts),
    catalog: opts.catalog,
  });
  return { service, demo };
};

/**
 * Starts the control port named by IP_DISCOVERY_CONTROL_PORT, if any. It exists only with the demo's
 * fake discovery (IP_DISCOVERY=fake); with a real one the variable is refused.
 */
export const startConfiguredDiscoveryControl = async (
  demo: DemoDiscovery | null | undefined,
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<DiscoveryControl | null> => {
  const value = env.IP_DISCOVERY_CONTROL_PORT;
  if (!value) return null;
  if (!demo) throw new Error("IP_DISCOVERY_CONTROL_PORT is only allowed with IP_DISCOVERY=fake");
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("IP_DISCOVERY_CONTROL_PORT must be a port number");
  }
  const control = await startDiscoveryControl(demo, port);
  console.log(`fake discovery control listening on :${control.port}`);
  return control;
};
