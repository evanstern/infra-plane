// Gateway tool bundles (spec 178 D1, ADR-0127, ADR-0043). Operator session only; mounted under
// /api, so every write also passes the CSRF check. Every call writes one audit entry through
// `audited`; the audit arguments name the bundle and the version, never the fields.
//
// GET    /api/mcp-bundles                → McpBundleList        (mcp_bundle.list)
// PUT    /api/mcp-bundles/:name          → McpBundleView        (mcp_bundle.set), body: the fields
//                                          and `expectedVersion` (null creates)
// POST   /api/mcp-bundles/:name/disable  → McpBundleView        (mcp_bundle.disable)
// POST   /api/mcp-bundles/:name/enable   → McpBundleView        (mcp_bundle.enable)
// DELETE /api/mcp-bundles/:name          → { name, removed, bundle }  (mcp_bundle.reset)
//
// A stale version is 409 `mcp_bundle.conflict` with the stored bundle in `details.current`; an
// unknown upstream in a tool id is 422 `mcp_bundle.invalid`.
import {
  mcpBundleNameSchema,
  mcpBundlePutRequestSchema,
  mcpBundleVersionRequestSchema,
} from "@infra-plane/contracts";
import { GateError, isGateError } from "@infra-plane/core";
import { Hono } from "hono";
import type { ApiEnv } from "../env.js";
import { audited } from "./audited.js";
import { asRecord, parseInput, readBody } from "./input.js";

const nameOf = (raw: string): string => parseInput(mcpBundleNameSchema, raw);

export const mcpBundleRoutes = (): Hono<ApiEnv> => {
  const r = new Hono<ApiEnv>();

  const serviceOf = (c: { get(k: "services"): ApiEnv["Variables"]["services"] }) => {
    const s = c.get("services").gatewayBundles;
    if (!s) throw new GateError("mcp_upstream.read_only", "The MCP gateway is not configured.");
    return s;
  };

  r.get("/", (c) =>
    audited(c, "mcp_bundle.list", {}, async () => c.json(await serviceOf(c).list())),
  );

  r.put("/:name", async (c) => {
    const raw = c.req.param("name");
    const body = await readBody(c);
    const args = { name: raw, expectedVersion: asRecord(body).expectedVersion };
    return audited(c, "mcp_bundle.set", { target: { bundle: raw }, args }, async (actor) => {
      const name = nameOf(raw);
      const { expectedVersion, ...fields } = parseInput(mcpBundlePutRequestSchema, body);
      const service = serviceOf(c);
      try {
        return c.json(await service.set(actor, name, fields, expectedVersion));
      } catch (err) {
        if (!isGateError(err) || err.code !== "mcp_bundle.conflict") throw err;
        const current = await service.get(name).catch(() => null);
        throw new GateError(err.code, err.message, { current });
      }
    });
  });

  const toggle = (path: "disable" | "enable") =>
    r.post(`/:name/${path}`, async (c) => {
      const raw = c.req.param("name");
      const body = await readBody(c);
      const args = { name: raw, expectedVersion: asRecord(body).expectedVersion };
      return audited(c, `mcp_bundle.${path}`, { target: { bundle: raw }, args }, async (actor) => {
        const name = nameOf(raw);
        const { expectedVersion } = parseInput(mcpBundleVersionRequestSchema, body);
        return c.json(await serviceOf(c)[path](actor, name, expectedVersion));
      });
    });
  toggle("disable");
  toggle("enable");

  r.delete("/:name", async (c) => {
    const raw = c.req.param("name");
    const body = await readBody(c);
    const args = { name: raw, expectedVersion: asRecord(body).expectedVersion };
    return audited(c, "mcp_bundle.reset", { target: { bundle: raw }, args }, async (actor) => {
      const name = nameOf(raw);
      const { expectedVersion } = parseInput(mcpBundleVersionRequestSchema, body);
      const res = await serviceOf(c).reset(actor, name, expectedVersion);
      return c.json({ name, removed: res.removed, bundle: res.bundle });
    });
  });

  return r;
};
