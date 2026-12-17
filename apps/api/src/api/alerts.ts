// Alert surfaces (spec 059, contracts/surfaces.md).
//
// Machine endpoints, outside the operator session (a bearer token of the sender is the credential):
//   POST /api/alerts/intake/:sender         the sender's format        → 202 { accepted }
//   POST /api/alerts/heartbeats/:detector   empty                      → 204
// 256 KB body limit (413), 60 requests a minute per sender (429), accepted requests audited.
//
// Operator endpoints (session; reads audited):
//   GET  /api/alerts/groups?state&entity    alerts.groups
//   GET  /api/alerts/groups/:id             alerts.group
//   GET  /api/alerts/detectors              alerts.detectors
//   GET  /api/alerts/detectors/:name/baseline?entity=<the detector's entity>
//                                           alerts.detector_baseline (spec 130; a learned detector's
//                                           baseline; `entity` scopes the read to that entity)
//   GET  /api/alerts/settings               alerts.settings
//   POST /api/alerts/notifiers/:name/test   alerts.test_notifier (a write; operators only, and no
//                                           operation exposes it to an agent)
//
// With no alert service every route answers 404 and the feature is absent from the pages.
import { alertGroupsQuerySchema, INTAKE_MAX_BYTES } from "@infra-plane/contracts";
import { AlertsError, isAlertsError } from "@infra-plane/core";
import { Hono } from "hono";
import type { ApiEnv } from "../env.js";
import { sendError } from "../errors.js";
import { audited } from "./audited.js";
import { parseInput } from "./input.js";

const RATE_LIMIT = 60;
const RATE_WINDOW_MS = 60_000;

const bearerOf = (header: string | undefined): string | null => {
  const m = /^Bearer\s+(\S+)$/i.exec(header ?? "");
  return m?.[1] ?? null;
};

/** Reads the body up to `max` bytes; null when it is larger. */
const readLimited = async (req: Request, max: number): Promise<Uint8Array | null> => {
  const declared = Number(req.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > max) return null;
  if (!req.body) return new Uint8Array(0);
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.byteLength;
  }
  return out;
};

