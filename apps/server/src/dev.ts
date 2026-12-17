// Dev server (T039, research R7): the production Hono app with Vite in middleware mode, so the
// UI hot-reloads and loaders still get the real per-request load context.
//
// Routing, on one node:http server:
//   /api /auth /mcp /healthz /readyz → Hono
//   anything else            → Vite middlewares (modules, HMR assets), then Hono's web handler,
//                              which loads `server.ts` through Vite's SSR loader on each request.
// HMR runs its own WebSocket on port 24678. Vite is imported dynamically and only here, so no
// production path loads it. Server code is not hot-reloaded: restart `pnpm dev` after editing it.
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { getRequestListener } from "@hono/node-server";
import { createConsoleUpgrade } from "@infra-plane/api";
import {
  type CatalogService,
  checkRecordOwnership,
  createAgentKeyService,
  createAuditService,
  createConsoleSessions,
  type RecordRouting,
  type RecordStorePort,
  type WebLoadContext,
  type WebRequestHandler,
} from "@infra-plane/core";
import { createFakeHypervisor } from "@infra-plane/hypervisor-fake";
import { createOidcIdentity } from "@infra-plane/identity-oidc";
import { createMemoryStore } from "@infra-plane/store-memory";
import { createPostgresStore, migrate } from "@infra-plane/store-postgres";
import {
  buildAgentServices,
  buildRunFollower,
  ensureConfiguredAgentRuntime,
  startPaperclipFixture,
} from "./agent-runtime-wiring.js";
import { buildDomainServices, createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { seedDemoDeploys } from "./deploy-wiring.js";
import { startConfiguredDiscoveryControl } from "./discovery-wiring.js";
import type { GatewayHolder } from "./env.js";
import { startConfiguredProvisioningControl } from "./provisioning-control.js";
import { RECORD_TYPES } from "./record-types.js";
import { buildRuntime } from "./runtime-wiring.js";
import { seedDemoCapacityHistory } from "./storage-wiring.js";

const HMR_PORT = 24678;
const DEV_RESERVED = ["/api", "/auth", "/mcp", "/healthz", "/readyz"] as const;
const isDevReserved = (path: string): boolean =>
  DEV_RESERVED.some((p) => path === p || path.startsWith(`${p}/`));

// The slice of Vite's API this file uses; the real types stay out of the server package.
interface ViteDevServer {
  middlewares: (req: unknown, res: unknown, next: (err?: unknown) => void) => void;
  ssrLoadModule(url: string): Promise<Record<string, unknown>>;
  ssrFixStacktrace(err: Error): void;
  close(): Promise<void>;
}
interface ViteModule {
  createServer(config: Record<string, unknown>): Promise<ViteDevServer>;
}

const webRoot = join(dirname(fileURLToPath(import.meta.url)), "../../web");

const loadVite = async (): Promise<ViteModule> => {
  // Vite is a dependency of apps/web, so resolve it from there.
  const entry = createRequire(join(webRoot, "package.json")).resolve("vite");
  return (await import(pathToFileURL(entry).href)) as ViteModule;
};

const main = async (): Promise<void> => {
  const config = loadConfig();
  if (config.role === "gateway") {
    throw new Error(
      "IP_ROLE=gateway is not served by the dev server: run the built server (see docs/deploy.md#roles)",
    );
  }
  const clock = () => new Date();
  if (config.hypervisor.kind !== "fake") {
    throw new Error("dev server: only IP_HYPERVISOR=fake is supported");
  }
  const hypervisor = createFakeHypervisor();

  let store: RecordStorePort;
  if (process.env.IP_DEV_STORE === "memory") {
    store = createMemoryStore();
  } else {
    await migrate(config.databaseUrl);
    store = createPostgresStore({ connectionString: config.databaseUrl });
  }
  const routing = Object.fromEntries(
    RECORD_TYPES.map((t) => [t, { ownerId: "builtin-postgres", store }]),
  ) as RecordRouting;
  checkRecordOwnership(routing);

  const identity = await createOidcIdentity({
    issuerUrl: config.oidc.issuer,
    clientId: config.oidc.clientId,
    clientSecret: config.oidc.clientSecret,
    redirectUri: `${config.publicUrl}/auth/callback`,
    groupsClaim: config.oidc.groupsClaim,
    operatorSubjects: config.oidc.operatorSubjects,
    allowInsecureHttp: config.oidc.allowInsecureHttp,
    keepRefreshToken: config.oidc.keepRefreshToken,
    ...(config.oidc.operatorGroup !== undefined
      ? { operatorGroup: config.oidc.operatorGroup }
      : {}),
  });
  const audit = createAuditService(store, clock, {
    readWindowSec: config.auditReadWindowSec,
  });

  const vite = await (await loadVite()).createServer({
    root: webRoot,
    appType: "custom",
    server: { middlewareMode: true, hmr: { port: HMR_PORT } },
  });

  // Re-imported on every request so edits show up without a restart.
  const web: WebRequestHandler = async (request: Request, context: WebLoadContext) => {
    const mod = await vite.ssrLoadModule("/server.ts");
    const handler = (mod.createWebHandler as () => WebRequestHandler)();
    return handler(request, context);
  };

  // Workload-runtime hosts (spec 044): IP_RUNTIME=fake gives the demo's fake hosts.
  const runtime = buildRuntime(config, { clock })?.inventory;
  // The catalog is built inside createApp; the network service resolves targets through this.
  const catalogHolder: { current: CatalogService | undefined } = { current: undefined };
  const gatewayHolder: GatewayHolder = { current: undefined };
  const {
    inventory,
    gate,
    backups,
    dependencyWiring,
    drills,
    drillJob,
    deploys,
    network: networkWiring,
    provisioning: provisioningWiring,
    deployRunners,
    monitoring,
    storage,
    housekeeping,
    builtStorage,
    expiry,
    discovery: discoveryWiring,
  } = buildDomainServices({
    catalogHolder,
    gatewayHolder,
    config,
    store,
    hypervisor,
    audit,
    clock,
    ...(runtime ? { runtime } : {}),
  });
  await gate.recover();
  // The demo's earlier deploys, so a first deploy has a revision pair (IP_DEPLOY=fake only).
  if (deploys) await seedDemoDeploys(config, deploys, clock);
  const agent = buildAgentServices({
    config,
    store,
    clock,
    gate,
    agentKeys: createAgentKeyService(store, clock),
  });
  await startPaperclipFixture(config);
  await ensureConfiguredAgentRuntime(config, agent);
  const follower = buildRunFollower(config, agent);
  // Health (spec 045) is built with the domain services (with the storage check source and the
  // detectors): IP_HEALTH=fake gives the demo's fake sources, IP_STORAGE=fake (spec 060) the demo's
  // fake instances and mounts, whose capacity history is seeded here.
  if (builtStorage && config.storage?.source === "fake") {
    await seedDemoCapacityHistory(store, clock());
  }
  const health = monitoring?.health?.service;
  const alerts = monitoring?.alerts ?? undefined;
  const detectors = monitoring?.detectors ?? undefined;
  const consoleSessions = createConsoleSessions({ hypervisor, audit, clock });
  const app = createApp({
    config,
    consoleSessions,
    store,
    identity,
    hypervisor,
    audit,
    clock,
    inventory,
    gate,
    backups,
    dependencyWiring,
    ...agent,
    ...(runtime ? { runtime } : {}),
    ...(health ? { health } : {}),
    ...(storage ? { storage } : {}),
    ...(housekeeping ? { housekeeping } : {}),
    ...(expiry ? { expiry } : {}),
    ...(alerts ? { alerts } : {}),
    ...(detectors ? { detectors } : {}),
    ...(drills ? { drills: drills.service } : {}),
    ...(drillJob ? { drillJob } : {}),
    ...(deploys ? { deploys } : {}),
    ...(networkWiring ? { network: networkWiring.service, networkJob: networkWiring.job } : {}),
    ...(provisioningWiring
      ? {
          provisioning: provisioningWiring.service,
          provisioningJob: provisioningWiring.job,
          iacRunners: provisioningWiring.runners,
        }
      : {}),
    catalogHolder,
    gatewayHolder,
    ...(deployRunners ? { deployRunners } : {}),
    ...(discoveryWiring ? { discoveryWiring } : {}),
    web: { loadHandler: async () => web },
  });
  // Demo only: a port that merges a fake pull request (IP_IAC=fake; spec 076 quickstart step 3).
  const provisioningControl = await startConfiguredProvisioningControl(provisioningWiring?.demo);
  const discoveryControl = await startConfiguredDiscoveryControl(discoveryWiring?.demo);
  backups.start();
  runtime?.start();
  follower.start();
  health?.start();
  storage?.start();
  housekeeping?.start();
  alerts?.start();
  discoveryWiring?.service.start();
  const hono = getRequestListener(app.fetch);

  const server = createServer((req, res) => {
    const path = (req.url ?? "/").split("?")[0] ?? "/";
    if (isDevReserved(path)) {
      void hono(req, res);
      return;
    }
    vite.middlewares(req, res, (err?: unknown) => {
      if (err) {
        if (err instanceof Error) vite.ssrFixStacktrace(err);
        res.statusCode = 500;
        res.end(err instanceof Error ? err.message : "dev server error");
        return;
      }
      void hono(req, res);
    });
  });
  // The console websocket upgrade (spec 062); Vite's HMR socket has its own port.
  const upgradeConsole = createConsoleUpgrade({ config, store, clock, audit, consoleSessions });
  server.on("upgrade", (req, socket, head) => {
    void upgradeConsole(req, socket, head)
      .then((handled) => {
        if (!handled) socket.destroy();
      })
      .catch(() => socket.destroy());
  });
  server.listen(config.port, () => {
    console.log(`infra-plane dev server listening on :${config.port} (HMR on :${HMR_PORT})`);
  });

  const shutdown = () => {
    void provisioningControl?.close();
    backups.stop();
    runtime?.stop();
    follower.stop();
    health?.stop();
    storage?.stop();
    housekeeping?.stop();
    alerts?.stop();
    discoveryWiring?.service.stop();
    void discoveryControl?.close();
    server.close(() => {
      void Promise.allSettled([vite.close(), store.close()]).finally(() => process.exit(0));
    });
    server.closeAllConnections();
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
};

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
