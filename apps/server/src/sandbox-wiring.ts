// Sandbox wiring (spec 181, ADR-0136): builds the SandboxPort the configuration names (the fake for
// the demo, or the Proxmox LXC adapter over the hypervisor connection and a host runner), the
// sandbox service over it, the reaper and the check runner. Unset configuration builds nothing:
// the feature is absent (no service, no reaper tick, no preview on any plan, the API answers
// `configured: false`).
import { readFileSync } from "node:fs";
import {
  type AuditService,
  type AuthorizationService,
  createSandboxChecks,
  createSandboxReaper,
  createSandboxService,
  type GuardPort,
  type HostAccessService,
  PortError,
  type RecordStorePort,
  type SandboxChecks,
  type SandboxPort,
  type SandboxReaper,
  type SandboxService,
} from "@infra-plane/core";
import { createPveClient } from "@infra-plane/hypervisor-proxmox";
import { createContainerSandbox } from "@infra-plane/sandbox-container";
import { createFakeSandbox } from "@infra-plane/sandbox-fake";
import { createFirecrackerSandbox } from "@infra-plane/sandbox-firecracker";
import { createProxmoxLxcSandbox } from "@infra-plane/sandbox-proxmox-lxc";
import type { Config } from "./config.js";
import { createSandboxHostRunner } from "./sandbox-host-runner.js";
import { createLocalSandboxRunner } from "./sandbox-local-runner.js";

export interface BuiltSandbox {
  readonly port: SandboxPort;
  readonly service: SandboxService;
  readonly reaper: SandboxReaper;
  /** What the write gate's stack, IaC and proxy families run before a plan is offered. */
  readonly checks: SandboxChecks;
}

export interface SandboxWiringOptions {
  readonly store: RecordStorePort;
  readonly audit: AuditService;
  readonly clock: () => Date;
  readonly guard: GuardPort;
  readonly authz?: AuthorizationService;
  readonly hostAccess?: HostAccessService;
  /** A port to use in place of the configured one (tests). */
  readonly port?: SandboxPort;
}