export const alertsMachineRoutes = (): Hono<ApiEnv> => {
  const r = new Hono<ApiEnv>();
  const hits = new Map<string, number[]>();

  /** Counts one request of `sender`; true when it is over the limit. */
  const overLimit = (sender: string, now: number): boolean => {
    const recent = (hits.get(sender) ?? []).filter((t) => now - t < RATE_WINDOW_MS);
    if (recent.length >= RATE_LIMIT) {
      hits.set(sender, recent);
      return true;
    }
    recent.push(now);
    hits.set(sender, recent);
    return false;
  };

  r.post("/intake/:sender", async (c) => {
    const { alerts, audit, clock } = c.get("services");
    if (!alerts) return sendError(c, "not-found");
    const sender = c.req.param("sender");
    const base = {
      actor: { kind: "system" as const },
      surface: "system" as const,
      tool: "alerts.intake",
      target: { sender },
    };
    let ok: boolean;
    try {
      ok = alerts.authenticate(sender, bearerOf(c.req.header("authorization")));
    } catch (err) {
      if (isAlertsError(err)) return sendError(c, err.code, err.message);
      throw err;
    }
    if (!ok) {
      await audit.record({
        kind: "change",
        ...base,
        outcome: "refused",
        reason: "bad sender token",
      });
      return sendError(c, "alerts.bad_token");
    }
    if (overLimit(sender, clock().getTime())) return sendError(c, "alerts.rate_limited");
    const bytes = await readLimited(c.req.raw, INTAKE_MAX_BYTES);
    if (bytes === null) return sendError(c, "alerts.too_large");
    let body: unknown;
    try {
      body = JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      return sendError(c, "alerts.bad_payload", "The body is not JSON.");
    }
    try {
      const accepted = await alerts.ingest(sender, body);
      await audit.record({
        kind: "change",
        ...base,
        args: {
          accepted: accepted.accepted.length,
          // The groups the push touched (spec 182): a resolution is followed through them.
          groupIds: [...new Set(accepted.accepted.map((a) => a.groupId).filter((g) => g !== ""))],
        },
        outcome: "succeeded",
      });
      return c.json(accepted, 202);
    } catch (err) {
      if (isAlertsError(err)) {
        await audit.record({ kind: "change", ...base, outcome: "refused", reason: err.message });
        return sendError(c, err.code, err.message);
      }
      throw err;
    }
  });

  r.post("/heartbeats/:detector", async (c) => {
    const { alerts, detectors, audit, clock } = c.get("services");
    if (!alerts || !detectors) return sendError(c, "not-found");
    const name = c.req.param("detector");
    const target = detectors.heartbeatTarget(name);
    if (!target) return sendError(c, "alerts.unknown_sender", "No such heartbeat.");
    const base = {
      actor: { kind: "system" as const },
      surface: "system" as const,
      tool: "alerts.heartbeat",
      target: { detector: name },
    };
    // A heartbeat that names no sender token cannot be authenticated, so it is never accepted.
    const ok =
      target.sender !== null &&
      alerts.authenticate(target.sender, bearerOf(c.req.header("authorization")));
    if (!ok) {
      await audit.record({
        kind: "change",
        ...base,
        outcome: "refused",
        reason: "bad heartbeat token",
      });
      return sendError(c, "alerts.bad_token");
    }
    if (overLimit(target.sender as string, clock().getTime())) {
      return sendError(c, "alerts.rate_limited");
    }
    await detectors.ping(name);
    await audit.record({ kind: "change", ...base, outcome: "succeeded" });
    return c.body(null, 204);
  });

  return r;
};

export const alertsRoutes = (): Hono<ApiEnv> => {
  const r = new Hono<ApiEnv>();

  r.use("*", async (c, next) => {
    if (!c.get("services").alerts) return sendError(c, "not-found");
    await next();
  });

  r.get("/groups", (c) => {
    const q = c.req.query();
    return audited(c, "alerts.groups", { args: q }, async () => {
      const query = parseInput(alertGroupsQuerySchema, q);
      return c.json(await c.get("services").alerts?.groups(query));
    });
  });

  r.get("/groups/:id", (c) => {
    const id = c.req.param("id");
    return audited(c, "alerts.group", { target: { groupId: id } }, async () =>
      c.json(await c.get("services").alerts?.group(id)),
    );
  });

  r.get("/detectors", (c) =>
    audited(c, "alerts.detectors", { args: {} }, async () =>
      c.json(c.get("services").detectors?.views() ?? []),
    ),
  );

  r.get("/detectors/:name/baseline", (c) => {
    const name = c.req.param("name");
    return audited(c, "alerts.detector_baseline", { target: { detector: name } }, async () => {
      const detectors = c.get("services").detectors;
      const view = await detectors?.baseline(name);
      const declared = detectors?.views().find((d) => d.name === name);
      // The path cannot name the detector's entity, so the caller passes it and it must match: a
      // person scoped to one entity reads only that entity's detectors (ADR-0100).
      if (!view || !declared || (c.req.query("entity") ?? null) !== declared.entity) {
        throw new AlertsError("alerts.unknown_detector", "That learned detector was not found.");
      }
      return c.json(view);
    });
  });

  r.get("/settings", (c) =>
    audited(c, "alerts.settings", { args: {} }, async () =>
      c.json(await c.get("services").alerts?.settings()),
    ),
  );

  r.post("/notifiers/:name/test", (c) => {
    const name = c.req.param("name");
    return audited(c, "alerts.test_notifier", { target: { notifier: name } }, async () => {
      const result = await c.get("services").alerts?.testNotifier(name);
      return c.json(result, 202);
    });
  });

  return r;
};
