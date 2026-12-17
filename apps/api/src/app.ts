// The HTTP API and the auth routes as request handlers (Hono apps). The composition root builds
// the services and mounts these at /api and /auth.
//
// Credentials are tied to their surface (ADR-0013):
//   /api   operator session cookie only; any Authorization header → 401, audited.
import { Hono } from "hono";
import { agentKeyRoutes } from "./api/agent-keys.js";
import { agentRoutes } from "./api/agents.js";
import { alertsMachineRoutes, alertsRoutes } from "./api/alerts.js";
import { assistRoutes } from "./api/assist.js";
import { auditRoutes } from "./api/audit.js";
import { auditExportRoutes } from "./api/audit-export.js";
import { authzRoutes } from "./api/authz.js";
import { backupSkipRoutes } from "./api/backup-skip.js";
import { backupRoutes } from "./api/backups.js";
import { catalogRoutes, coverageRoutes } from "./api/catalog.js";
import { credentialsRoutes } from "./api/credentials.js";
import { dependencyRoutes } from "./api/dependencies.js";
import { deployRoutes } from "./api/deploys.js";
import { discoveryRoutes } from "./api/discovery.js";
import { driftRoutes } from "./api/drift.js";
import { driftCheckRoutes, reconcileRoutes } from "./api/drift-checks.js";
import { drillRoutes } from "./api/drills.js";
import { enginesRoutes } from "./api/engines.js";
import { evalRoutes } from "./api/evals.js";
import { expiryRoutes } from "./api/expiry.js";
import { gatewayCallerRoutes } from "./api/gateway-callers.js";
import { guardRoutes } from "./api/guard.js";
import { healthRoutes } from "./api/health.js";
import { hostAccessRoutes } from "./api/host-access.js";
import { householdRoutes } from "./api/household.js";
import { housekeepingRoutes } from "./api/housekeeping.js";
import { hygieneRoutes } from "./api/hygiene.js";
import { imageUpdateCheckRoutes, imageUpdateRoutes } from "./api/image-updates.js";
import { inboxRoutes } from "./api/inbox.js";
import { incidentRoutes } from "./api/incidents.js";
import { inventoryRoutes } from "./api/inventory.js";
import { knowledgeGraphRoutes } from "./api/knowledge-graph.js";
import { logsRoutes } from "./api/logs.js";
import { mcpBundleRoutes } from "./api/mcp-bundles.js";
import { mcpUpstreamRoutes } from "./api/mcp-upstreams.js";
import { memoryRoutes } from "./api/memory.js";
import { modelRoutes } from "./api/models.js";
import { networkRoutes } from "./api/network.js";
import { nodeResourceRoutes } from "./api/node-resources.js";
import { planRoutes } from "./api/plans.js";
import { pluginRoutes } from "./api/plugins.js";
import { hypervisorRoutes, provisioningRoutes, vmProposalRoutes } from "./api/provisioning.js";
import { qaRoutes } from "./api/qa.js";
import { realmRoutes } from "./api/realm.js";
import { retrospectiveRoutes } from "./api/retrospective.js";
import { runbookRoutes } from "./api/runbooks.js";
import { runtimeRoutes } from "./api/runtime.js";
import { sandboxRoutes } from "./api/sandboxes.js";
import { scheduleRoutes } from "./api/schedules.js";
import { secretsRoutes } from "./api/secrets.js";
import { vmRoutes } from "./api/snapshots.js";
import { storageRoutes } from "./api/storage.js";
import { timelineRoutes } from "./api/timeline.js";
import { vmResourceRoutes } from "./api/vm-resources.js";
import { wikiRoutes } from "./api/wikis.js";
import { requireAuthorization } from "./auth/authorize.js";
import { authRoutes } from "./auth/routes.js";
import { requireCsrf, requireSession } from "./auth/session.js";
import type { ApiEnv, ApiServices } from "./env.js";
import { notFound, sendError } from "./errors.js";

