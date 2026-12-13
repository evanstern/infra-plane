// Network wiring (spec 074): builds the proxy and DNS instances named by the configuration, the
// network service over them and the options of the gate's `network` family. The core sees only
// ProxyRoutesPort and DnsRecordsPort. Unset configuration builds nothing and the feature is absent
// everywhere (the routes answer empty, list_routes and list_dns_records are left out of every tool
// set, route.sync and dns.sync are refused as unsupported). Nothing secret is read here: a Pi-hole
// app password is named by an environment variable or a file the adapter reads itself, and an ssh
// transport takes the key of a host-access entry (the hygiene hosts file) by key, never a copy.
import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { request as httpsRequest } from "node:https";
import { dirname, join, resolve } from "node:path";
import {
  type CatalogService,
  createNetworkReadJob,
  createNetworkService,
  type DeclarationsText,
  type HostAccessService,
  isHostKeyNotAvailable,
  type JobKind,
  type ManagedDirTransport,
  type NetworkDnsInstance,
  NetworkError,
  type NetworkGateOptions,
  type NetworkProxyInstance,
  type NetworkService,
  type RecordStorePort,
  type TargetResolver,
} from "@infra-plane/core";
import { createDemoDns, DEMO_RECORDS } from "@infra-plane/dns-fake";
import { createPiholeDns } from "@infra-plane/dns-pihole";
import {
  createSshManagedDir,
  resolveIdentity,
  type SshFileTargetConfig,
} from "@infra-plane/host-ssh";
import { createDemoProxy, DEMO_ROUTES } from "@infra-plane/proxy-fake";
import { createLocalTransport, createTraefikFileProxy } from "@infra-plane/proxy-traefik-file";
import type {
  Config,
  Env,
  HygieneTargetEntry,
  NetworkDnsEntry,
  NetworkProxyEntry,
} from "./config.js";
import { knownOf } from "./host-wiring.js";

export interface NetworkWiringOptions {
  readonly store: RecordStorePort;
  readonly clock: () => Date;
  /** The catalog, as a function because it is built after the gate. */
  readonly catalog: () => CatalogService | undefined;
  /** Where the password and key variables are read from. Default: process.env. */
  readonly env?: Env;
  /** Test seam: how a file is read. Default: node:fs. */
  readonly readFile?: (path: string) => string;
  /** The host access service (spec 105): an ssh transport resolves its host through it per call. */
  readonly hostAccess?: HostAccessService;
}

export interface NetworkWiring {
  readonly service: NetworkService;
  /** The options of the gate's `network` family. */
  readonly gate: NetworkGateOptions;
  /** The `network.read` job kind the scheduler offers. */
  readonly job: JobKind;
}

/** The ids and catalog services of the demo instances (quickstart): the proxy and the DNS service. */
export const DEMO_NETWORK = {
  proxy: { id: "edge", service: "proxy" },
  dns: { id: "lan", service: "dns" },
} as const;

/** The demo declarations: the demo routes and records, as the JSON the declarations reader takes. */
export const demoDeclarationsText = (): string =>
  JSON.stringify({
    routes: DEMO_ROUTES.map((r) => ({
      name: r.name,
      proxy: DEMO_NETWORK.proxy.id,
      hosts: r.hosts,
      path: r.path,
      target: r.target,
      entryPoints: r.entryPoints,
      middlewares: r.middlewares,
      tls: r.tls,
    })),
    records: DEMO_RECORDS.map((r) => ({
      name: r.name,
      dns: DEMO_NETWORK.dns.id,
      type: r.type,
      value: r.value,
    })),
  });

