// Incidents and postmortem drafts (spec 066, ADR-0045). Operator session only; mounted under /api,
// so every write also passes the CSRF check. Every call writes one audit entry through `audited`.
// There is no list route on purpose: an incident has a page, not a list (D7).
//
// POST   /api/incidents                           declare           (incident_declare)
// GET    /api/incidents/:id                       → IncidentView    (get_incident)
// POST   /api/incidents/:id/acknowledge           body { note? }
// POST   /api/incidents/:id/notes                 body { text }     → IncidentView + noteId
// POST   /api/incidents/:id/members               body { add?, remove? }
// POST   /api/incidents/:id/plans                 body { planId, unlink? }
// POST   /api/incidents/:id/resolve               body { resolution }
// POST   /api/incidents/:id/reopen
// DELETE /api/incidents/:id                       only with no notes and no plans
// GET    /api/incidents/:id/postmortem            → PostmortemView (404 postmortem.not_found)
// PUT    /api/incidents/:id/postmortem            body { sections, expectedVersion? }
// POST   /api/incidents/:id/postmortem/file       body { confirmReplace? }
// DELETE /api/incidents/:id/postmortem/file       deletes the filed record from the store
//
// A stale `expectedVersion` is 409 `incident.conflict`. Writes without an incident service are
// 422 `unsupported`.
import {
  incidentAcknowledgeRequestSchema,
  incidentDeclareRequestSchema,
  incidentIdSchema,
  incidentMembersSetRequestSchema,
  incidentNoteAddRequestSchema,
  incidentPlanLinkRequestSchema,
  incidentResolveRequestSchema,
  incidentVersionRequestSchema,
  postmortemEditRequestSchema,
  postmortemFileRequestSchema,
} from "@infra-plane/contracts";
import { GateError } from "@infra-plane/core";
import { Hono } from "hono";
import type { ApiEnv } from "../env.js";
import { audited } from "./audited.js";
import { parseInput, readBody } from "./input.js";

export const incidentRoutes = (): Hono<ApiEnv> => {
  const r = new Hono<ApiEnv>();

  const serviceOf = (c: { get(k: "services"): ApiEnv["Variables"]["services"] }) => {
    const s = c.get("services").incidents;
    if (!s) throw new GateError("unsupported", "Incidents are not configured.");
    return s;
  };
  const idOf = (raw: string): string => parseInput(incidentIdSchema, raw);

  r.post("/", async (c) => {
    const body = await readBody(c);
    return audited(c, "incident.declare", { args: body }, async (actor, produced) => {
      const input = parseInput(incidentDeclareRequestSchema, body);
      const view = await serviceOf(c).declare(actor, input);
      produced.target = { id: view.id };
      return c.json(view, 201);
    });
  });

  r.get("/:id", (c) => {
    const raw = c.req.param("id");
    return audited(c, "incident.get", { target: { id: raw } }, async () =>
      c.json(await serviceOf(c).get(idOf(raw))),
    );
  });

  r.post("/:id/acknowledge", async (c) => {
    const raw = c.req.param("id");
    const body = await readBody(c);
    return audited(
      c,
      "incident.acknowledge",
      { target: { id: raw }, args: body },
      async (actor) => {
        const input = parseInput(incidentAcknowledgeRequestSchema, body);
        return c.json(await serviceOf(c).acknowledge(actor, idOf(raw), input));
      },
    );
  });

  r.post("/:id/notes", async (c) => {
    const raw = c.req.param("id");
    const body = await readBody(c);
    return audited(c, "incident.note_add", { target: { id: raw }, args: body }, async (actor) => {
      const input = parseInput(incidentNoteAddRequestSchema, body);
      const res = await serviceOf(c).addNote(actor, idOf(raw), input);
      return c.json({ ...res.view, noteId: res.noteId });
    });
  });

  r.post("/:id/members", async (c) => {
    const raw = c.req.param("id");
    const body = await readBody(c);
    return audited(
      c,
      "incident.members_set",
      { target: { id: raw }, args: body },
      async (actor) => {
        const input = parseInput(incidentMembersSetRequestSchema, body);
        const res = await serviceOf(c).setMembers(actor, idOf(raw), input);
        return c.json({ ...res.view, change: res.change });
      },
    );
  });

  r.post("/:id/plans", async (c) => {
    const raw = c.req.param("id");
    const body = await readBody(c);
    return audited(c, "incident.plan_link", { target: { id: raw }, args: body }, async (actor) => {
      const input = parseInput(incidentPlanLinkRequestSchema, body);
      return c.json(await serviceOf(c).linkPlan(actor, idOf(raw), input));
    });
  });

  r.post("/:id/resolve", async (c) => {
    const raw = c.req.param("id");
    const body = await readBody(c);
    return audited(c, "incident.resolve", { target: { id: raw }, args: body }, async (actor) => {
      const input = parseInput(incidentResolveRequestSchema, body);
      return c.json(await serviceOf(c).resolve(actor, idOf(raw), input));
    });
  });

  r.post("/:id/reopen", async (c) => {
    const raw = c.req.param("id");
    const body = await readBody(c);
    return audited(c, "incident.reopen", { target: { id: raw }, args: body }, async (actor) => {
      const input = parseInput(incidentVersionRequestSchema, body);
      return c.json(await serviceOf(c).reopen(actor, idOf(raw), input));
    });
  });

  r.delete("/:id", async (c) => {
    const raw = c.req.param("id");
    const body = await readBody(c);
    return audited(c, "incident.delete", { target: { id: raw }, args: body }, async (actor) => {
      const input = parseInput(incidentVersionRequestSchema, body);
      return c.json(await serviceOf(c).remove(actor, idOf(raw), input));
    });
  });

  r.get("/:id/postmortem", (c) => {
    const raw = c.req.param("id");
    return audited(c, "postmortem.get", { target: { id: raw } }, async () => {
      const p = await serviceOf(c).postmortem(idOf(raw));
      if (!p) throw new GateError("postmortem.not_found", "That incident has no postmortem draft.");
      return c.json(p);
    });
  });

  r.put("/:id/postmortem", async (c) => {
    const raw = c.req.param("id");
    const body = await readBody(c);
    return audited(c, "postmortem.edit", { target: { id: raw } }, async (actor) => {
      const input = parseInput(postmortemEditRequestSchema, body);
      const res = await serviceOf(c).editPostmortem(actor, idOf(raw), input);
      return c.json(res.view);
    });
  });

  r.post("/:id/postmortem/file", async (c) => {
    const raw = c.req.param("id");
    const body = await readBody(c);
    return audited(c, "postmortem.file", { target: { id: raw }, args: body }, async (actor) => {
      const input = parseInput(postmortemFileRequestSchema, body);
      return c.json(await serviceOf(c).filePostmortem(actor, idOf(raw), input));
    });
  });

  r.delete("/:id/postmortem/file", (c) => {
    const raw = c.req.param("id");
    return audited(c, "postmortem.unfile", { target: { id: raw } }, async (actor) =>
      c.json(await serviceOf(c).unfilePostmortem(actor, idOf(raw))),
    );
  });

  return r;
};
