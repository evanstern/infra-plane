// Spec 046 T010: GET /api/services, GET and PUT /api/services/:name, GET /api/coverage over HTTP,
// audited; the write is an operator-only record write with CSRF and a 409 that carries the current
// entry. Fake catalog and fake runtime only.

import { createFileCatalog, demoCatalogEntries } from "@infra-plane/catalog-file";
import { createCatalogService, createRuntimeInventoryService } from "@infra-plane/core";
import { createDemoRuntimes } from "@infra-plane/runtime-fake";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildCoverage } from "../src/catalog-wiring.js";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

interface Operator {
  readonly cookie: string;
  readonly csrf: string;
}
const operatorOf = async (h: Harness): Promise<Operator> => {
  const r = await signIn(h, "operator@example.internal");
  const cookie = r.cookie ?? "";
  const ctx = await h.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${cookie}` },
  });
  return { cookie, csrf: ((await ctx.json()) as { csrfToken: string }).csrfToken };
};
const call = (
  h: Harness,
  op: Operator,
  method: string,
  path: string,
  body?: unknown,
  csrf = true,
) =>
  h.app.request(path, {
    method,
    headers: {
      cookie: `ip_session=${op.cookie}`,
      origin: ORIGIN,
      ...(csrf ? { "x-csrf-token": op.csrf } : {}),
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

const fields = {
  displayName: "Team wiki",
  purpose: "Where the team writes things down.",
  placement: null,
  docs: [],
  backup: null,
  notes: "",
};

interface Entry {
  name: string;
  version: number;
  purpose: string;
}

describe("catalog routes with a catalog", () => {
  let h: Harness;
  let op: Operator;
  beforeAll(async () => {
    const clock = () => new Date();
    const runtime = createRuntimeInventoryService(
      createDemoRuntimes().map((d) => ({ port: d.runtime, vmid: d.vmid })),
      { clock },
    );
    await runtime.refreshNow();
    const catalog = createCatalogService(
      createFileCatalog({ name: "demo", path: null, seed: demoCatalogEntries(), clock }),
      { clock },
    );
    h = await startHarness({
      runtime,
      catalog,
      coverage: buildCoverage(catalog, { clock, runtime }),
    });
    op = await operatorOf(h);
  });
  afterAll(async () => {
    await h.close();
  });
  const lastAudit = async (tool: string) =>
    (await h.audits()).filter((a) => a.tool === tool).at(-1);

  it("GET /api/services lists the entries with the read time and audits the read", async () => {
    const res = await call(h, op, "GET", "/api/services");
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      entries: Entry[];
      unreadable: unknown[];
      readAt: string | null;
      unreachable: string | null;
    };
    expect(body.entries.map((e) => e.name).sort()).toEqual(["dns", "proxy", "scratch", "shop"]);
    expect(body.unreadable).toEqual([]);
    expect(body.readAt).toEqual(expect.any(String));
    expect(body.unreachable).toBeNull();
    expect((await lastAudit("catalog.list"))?.outcome).toBe("succeeded");
  });

  it("GET /api/services/:name answers one entry; an unknown name is 404 catalog.not_found", async () => {
    const ok = await call(h, op, "GET", "/api/services/shop");
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as Entry).name).toBe("shop");
    expect((await lastAudit("catalog.get"))?.outcome).toBe("succeeded");
    const missing = await call(h, op, "GET", "/api/services/nope");
    expect(missing.status).toBe(404);
    expect(((await missing.json()) as { error: { code: string } }).error.code).toBe(
      "catalog.not_found",
    );
    expect((await lastAudit("catalog.get"))?.outcome).toBe("refused");
    expect((await call(h, op, "GET", "/api/services/Bad_Name")).status).toBe(400);
  });

  it("PUT creates (expectedVersion null), then updates at the version it saw; audited catalog.put", async () => {
    const created = await call(h, op, "PUT", "/api/services/wiki", {
      ...fields,
      expectedVersion: null,
    });
    expect(created.status).toBe(200);
    const v1 = (await created.json()) as Entry;
    expect(v1).toMatchObject({ name: "wiki", version: 1 });
    const audit = await lastAudit("catalog.put");
    expect(audit?.outcome).toBe("succeeded");
    expect(audit?.target).toEqual({ name: "wiki" });
    // The fields stay out of the audit arguments.
    expect(JSON.stringify(audit?.args)).not.toContain("Where the team writes");

    const updated = await call(h, op, "PUT", "/api/services/wiki", {
      ...fields,
      purpose: "Changed.",
      expectedVersion: 1,
    });
    expect(updated.status).toBe(200);
    expect(((await updated.json()) as Entry).version).toBe(2);
  });

  it("a stale version is 409 catalog.conflict with the current entry in details", async () => {
    const res = await call(h, op, "PUT", "/api/services/wiki", {
      ...fields,
      expectedVersion: 1,
    });
    expect(res.status).toBe(409);
    const body = (await res.json()) as {
      error: { code: string; details?: { current: Entry | null } };
    };
    expect(body.error.code).toBe("catalog.conflict");
    expect(body.error.details?.current).toMatchObject({
      name: "wiki",
      version: 2,
      purpose: "Changed.",
    });
    expect((await lastAudit("catalog.put"))?.outcome).toBe("refused");
    // Creating over an existing name conflicts too.
    const dup = await call(h, op, "PUT", "/api/services/wiki", {
      ...fields,
      expectedVersion: null,
    });
    expect(dup.status).toBe(409);
  });

  it("PUT refuses an invalid body (400) and a missing CSRF token (403)", async () => {
    const bad = await call(h, op, "PUT", "/api/services/wiki", { purpose: 7, expectedVersion: 2 });
    expect(bad.status).toBe(400);
    const noCsrf = await call(
      h,
      op,
      "PUT",
      "/api/services/wiki",
      { ...fields, expectedVersion: 2 },
      false,
    );
    expect(noCsrf.status).toBe(403);
  });

  it("GET /api/coverage answers the matrix and audits the read", async () => {
    const res = await call(h, op, "GET", "/api/coverage");
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      columns: string[];
      rows: { service: string; gaps: number }[];
    };
    expect(body.rows.map((r) => r.service)).toEqual(
      expect.arrayContaining(["shop", "proxy", "scratch", "wiki"]),
    );
    expect(body.columns).toEqual(expect.arrayContaining(["documented", "image-pinned"]));
    expect((await lastAudit("coverage.get"))?.outcome).toBe("succeeded");
  });
});

describe("catalog routes with no catalog configured", () => {
  let h: Harness;
  let op: Operator;
  beforeAll(async () => {
    h = await startHarness();
    op = await operatorOf(h);
  });
  afterAll(async () => {
    await h.close();
  });

  it("the list and the matrix are empty; a read of one is 404; a write is 409 catalog.read_only", async () => {
    const list = await call(h, op, "GET", "/api/services");
    expect(list.status).toBe(200);
    expect(await list.json()).toMatchObject({ entries: [], unreadable: [] });
    const cov = await call(h, op, "GET", "/api/coverage");
    expect(cov.status).toBe(200);
    expect(((await cov.json()) as { rows: unknown[] }).rows).toEqual([]);
    expect((await call(h, op, "GET", "/api/services/shop")).status).toBe(404);
    const put = await call(h, op, "PUT", "/api/services/shop", {
      ...fields,
      expectedVersion: null,
    });
    expect(put.status).toBe(409);
    expect(((await put.json()) as { error: { code: string } }).error.code).toBe(
      "catalog.read_only",
    );
  });

  it("the routes need an operator session", async () => {
    expect((await h.app.request("/api/services")).status).toBe(401);
    expect((await h.app.request("/api/coverage")).status).toBe(401);
  });
});
