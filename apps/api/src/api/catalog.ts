// Service catalog and coverage routes (spec 046, contracts/surfaces.md). Operator session only;
// mounted under /api. Every call is audited once by `audited`.
//
// GET /api/services          → { entries, unreadable, readAt, unreachable }  (catalog.list)
// GET /api/services/:name    → CatalogEntry                                  (catalog.get)
// PUT /api/services/:name    → CatalogEntry   record write, CSRF as other writes (catalog.put)
// GET /api/services/:name/disagreements → FactDisagreement[]            (catalog.disagreements, spec 056)
// GET    /api/services/:name/status-note → { note }   (household.status_note.get, spec 133)
// PUT    /api/services/:name/status-note → StatusNoteView  body { text, expiresAt? } (household.status_note.set)
// DELETE /api/services/:name/status-note → { cleared }     (household.status_note.clear)
// GET /api/coverage          → Coverage                                      (coverage.get)
//
// With no catalog configured: the list is empty, a read of one service is 404 `catalog.not_found`,
// a write is 409 `catalog.read_only`, and the coverage matrix has no rows. A write whose version is
// stale answers 409 `catalog.conflict` with the current entry in `details.current`.

import {
  catalogNameSchema,
  catalogPutRequestSchema,
  statusNoteInputSchema,
} from "@infra-plane/contracts";
import { filterServices, GateError, isGateError, toCatalogRecord } from "@infra-plane/core";
import { Hono } from "hono";
import { allowOf } from "../auth/authorize.js";
import type { ApiEnv } from "../env.js";
import { audited } from "./audited.js";
import { parseInput, readBody } from "./input.js";

const nameOf = (raw: string): string => parseInput(catalogNameSchema, raw);

export const catalogRoutes = (): Hono<ApiEnv> => {
  const r = new Hono<ApiEnv>();

  r.get("/", (c) =>
    audited(c, "catalog.list", {}, async () => {
      const catalog = c.get("services").catalog;
      if (!catalog) return c.json({ entries: [], unreadable: [], readAt: null, unreachable: null });
      const s = await catalog.list();
      return c.json({
        entries: await filterServices(s.entries.map(toCatalogRecord), allowOf(c)),
        unreadable: s.unreadable.map((u) => ({ ...u })),
        readAt: s.readAt === null ? null : s.readAt.toISOString(),
        unreachable: s.unreachable,
      });
    }),
  );

  r.get("/:name", (c) => {
    const raw = c.req.param("name");
    return audited(c, "catalog.get", { target: { name: raw } }, async () => {
      const name = nameOf(raw);
      const entry = await c.get("services").catalog?.get(name);
      if (!entry) throw new GateError("catalog.not_found", "That service is not in the catalog.");
      return c.json(toCatalogRecord(entry));
    });
  });

  r.get("/:name/disagreements", (c) => {
    const raw = c.req.param("name");
    return audited(c, "catalog.disagreements", { target: { name: raw } }, async () => {
      const name = nameOf(raw);
      const { catalog, drift } = c.get("services");
      const entry = await catalog?.get(name);
      if (!entry) throw new GateError("catalog.not_found", "That service is not in the catalog.");
      return c.json((await drift?.disagreements(name)) ?? []);
    });
  });

  const notesOf = (c: { get(k: "services"): ApiEnv["Variables"]["services"] }) => {
    const s = c.get("services").statusNotes;
    if (!s) throw new GateError("unsupported", "Status notes are not available.");
    return s;
  };

  r.get("/:name/status-note", (c) => {
    const raw = c.req.param("name");
    return audited(c, "household.status_note.get", { target: { name: raw } }, async () => {
      return c.json({ note: await notesOf(c).get(nameOf(raw)) });
    });
  });

  r.put("/:name/status-note", async (c) => {
    const raw = c.req.param("name");
    const body = await readBody(c);
    const sent = body !== null && typeof body === "object" ? (body as Record<string, unknown>) : {};
    const args = { name: raw, text: sent.text, expiresAt: sent.expiresAt ?? null };
    return audited(
      c,
      "household.status_note.set",
      { target: { name: raw }, args },
      async (actor) => {
        const name = nameOf(raw);
        const input = parseInput(statusNoteInputSchema, body);
        return c.json(await notesOf(c).set(actor, name, input));
      },
    );
  });

  r.delete("/:name/status-note", (c) => {
    const raw = c.req.param("name");
    return audited(c, "household.status_note.clear", { target: { name: raw } }, async (actor) => {
      return c.json({ cleared: await notesOf(c).clear(actor, nameOf(raw)) });
    });
  });

  r.put("/:name", async (c) => {
    const raw = c.req.param("name");
    const body = await readBody(c);
    const sent = body !== null && typeof body === "object" ? (body as Record<string, unknown>) : {};
    // The audit arguments name the service and the version; the fields stay out of the log.
    const args = { name: raw, expectedVersion: sent.expectedVersion };
    return audited(c, "catalog.put", { target: { name: raw }, args }, async (actor) => {
      const name = nameOf(raw);
      const { expectedVersion, ...fields } = parseInput(catalogPutRequestSchema, body);
      const catalog = c.get("services").catalog;
      if (!catalog) throw new GateError("catalog.read_only", "No service catalog is configured.");
      try {
        const saved = await catalog.put(actor, { name, ...fields }, expectedVersion);
        return c.json(toCatalogRecord(saved));
      } catch (err) {
        if (!isGateError(err) || err.code !== "catalog.conflict") throw err;
        // Hand the editor what is stored now, so it can show the difference.
        const current = await catalog.get(name).catch(() => null);
        throw new GateError(err.code, err.message, {
          current: current ? toCatalogRecord(current) : null,
        });
      }
    });
  });

  return r;
};

export const coverageRoutes = (): Hono<ApiEnv> => {
  const r = new Hono<ApiEnv>();

  r.get("/", (c) =>
    audited(c, "coverage.get", {}, async () => {
      const coverage = c.get("services").coverage;
      if (!coverage) return c.json({ columns: [], rows: [], sources: [] });
      return c.json(await coverage.get());
    }),
  );

  return r;
};