export const buildSandbox = (config: Config, o: SandboxWiringOptions): BuiltSandbox | null => {
  const sc = config.sandbox;
  if (sc === null && !o.port) return null;
  let port: SandboxPort;
  if (o.port) {
    port = o.port;
  } else if (sc?.adapter === "fake") {
    port = createFakeSandbox();
  } else if (sc?.adapter === "proxmox-lxc" && sc.proxmox) {
    const pve = config.hypervisor;
    if (pve.kind !== "proxmox") {
      throw new Error(
        "IP_SANDBOX=proxmox-lxc needs IP_HYPERVISOR=proxmox; see docs/sandbox/proxmox-lxc.md",
      );
    }
    if (!o.hostAccess) {
      throw new Error(
        "IP_SANDBOX=proxmox-lxc needs host access (IP_HYGIENE) with a drill account on the node's host; see docs/sandbox/proxmox-lxc.md",
      );
    }
    const px = sc.proxmox;
    port = createProxmoxLxcSandbox({
      client: createPveClient({
        baseUrl: pve.url,
        tokenId: pve.tokenId,
        tokenSecret: pve.tokenSecret,
        insecureTls: pve.insecureTls,
        ...(pve.caFile !== undefined ? { ca: readFileSync(pve.caFile, "utf8") } : {}),
      }),
      node: px.node,
      template: px.template,
      range: px.vmidRange,
      ...(px.bridge !== null ? { bridge: px.bridge } : {}),
      ...(px.storage !== null ? { storage: px.storage } : {}),
      host: createSandboxHostRunner({ host: px.host, hostAccess: o.hostAccess, clock: o.clock }),
      clock: o.clock,
    });
  } else if (sc?.adapter === "container" && sc.container) {
    const cc = sc.container;
    if (cc.host !== null && !o.hostAccess) {
      throw new Error(
        "IP_SANDBOX_CONTAINER_HOST needs host access (IP_HYGIENE) with a drill account on that host; see docs/sandbox/container.md",
      );
    }
    port = createContainerSandbox({
      cli: cc.cli,
      runtime: cc.runtime,
      allowUnsandboxed: cc.allowUnsandboxed,
      images: cc.images,
      pull: cc.pull,
      keepalive: cc.keepalive,
      verify: cc.verify,
      host:
        cc.host !== null && o.hostAccess
          ? createSandboxHostRunner({
              host: cc.host,
              hostAccess: o.hostAccess,
              clock: o.clock,
              doc: "docs/sandbox/container.md",
            })
          : createLocalSandboxRunner(),
      clock: o.clock,
    });
  } else if (sc?.adapter === "firecracker" && sc.firecracker) {
    const fc = sc.firecracker;
    if (fc.host !== null && !o.hostAccess) {
      throw new Error(
        "IP_SANDBOX_FC_HOST needs host access (IP_HYGIENE) with a drill account on that host; see docs/sandbox/firecracker.md",
      );
    }
    port = createFirecrackerSandbox({
      bin: fc.bin,
      jailerBin: fc.jailerBin,
      useJailer: fc.useJailer,
      ...(fc.uid !== null ? { uid: fc.uid } : {}),
      ...(fc.gid !== null ? { gid: fc.gid } : {}),
      kernel: fc.kernel,
      rootfs: fc.rootfs,
      workdir: fc.workdir,
      imageName: fc.imageName,
      host:
        fc.host !== null && o.hostAccess
          ? createSandboxHostRunner({
              host: fc.host,
              hostAccess: o.hostAccess,
              clock: o.clock,
              doc: "docs/sandbox/firecracker.md",
            })
          : createLocalSandboxRunner(),
      clock: o.clock,
    });
  } else {
    throw new PortError("Invalid", "the sandbox adapter is not configured");
  }
  const defaults = sc?.defaults ?? { cpu: 1, memoryMb: 512, diskMb: 2048, idleSec: 600 };
  const service = createSandboxService({
    port,
    store: o.store,
    audit: o.audit,
    guard: o.guard,
    ...(o.authz ? { authz: o.authz } : {}),
    maxOpen: sc?.maxOpen ?? 2,
    defaults,
    execTimeoutSec: sc?.execTimeoutSec ?? 60,
    recipes: sc?.recipes.length ?? 0,
    clock: o.clock,
  });
  return {
    port,
    service,
    reaper: createSandboxReaper({ service, clock: o.clock }),
    checks: createSandboxChecks({
      service,
      recipes: sc?.recipes ?? [],
      execTimeoutSec: sc?.execTimeoutSec ?? 60,
      clock: o.clock,
    }),
  };
};

/**
 * Start-up check (spec 181 D3): with the Proxmox LXC adapter the node's host must have a drill
 * account in host access. Refuses to start otherwise, naming the host and the doc page.
 */
export const assertSandboxHost = async (
  config: Config,
  hostAccess: HostAccessService | null,
): Promise<void> => {
  const sc = config.sandbox;
  const named =
    sc?.proxmox != null
      ? {
          key: "IP_SANDBOX_PROXMOX_HOST",
          host: sc.proxmox.host,
          doc: "docs/sandbox/proxmox-lxc.md",
        }
      : sc?.container?.host != null
        ? {
            key: "IP_SANDBOX_CONTAINER_HOST",
            host: sc.container.host,
            doc: "docs/sandbox/container.md",
          }
        : sc?.firecracker?.host != null
          ? {
              key: "IP_SANDBOX_FC_HOST",
              host: sc.firecracker.host,
              doc: "docs/sandbox/firecracker.md",
            }
          : null;
  if (!named) return;
  const docs = `see ${named.doc}`;
  if (!hostAccess) {
    throw new Error(`${named.key}: host access is not configured (IP_HYGIENE); ${docs}`);
  }
  const t = (await hostAccess.targets()).find((x) => x.entity === named.host);
  if (!t?.drill) {
    throw new Error(
      `${named.key}: host ${named.host} is not set up with a drill account in host access; ${docs}`,
    );
  }
};
