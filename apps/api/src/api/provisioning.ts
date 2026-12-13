// Provision a VM through IaC (spec 076, contracts/surfaces.md). Operator session only; mounted
// under /api, so a POST also passes the CSRF check. Each call is audited once by `audited`. Rows
// and previews hold names, counts, resource addresses and the rendered file (placeholders and
// non-secret values; a secret is only ever a reference); no credential is read or returned.
//
// GET  /api/provisioning/profiles    → ProvisioningProfilesResponse (provisioning.profiles)
// POST /api/provisioning/preview     → VmPreview (provisioning.preview): the file, the cloud-init
//   preview and the speculative plan. Nothing is written.
// POST /api/provisioning/propose     → { answerId, confirmation } (provisioning.propose): prepares
//   the confirm card of "Open draft PR" on a conversation answer of the operator. Nothing is
//   written to the forge until the confirmation is settled through
//   POST /api/qa/answers/:id/confirmations/:cid/confirm. Operator only.
// GET  /api/vm-proposals             → VmProposalsResponse (vm_proposals.list)
// GET  /api/vm-proposals/:id         → VmProposalView (vm_proposals.get; 404 not-found)
// GET  /api/hypervisor/templates     → HvTemplatesResponse (hypervisor.templates)
//
// With no profile configured the lists are empty and the rest are unsupported or 404.
import {
  type HvTemplatesResponse,
  type ProvisioningProfilesResponse,
  type VmProposalsResponse,
  vmPreviewRequestSchema,
} from "@infra-plane/contracts";
import { GateError } from "@infra-plane/core";
import { Hono } from "hono";
import type { ApiEnv } from "../env.js";
import { audited } from "./audited.js";
import { asRecord, parseInput, readBody } from "./input.js";

const unconfigured = () => new GateError("unsupported", "No provisioning profile is configured.");

export const provisioningRoutes = (): Hono<ApiEnv> => {
  const r = new Hono<ApiEnv>();

  r.get("/profiles", (c) =>
    audited(c, "provisioning.profiles", {}, async () => {
      const { provisioning } = c.get("services");
      const body: ProvisioningProfilesResponse = provisioning
        ? await provisioning.profiles()
        : { profiles: [] };
      return c.json(body);
    }),
  );

  r.post("/preview", async (c) => {
    const body = await readBody(c);
    return audited(
      c,
      "provisioning.preview",
      { kind: "read", target: { profile: asRecord(body).profile ?? null } },
      async () => {
        const { provisioning } = c.get("services");
        if (!provisioning) throw unconfigured();
        const input = parseInput(vmPreviewRequestSchema, body);
        return c.json(await provisioning.preview(input.profile, input.values));
      },
    );
  });

  r.post("/propose", async (c) => {
    const body = await readBody(c);
    return audited(
      c,
      "provisioning.propose",
      { target: { profile: asRecord(body).profile ?? null } },
      async (actor) => {
        const services = c.get("services");
        if (!services.provisioning) throw unconfigured();
        const input = parseInput(vmPreviewRequestSchema, body);
        return c.json(await services.vmProposals.propose(actor, input));
      },
    );
  });

  return r;
};

export const vmProposalRoutes = (): Hono<ApiEnv> => {
  const r = new Hono<ApiEnv>();

  r.get("/", (c) =>
    audited(c, "vm_proposals.list", {}, async () => {
      const { provisioning } = c.get("services");
      const body: VmProposalsResponse = {
        proposals: provisioning ? await provisioning.list() : [],
      };
      return c.json(body);
    }),
  );

  r.get("/:id", (c) => {
    const id = c.req.param("id");
    return audited(c, "vm_proposals.get", { target: { proposal: id } }, async () => {
      const view = await c.get("services").provisioning?.get(id);
      if (!view) throw new GateError("not-found", "No VM proposal has that id.");
      return c.json(view);
    });
  });

  return r;
};

export const hypervisorRoutes = (): Hono<ApiEnv> => {
  const r = new Hono<ApiEnv>();
  r.get("/templates", (c) =>
    audited(c, "hypervisor.templates", {}, async () => {
      const { hypervisor } = c.get("services");
      const supported = hypervisor.capabilities().templates === true && !!hypervisor.listTemplates;
      const list = supported && hypervisor.listTemplates ? await hypervisor.listTemplates() : [];
      const body: HvTemplatesResponse = {
        supported,
        templates: list.map((t) => ({
          node: t.node,
          vmid: t.vmid,
          name: t.name,
          clones: t.clones === null ? null : [...t.clones],
        })),
      };
      return c.json(body);
    }),
  );
  return r;
};
