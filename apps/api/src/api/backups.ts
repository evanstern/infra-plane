// Backup state, subject detail and restore proofs (spec 030). Operator session only; mounted under
// /api/backups. Every call writes one audit entry (see contracts/backup-surfaces.md).
//
// GET  /api/backups                       → 200 backupStateSchema          (backups.list)
// GET  /api/backups/events                → SSE `snapshot`, then `change` with the full state
//                                           (backups.watch, once per open)
// GET  /api/backups/subjects/:key         → 200 subjectDetailSchema        (backups.subject)
// GET  /api/backups/capabilities         → 200 backupCapabilitiesSchema   (backups.capabilities)
// POST /api/backups/subjects/:key/proofs  → 201 restoreProofSchema         (backups.record_proof)
//   non-operator → 403 not-operator; unknown backup → 400 bad-input; source unreadable → 503.
// `:key` is a URL-encoded SubjectKey. "Back up now" is a `vm.backup` plan through POST /api/plans.
import {
  type BackupCapabilitiesView,
  recordProofRequestSchema,
  subjectKeyParamSchema,
} from "@infra-plane/contracts";
import {
  type BackupService,
  backupStateJson,
  restoreProofJson,
  subjectDetailJson,
} from "@infra-plane/core";
import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import type { ApiEnv } from "../env.js";
import { audited } from "./audited.js";
import { asRecord, parseInput, readBody } from "./input.js";
import { HEARTBEAT_MS } from "./sse.js";

/** The cached state; a service that has not finished its first read is read once first. */
const currentState = async (backups: BackupService) => {
  if (backups.state().readAt === null) await backups.refreshNow().catch(() => undefined);
  return backups.state();
};

const keyOf = (c: { req: { param(name: string): string | undefined } }): string =>
  c.req.param("key") ?? "";

export const backupRoutes = (): Hono<ApiEnv> => {
  const r = new Hono<ApiEnv>();

  r.get("/", (c) =>
    audited(c, "backups.list", {}, async () =>
      c.json(backupStateJson(await currentState(c.get("services").backups))),
    ),
  );

  r.get("/events", (c) =>
    audited(c, "backups.watch", {}, async () => {
      const { backups } = c.get("services");
      const state = await currentState(backups);
      return streamSSE(c, async (stream) => {
        // Writes are chained so events reach the client in order.
        let chain: Promise<unknown> = Promise.resolve();
        const send = (event: string, data: unknown) => {
          chain = chain
            .then(() => stream.writeSSE({ event, data: JSON.stringify(data) }))
            .catch(() => {});
        };
        send("snapshot", backupStateJson(state));
        const off = backups.subscribe((s) => send("change", backupStateJson(s)));
        const heartbeat = setInterval(() => {
          chain = chain.then(() => stream.write(": heartbeat\n\n")).catch(() => {});
        }, HEARTBEAT_MS);
        await new Promise<void>((resolve) => {
          stream.onAbort(resolve);
        });
        clearInterval(heartbeat);
        off();
      });
    }),
  );

  // The web shows "Back up now" only when this says so (FR-026). Declared before `/subjects/:key`.
  r.get("/capabilities", (c) =>
    audited(c, "backups.capabilities", {}, async () =>
      c.json({
        backupsCreate: c.get("services").hypervisor.capabilities().backups.create,
      } satisfies BackupCapabilitiesView),
    ),
  );

  r.get("/subjects/:key", (c) => {
    const raw = keyOf(c);
    return audited(c, "backups.subject", { target: { key: raw }, args: { key: raw } }, async () => {
      const { key } = parseInput(subjectKeyParamSchema, { key: raw });
      return c.json(subjectDetailJson(await c.get("services").backups.subject(key)));
    });
  });

  r.post("/subjects/:key/proofs", async (c) => {
    const raw = keyOf(c);
    const body = await readBody(c);
    const sent = asRecord(body);
    // The audit arguments name the backup and the outcome; the evidence text stays out of the log.
    const args = {
      key: raw,
      backupSourceName: sent.backupSourceName,
      backupId: sent.backupId,
      outcome: sent.outcome,
    };
    return audited(c, "backups.record_proof", { target: { key: raw }, args }, async (actor) => {
      const { key } = parseInput(subjectKeyParamSchema, { key: raw });
      const input = parseInput(recordProofRequestSchema, body);
      const proof = await c.get("services").backups.recordProof(actor, key, input);
      return c.json(restoreProofJson(proof), 201);
    });
  });

  return r;
};
