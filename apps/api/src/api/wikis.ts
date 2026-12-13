// Wiki settings (spec 121), after host access (spec 064). Operator session only; mounted under
// /api, so every write also passes the CSRF check. Every call writes one audit entry through
// `audited`; the audit arguments name the wiki and the version, never the fields' text.
//
// GET    /api/wikis        → WikiList     (wikis.list): the bundled wiki and the configured ones,
//                            each with origin, notes, version and problems
// PUT    /api/wikis/:name  → WikiView     (wikis.set), body: the fields and `expectedVersion`
//                            (null creates)
// DELETE /api/wikis/:name  → { name, removed, wiki }  (wikis.remove)
//
// A stale version is 409 `wiki.conflict` with the stored wiki in `details.current`. A wiki whose
// folder cannot be read is listed with its problem; it never blocks the others.
import {
  wikiNameSchema,
  wikiPutRequestSchema,
  wikiVersionRequestSchema,
} from "@infra-plane/contracts";
import { GateError, isGateError } from "@infra-plane/core";
import { Hono } from "hono";
import type { ApiEnv } from "../env.js";
import { audited } from "./audited.js";
import { asRecord, parseInput, readBody } from "./input.js";

export const wikiRoutes = (): Hono<ApiEnv> => {
  const r = new Hono<ApiEnv>();

  const serviceOf = (c: { get(k: "services"): ApiEnv["Variables"]["services"] }) => {
    const s = c.get("services").wikiConfig;
    if (!s) throw new GateError("unsupported", "Wikis are not configured.");
    return s;
  };

  r.get("/", (c) => audited(c, "wikis.list", {}, async () => c.json(await serviceOf(c).list())));

  r.put("/:name", async (c) => {
    const raw = c.req.param("name");
    const body = await readBody(c);
    const args = { name: raw, expectedVersion: asRecord(body).expectedVersion };
    return audited(c, "wikis.set", { target: { wiki: raw }, args }, async (actor) => {
      const name = parseInput(wikiNameSchema, raw);
      const { expectedVersion, ...fields } = parseInput(wikiPutRequestSchema, body);
      const service = serviceOf(c);
      try {
        return c.json(await service.set(actor, name, fields, expectedVersion));
      } catch (err) {
        if (!isGateError(err) || err.code !== "wiki.conflict") throw err;
        const current = await service.get(name).catch(() => null);
        throw new GateError(err.code, err.message, { current });
      }
    });
  });

  r.delete("/:name", async (c) => {
    const raw = c.req.param("name");
    const body = await readBody(c);
    const args = { name: raw, expectedVersion: asRecord(body).expectedVersion };
    return audited(c, "wikis.remove", { target: { wiki: raw }, args }, async (actor) => {
      const name = parseInput(wikiNameSchema, raw);
      const { expectedVersion } = parseInput(wikiVersionRequestSchema, body);
      const res = await serviceOf(c).remove(actor, name, expectedVersion);
      return c.json({ name, removed: res.removed, wiki: res.wiki });
    });
  });

  return r;
};