/** The /api surface. Paths inside are relative to the mount point; mount it at "/api". */
export const createApiApp = (services: ApiServices): Hono<ApiEnv> => {
  const app = new Hono<ApiEnv>();

  app.use("*", async (c, next) => {
    c.set("services", services);
    await next();
  });

  // Machine endpoints carry the sender's own bearer token, so they sit before the session and
  // Authorization checks below (spec 059).
  app.route("/alerts", alertsMachineRoutes());

  app.use("*", async (c, next) => {
    if (c.req.header("authorization") !== undefined) {
      await services.audit.record({
        kind: "change",
        actor: { kind: "anonymous" },
        surface: "ui",
        tool: `${c.req.method} ${c.req.path}`,
        outcome: "refused",
        reason: "Authorization headers (agent keys) are not accepted on /api",
      });
      return sendError(
        c,
        "unauthenticated",
        "Agent keys are not accepted on /api; sign in as an operator.",
      );
    }
    await next();
  });
  app.use("*", requireSession, requireCsrf());
  app.use("*", requireAuthorization());

  app.route("/authz", authzRoutes());
  app.route("/agent-keys", agentKeyRoutes());
  app.route("/alerts", alertsRoutes());
  app.route("/agents", agentRoutes());
  app.route("/assist", assistRoutes());
  app.route("/backups", backupRoutes());
  app.route("/backup-skip", backupSkipRoutes());
  app.route("/coverage", coverageRoutes());
  app.route("/deploys", deployRoutes());
  app.route("/network", networkRoutes());
  app.route("/drift", driftRoutes());
  app.route("/drift-checks", driftCheckRoutes());
  app.route("/stacks", reconcileRoutes());
  app.route("/secrets", secretsRoutes());
  app.route("/credentials", credentialsRoutes());
  app.route("/", dependencyRoutes());
  app.route("/", knowledgeGraphRoutes());
  app.route("/drills", drillRoutes());
  app.route("/evals", evalRoutes());
  app.route("/retrospective", retrospectiveRoutes());
  app.route("/memory", memoryRoutes());
  app.route("/guard", guardRoutes());
  app.route("/health", healthRoutes());
  app.route("/household", householdRoutes());
  app.route("/hygiene", hygieneRoutes());
  app.route("/engines", enginesRoutes());
  app.route("/discovery", discoveryRoutes());
  app.route("/expiry", expiryRoutes());
  app.route("/host-access", hostAccessRoutes());
  app.route("/models", modelRoutes());
  app.route("/wikis", wikiRoutes());
  app.route("/audit-export", auditExportRoutes());
  app.route("/hypervisor", hypervisorRoutes());
  app.route("/provisioning", provisioningRoutes());
  app.route("/vm-proposals", vmProposalRoutes());
  app.route("/image-updates", imageUpdateRoutes());
  app.route("/image-update-checks", imageUpdateCheckRoutes());
  app.route("/inbox", inboxRoutes());
  app.route("/incidents", incidentRoutes());
  app.route("/inventory", inventoryRoutes());
  app.route("/logs", logsRoutes());
  app.route("/mcp-upstreams", mcpUpstreamRoutes());
  app.route("/gateway-callers", gatewayCallerRoutes());
  app.route("/mcp-bundles", mcpBundleRoutes());
  app.route("/sandboxes", sandboxRoutes());
  app.route("/plans", planRoutes());
  app.route("/plugins", pluginRoutes());
  app.route("/qa", qaRoutes());
  app.route("/realm", realmRoutes());
  app.route("/runbooks", runbookRoutes());
  app.route("/schedules", scheduleRoutes());
  app.route("/runtime", runtimeRoutes());
  app.route("/storage", storageRoutes());
  app.route("/nodes", housekeepingRoutes());
  app.route("/services", catalogRoutes());
  app.route("/nodes", nodeResourceRoutes());
  app.route("/vms", vmRoutes());
  app.route("/vms", vmResourceRoutes());
  app.route("/audit", auditRoutes());
  app.route("/timeline", timelineRoutes());
  app.all("*", notFound);

  return app;
};

/** The /auth surface (sign-in, callback, sign-out). Mount it at "/auth". */
export const createAuthApp = (services: ApiServices): Hono<ApiEnv> => {
  const app = new Hono<ApiEnv>();
  app.use("*", async (c, next) => {
    c.set("services", services);
    await next();
  });
  app.route("/", authRoutes());
  return app;
};
