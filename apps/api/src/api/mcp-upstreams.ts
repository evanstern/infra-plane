// MCP server settings behind the gateway (spec 077 D9, ADR-0070, ADR-0043). Operator session only;
// mounted under /api, so every write also passes the CSRF check. Every call writes one audit entry
// through `audited`; the audit arguments name the server and the version, never fields, and no header
// value exists to log.
//
// GET    /api/mcp-upstreams                → McpUpstreamList       (mcp_upstream.list)
// PUT    /api/mcp-upstreams/:name          → McpUpstreamView       (mcp_upstream.set), body: the fields
//                                            and `expectedVersion` (null creates)
// POST   /api/mcp-upstreams/:name/disable  → McpUpstreamView       (mcp_upstream.disable)
// POST   /api/mcp-upstreams/:name/enable   → McpUpstreamView       (mcp_upstream.enable)
// DELETE /api/mcp-upstreams/:name          → { name, removed, upstream }  (mcp_upstream.reset)
// POST   /api/mcp-upstreams/:name/check    → McpUpstreamCheckResult (mcp_upstream.check): initialize and
//                                            tools/list; nothing is stored
//
// A stale version is 409 `mcp_upstream.conflict` with the stored server in `details.current`.
import {
  mcpUpstreamNameSchema,
  mcpUpstreamPutRequestSchema,
  mcpUpstreamVersionRequestSchema,
} from "@infra-plane/contracts";
import { GateError, isGateError } from "@infra-plane/core";
import { Hono } from "hono";
import type { ApiEnv } from "../env.js";
import { audited } from "./audited.js";
import { asRecord, parseInput, readBody } from "./input.js";

const nameOf = (raw: string): string => parseInput(mcpUpstreamNameSchema, raw);

export const mcpUpstreamRoutes = (): Hono<ApiEnv> => {
  const r = new Hono<ApiEnv>();

  const serviceOf = (c: { get(k: "services"): ApiEnv["Variables"]["services"] }) => {
    const s = c.get("services").gateway?.upstreams;
    if (!s) throw new GateError("mcp_upstream.read_only", "The MCP gateway is not configured.");
    return s;
  };

  r.get("/", (c) =>
    audited(c, "mcp_upstream.list", {}, async () => c.json(await serviceOf(c).list())),
  );

  r.put("/:name", async (c) => {
    const raw = c.req.param("name");
    const body = await readBody(c);
    const args = { name: raw, expectedVersion: asRecord(body).expectedVersion };
    return audited(c, "mcp_upstream.set", { target: { upstream: raw }, args }, async (actor) => {
      const name = nameOf(raw);
      const { expectedVersion, ...fields } = parseInput(mcpUpstreamPutRequestSchema, body);
      const service = serviceOf(c);
      try {
        return c.json(await service.set(actor, name, fields, expectedVersion));
      } catch (err) {
        if (!isGateError(err) || err.code !== "mcp_upstream.conflict") throw err;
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
      return audited(
        c,
        `mcp_upstream.${path}`,
        { target: { upstream: raw }, args },
        async (actor) => {
          const name = nameOf(raw);
          const { expectedVersion } = parseInput(mcpUpstreamVersionRequestSchema, body);
          return c.json(await serviceOf(c)[path](actor, name, expectedVersion));
        },
      );
    });
  toggle("disable");
  toggle("enable");

  r.delete("/:name", async (c) => {
    const raw = c.req.param("name");
    const body = await readBody(c);
    const args = { name: raw, expectedVersion: asRecord(body).expectedVersion };
    return audited(c, "mcp_upstream.reset", { target: { upstream: raw }, args }, async (actor) => {
      const name = nameOf(raw);
      const { expectedVersion } = parseInput(mcpUpstreamVersionRequestSchema, body);
      const res = await serviceOf(c).reset(actor, name, expectedVersion);
      return c.json({ name, removed: res.removed, upstream: res.upstream });
    });
  });

  r.post("/:name/check", (c) => {
    const raw = c.req.param("name");
    return audited(c, "mcp_upstream.check", { target: { upstream: raw } }, async () => {
      const name = nameOf(raw);
      return c.json(await serviceOf(c).check(name));
    });
  });

  return r;
};
