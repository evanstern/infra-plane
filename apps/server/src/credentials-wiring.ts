// Credential broker wiring (spec 115, ADR-0101): builds the broker adapter the configuration names
// for each target kind, the root-secret source each reads from, the credential service over them
// and the `credentials.revoke-retry` job kind. Static is the default for both kinds and keeps
// today's behaviour: the gate asks it for nothing and the adapters keep their configured tokens.
// Root values are read through closures at issue time and never held here, logged or put in an
// error. The demo (`fake`) mints opaque values from an in-memory broker.
import { readFileSync } from "node:fs";
import { createGithubAppBroker } from "@infra-plane/broker-github-app";
import { createProxmoxBroker } from "@infra-plane/broker-proxmox";
import {
  type AuditService,
  type BrokerEntry,
  type CredentialBrokerPort,
  type CredentialService,
  createCredentialService,
  createCredentialsRevokeRetryJob,
  createEnvRootSecret,
  createFakeBroker,
  createStaticBroker,
  type FakeBroker,
  type JobKind,
  type RecordStorePort,
  type RootSecretPort,
} from "@infra-plane/core";
import { createVaultwardenRootSecret } from "@infra-plane/secrets-vaultwarden";
import type { BrokerRootConfig, Config } from "./config.js";

export interface BuiltCredentials {
  readonly service: CredentialService;
  /**
   * The `credentials.revoke-retry` job kind for the scheduler's registry; null while no broker
   * mints (the default), so a deployment on static credentials gains no job and no schedule.
   */
  readonly job: JobKind | null;
  /** The demo's fake brokers, for tests. */
  readonly fakes: { readonly proxmox?: FakeBroker; readonly github?: FakeBroker };
}

export interface CredentialsWiringOptions {
  readonly store: RecordStorePort;
  readonly audit: AuditService;
  readonly clock: () => Date;
}

/** The root source of one kind: the vault item the configuration names, else the deployment's own. */
const rootFor = (
  config: Config,
  root: BrokerRootConfig,
  env: { readonly name: string; readonly read: () => string },
): { port: RootSecretPort; ref: string; row: { source: string; name: string } } => {
  if (root.source === "vaultwarden" && config.broker.vaultwardenServeUrl !== null) {
    return {
      port: createVaultwardenRootSecret({ url: config.broker.vaultwardenServeUrl }),
      ref: root.item,
      row: { source: "vaultwarden", name: root.item },
    };
  }
  return {
    port: createEnvRootSecret({ sources: { [env.name]: env.read } }),
    ref: env.name,
    row: { source: "env", name: env.name },
  };
};

const proxmoxEntry = (config: Config, clock: () => Date): BrokerEntry & { fake?: FakeBroker } => {
  const b = config.broker.proxmox;
  const pve = config.hypervisor.kind === "proxmox" ? config.hypervisor : null;
  if (b.mode === "fake") {
    const fake = createFakeBroker({ kind: "proxmox", clock });
    return { broker: fake, root: null, fake };
  }
  if (b.mode === "mint" && pve !== null && b.role !== undefined) {
    const root = rootFor(config, b.root, {
      name: "IP_PVE_TOKEN_SECRET",
      read: () => `${pve.tokenId}=${pve.tokenSecret}`,
    });
    const broker: CredentialBrokerPort = createProxmoxBroker({
      baseUrl: pve.url,
      role: b.role,
      insecureTls: pve.insecureTls,
      ...(pve.caFile !== undefined ? { ca: readFileSync(pve.caFile, "utf8") } : {}),
      root: root.port,
      rootRef: { kind: "proxmox", name: root.ref },
      clock,
    });
    return { broker, root: root.row };
  }
  return {
    broker: createStaticBroker({
      kind: "proxmox",
      clock,
      read: () => {
        if (pve === null) throw new Error("no Proxmox token is configured");
        return `${pve.tokenId}=${pve.tokenSecret}`;
      },
    }),
    root: null,
  };
};

const githubEntry = (config: Config, clock: () => Date): BrokerEntry & { fake?: FakeBroker } => {
  const b = config.broker.github;
  const forge = config.change ?? config.agentPr;
  if (b.mode === "fake") {
    const fake = createFakeBroker({ kind: "github", clock });
    return { broker: fake, root: null, fake };
  }
  if (b.mode === "app" && b.appId !== undefined && forge !== null) {
    const keyFile = b.keyFile;
    const root = rootFor(config, b.root, {
      name: "IP_BROKER_GITHUB_APP_KEY_FILE",
      read: () => {
        if (keyFile === undefined) throw new Error("no App key file is configured");
        return readFileSync(keyFile, "utf8");
      },
    });
    return {
      broker: createGithubAppBroker({
        apiUrl: forge.apiUrl,
        appId: b.appId,
        ...(b.installationId !== undefined ? { installationId: b.installationId } : {}),
        root: root.port,
        rootRef: { kind: "github", name: root.ref },
        clock,
      }),
      root: root.row,
    };
  }
  return {
    broker: createStaticBroker({
      kind: "github",
      clock,
      read: () => {
        const token = forge?.token;
        if (token === undefined) throw new Error("no GitHub token is configured");
        return token;
      },
    }),
    root: null,
  };
};

export const buildCredentials = (
  config: Config,
  options: CredentialsWiringOptions,
): BuiltCredentials => {
  const pve = proxmoxEntry(config, options.clock);
  const gh = githubEntry(config, options.clock);
  const service = createCredentialService({
    store: options.store,
    audit: options.audit,
    clock: options.clock,
    brokers: [pve, gh],
  });
  return {
    service,
    job:
      service.mints("proxmox") || service.mints("github")
        ? createCredentialsRevokeRetryJob(service)
        : null,
    fakes: {
      ...(pve.fake ? { proxmox: pve.fake } : {}),
      ...(gh.fake ? { github: gh.fake } : {}),
    },
  };
};