/** The commit `.git/HEAD` names for the checkout holding `path`, read from files; null if none. */
const gitHead = (path: string, read: (p: string) => string): string | null => {
  let dir = dirname(resolve(path));
  for (let i = 0; i < 32; i++) {
    const git = join(dir, ".git");
    try {
      if (statSync(git).isDirectory()) {
        const head = read(join(git, "HEAD")).trim();
        if (/^[0-9a-f]{40,64}$/.test(head)) return head;
        const m = /^ref:\s*(\S+)$/.exec(head);
        if (!m?.[1]) return null;
        try {
          const v = read(join(git, m[1])).trim();
          if (/^[0-9a-f]{40,64}$/.test(v)) return v;
        } catch {
          // a packed ref
        }
        for (const line of read(join(git, "packed-refs")).split("\n")) {
          const [sha, name] = line.trim().split(" ");
          if (name === m[1] && sha && /^[0-9a-f]{40,64}$/.test(sha)) return sha;
        }
        return null;
      }
    } catch {
      // not a checkout root here; look in the parent
    }
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
  return null;
};

/**
 * The declarations file of the configuration: read from the checkout the deployment keeps fresh.
 * The revision is the checkout's commit when the file lives in a git working tree, else a hash of
 * the text.
 */
export const fileDeclarations =
  (path: string, read: (p: string) => string = (p) => readFileSync(p, "utf8")) =>
  async (): Promise<DeclarationsText> => {
    let text: string;
    try {
      text = read(path);
    } catch {
      throw new Error(`the declarations file ${path} cannot be read`);
    }
    const revision =
      gitHead(path, read) ??
      `sha256:${createHash("sha256").update(text).digest("hex").slice(0, 16)}`;
    return { text, file: path, revision };
  };

/**
 * A `fetch` that trusts one CA file (PEM text) for https. Only what the Pi-hole adapter uses:
 * method, headers, a string body, an abort signal; the answer is a Response.
 */
export const caFetch =
  (ca: string | undefined, insecure = false): typeof fetch =>
  (input, init) =>
    new Promise((resolveFetch, reject) => {
      const url = new URL(
        typeof input === "string" ? input : input instanceof URL ? input.href : input.url,
      );
      const headers: Record<string, string> = {};
      new Headers(init?.headers).forEach((v, k) => {
        headers[k] = v;
      });
      const body = typeof init?.body === "string" ? init.body : undefined;
      if (body !== undefined) headers["content-length"] = String(Buffer.byteLength(body));
      const req = httpsRequest(
        {
          method: init?.method ?? "GET",
          hostname: url.hostname,
          port: url.port === "" ? 443 : Number(url.port),
          path: `${url.pathname}${url.search}`,
          headers,
          ...(ca !== undefined ? { ca } : {}),
          ...(insecure ? { rejectUnauthorized: false } : {}),
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on("data", (c: Buffer) => chunks.push(c));
          res.on("end", () =>
            resolveFetch(
              new Response(Buffer.concat(chunks), {
                status: res.statusCode ?? 0,
              }),
            ),
          );
          res.on("error", reject);
        },
      );
      req.on("error", reject);
      const signal = init?.signal;
      if (signal) {
        const abort = () =>
          req.destroy(Object.assign(new Error("aborted"), { name: "AbortError" }));
        if (signal.aborted) abort();
        else signal.addEventListener("abort", abort, { once: true });
      }
      req.end(body);
    });

/** The runtime host a catalog service is placed on, and the address a host answers on (R6). */
export const buildTargetResolver = (
  catalog: () => CatalogService | undefined,
  hosts: readonly Pick<HygieneTargetEntry, "entity" | "address">[],
): TargetResolver => ({
  async placementHost(service) {
    const c = catalog();
    if (!c) return null;
    let entry: Awaited<ReturnType<CatalogService["get"]>>;
    try {
      entry = await c.get(service);
    } catch {
      return null;
    }
    const placement = entry?.placement;
    if (!placement) return null;
    if ("stack" in placement) return placement.stack.split("/")[0] ?? null;
    if ("host" in placement) return placement.host;
    return null;
  },
  addressOf(host) {
    const known = hosts.find((h) => h.entity === host);
    return known ? known.address : host === "" ? null : host;
  },
});

const sshTransport = (
  entry: NetworkProxyEntry,
  options: NetworkWiringOptions,
): ManagedDirTransport => {
  const hostAccess = options.hostAccess;
  if (!hostAccess) {
    throw new Error(
      `proxy ${entry.id}: transport ssh needs host access (IP_HYGIENE=ssh); see docs/proxy-routes.md`,
    );
  }
  const host = entry.host ?? "";
  // Resolved on every session: a changed address, account or key applies to the next call, and a
  // host or key that is missing fails this proxy's call only. Messages carry names, never keys.
  const target = async (): Promise<SshFileTargetConfig> => {
    const t = (await hostAccess.targets()).find((x) => x.entity === host);
    if (!t) {
      throw new NetworkError(
        "refused",
        `proxy ${entry.id}: host ${host} is not a host-access entity (see docs/proxy-routes.md)`,
      );
    }
    return {
      address: t.address,
      port: t.port,
      user: t.hygiene.user,
      privateKey: () => {
        try {
          return resolveIdentity(hostAccess.readKey(t.hygiene.keyRef));
        } catch (e) {
          if (isHostKeyNotAvailable(e)) {
            throw new NetworkError(
              "refused",
              `proxy ${entry.id}: the key of host ${host} is not available (variable ${e.keyName})`,
            );
          }
          throw new NetworkError(
            "refused",
            `proxy ${entry.id}: the key of host ${host} is unusable`,
          );
        }
      },
      ...knownOf(t),
    };
  };
  return createSshManagedDir({
    target,
    dir: entry.dir ?? "",
    prefix: entry.prefix,
    ...(options.readFile ? { readFile: options.readFile } : {}),
    clock: options.clock,
  });
};

const proxyOf = (entry: NetworkProxyEntry, options: NetworkWiringOptions): NetworkProxyInstance => {
  if (entry.adapter === "fake") {
    return { port: createDemoProxy(entry.id), service: entry.service ?? null };
  }
  const transport =
    entry.transport === "ssh"
      ? sshTransport(entry, options)
      : createLocalTransport({ dir: entry.dir ?? "", prefix: entry.prefix });
  return {
    port: createTraefikFileProxy({ id: entry.id, transport, prefix: entry.prefix }),
    service: entry.service ?? null,
  };
};

/** The network wiring for the configuration, or null when no proxy or DNS instance is configured. */
export const buildNetworkWiring = (
  config: Config,
  options: NetworkWiringOptions,
): NetworkWiring | null => {
  const nc = config.network;
  if (nc === null) return null;
  // The DNS instances need the managed set of the service that is built over them.
  const managedRef: { service: NetworkService | undefined } = { service: undefined };
  const managedOf = (id: string) => () => managedRef.service?.managedKeys(id) ?? [];
  const readFile = options.readFile ?? ((p: string) => readFileSync(p, "utf8"));
  const env = options.env ?? process.env;

  let proxies: NetworkProxyInstance[];
  let dns: NetworkDnsInstance[];
  let declarations: () => Promise<DeclarationsText>;
  if (nc.source === "fake") {
    proxies = [
      { port: createDemoProxy(DEMO_NETWORK.proxy.id), service: DEMO_NETWORK.proxy.service },
    ];
    dns = [{ port: createDemoDnsManaged(managedOf), service: DEMO_NETWORK.dns.service }];
    declarations = async () => ({
      text: demoDeclarationsText(),
      file: "demo declarations",
      revision: "demo",
    });
  } else {
    if (
      nc.proxies.some((e) => e.transport === "ssh") &&
      (!options.hostAccess || config.hygiene?.source === "fake")
    ) {
      throw new Error(
        "a proxy with transport ssh needs host access (IP_HYGIENE=ssh); see docs/proxy-routes.md",
      );
    }
    proxies = nc.proxies.map((e) => proxyOf(e, options));
    dns = nc.dns.map((e) => dnsOf(e, managedOf(e.id), env, readFile));
    declarations = fileDeclarations(nc.declarations, readFile);
  }
  const hosts = config.hygiene?.source === "file" ? config.hygiene.targets : [];
  const service = createNetworkService({
    store: options.store,
    clock: options.clock,
    proxies,
    dns,
    declarations,
    resolver: buildTargetResolver(options.catalog, hosts),
  });
  managedRef.service = service;
  return { service, gate: { network: service }, job: createNetworkReadJob(service) };
};

const dnsOf = (
  e: NetworkDnsEntry,
  managed: () => readonly string[],
  env: Env,
  readFile: (path: string) => string,
): NetworkDnsInstance => {
  if (e.adapter === "fake") return { port: createDemoDns(e.id), service: e.service ?? null };
  let fetchImpl: typeof fetch | undefined;
  if (e.caFile !== null) {
    let pem: string;
    try {
      pem = readFile(e.caFile);
    } catch {
      throw new Error(`dns ${e.id}: the CA file ${e.caFile} cannot be read`);
    }
    fetchImpl = caFetch(pem);
  }
  return {
    port: createPiholeDns({
      id: e.id,
      url: e.url ?? "",
      managed,
      env,
      ...(e.passwordEnv !== undefined ? { passwordEnv: e.passwordEnv } : {}),
      ...(e.passwordFile !== undefined ? { passwordFile: e.passwordFile } : {}),
      ...(fetchImpl ? { fetch: fetchImpl } : {}),
    }),
    service: e.service ?? null,
  };
};

const createDemoDnsManaged = (managedOf: (id: string) => () => readonly string[]) =>
  createDemoDns(DEMO_NETWORK.dns.id, managedOf(DEMO_NETWORK.dns.id));
