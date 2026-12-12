// Available image updates (spec 075, contracts/surfaces.md). Operator session only; mounted under
// /api, so a POST also passes the CSRF check. Each call is audited once by `audited`. Findings hold
// image names, tags, stacks and release notes (third-party text, shown as data); no credential is
// read or returned.
//
// GET  /api/image-updates                → ImageUpdatesResponse (image_updates.list)
// GET  /api/image-updates/:id            → ImageUpdateView      (image_updates.get; 404 not-found)
// POST /api/image-updates/:id/bump       → { answerId, confirmation } (image_updates.propose_bump)
//   Prepares the confirm card of "Open bump PR": the file diff and a pending confirmation on a
//   conversation answer of the operator. Nothing is written to the forge until the confirmation is
//   settled through POST /api/qa/answers/:id/confirmations/:cid/confirm. Operator only.
// GET  /api/image-update-checks?limit=   → { checks: ImageUpdateCheckView[] } (image_updates.checks)
//
// With no image-update source configured the list is empty and the rest are 404 or unsupported.
import { type ImageUpdatesResponse, imageUpdateChecksQuerySchema } from "@infra-plane/contracts";
import { GateError } from "@infra-plane/core";
import { Hono } from "hono";
import type { ApiEnv } from "../env.js";
import { audited } from "./audited.js";
import { parseInput } from "./input.js";

export const imageUpdateRoutes = (): Hono<ApiEnv> => {
  const r = new Hono<ApiEnv>();

  r.get("/", (c) =>
    audited(c, "image_updates.list", {}, async () => {
      const { imageUpdates } = c.get("services");
      const body: ImageUpdatesResponse = imageUpdates
        ? await imageUpdates.list()
        : { findings: [], sources: [], lastCheck: null };
      return c.json(body);
    }),
  );

  // The id is `<image>@<candidate>` and holds slashes: it is one encoded path segment.
  r.get("/:id", (c) => {
    const id = c.req.param("id");
    return audited(c, "image_updates.get", { target: { update: id } }, async () => {
      const view = await c.get("services").imageUpdates?.get(id);
      if (!view) throw new GateError("not-found", "No image update has that id.");
      return c.json(view);
    });
  });

  r.post("/:id/bump", (c) => {
    const id = c.req.param("id");
    return audited(c, "image_updates.propose_bump", { target: { update: id } }, async (actor) => {
      const services = c.get("services");
      if (!services.imageUpdates) {
        throw new GateError("unsupported", "Image updates are not configured.");
      }
      return c.json(await services.imageBumps.propose(actor, id));
    });
  });

  return r;
};

export const imageUpdateCheckRoutes = (): Hono<ApiEnv> => {
  const r = new Hono<ApiEnv>();
  r.get("/", (c) => {
    const query = c.req.query();
    return audited(c, "image_updates.checks", { args: query }, async () => {
      const q = parseInput(imageUpdateChecksQuerySchema, query);
      const { imageUpdates } = c.get("services");
      return c.json({ checks: imageUpdates ? await imageUpdates.checks(q.limit) : [] });
    });
  });
  return r;
};
