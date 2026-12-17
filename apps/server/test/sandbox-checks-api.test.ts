// Spec 181 T006 (SC2, SC5): over HTTP with the fake runner, the fake desired-state source and the
// fake sandbox. A stack deploy plan carries a sandbox-check: passed for valid compose files, failed
// with the excerpt for invalid ones, and still approves. With IP_SANDBOX unset no preview is added.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { planSchema, sandboxesResponseSchema } from "@infra-plane/contracts";
import { createDeployRunners } from "@infra-plane/core";
import { createFakeDeployRunner } from "@infra-plane/deploy-fake";
import { createFakeDesiredState } from "@infra-plane/desired-fake";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

const HOST = "docker-example-01";
const enc = encodeURIComponent;
const GOOD = "services:\n  web:\n    image: registry.example.internal/shop/web:2\n";
const BAD = "services:\n  web:\n    image:\n";

const deploy = () => ({
  runners: createDeployRunners([
    { runner: createFakeDeployRunner({ id: "fake-ok" }), stacks: [`${HOST}/*`] },
  ]),
  desired: [
    createFakeDesiredState({
      id: "repo",
      stacks: [
        { host: HOST, stack: "shop", units: [{ name: "web", image: "x" }] },
        { host: HOST, stack: "blog", units: [{ name: "web", image: "y" }] },
      ],
      revisions: {
        [`${HOST}/shop`]: [
          { revision: "rev-2", files: [{ path: "shop/compose.yaml", content: GOOD }] },
        ],
        [`${HOST}/blog`]: [
          { revision: "b-1", files: [{ path: "blog/compose.yaml", content: BAD }] },
        ],
      },
    }),
  ],
});

const RECIPES = `recipes:
  - id: compose
    applies: { family: stack }
    image: check-tools
    files: declared
    workdir: /work
    argv: [docker, compose, config, -q]
`;

interface Operator {
  readonly cookie: string;
  readonly csrf: string;
}
const operatorOf = async (h: Harness): Promise<Operator> => {
  const cookie = (await signIn(h, "operator@example.internal")).cookie ?? "";
  const ctx = await h.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${cookie}` },
  });
  return { cookie, csrf: ((await ctx.json()) as { csrfToken: string }).csrfToken };
};
const api = (h: Harness, op: Operator, method: string, path: string, body?: unknown) =>
  h.app.request(path, {
    method,
    headers: {
      cookie: `ip_session=${op.cookie}`,
      origin: ORIGIN,
      "x-csrf-token": op.csrf,
      "content-type": "application/json",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const plan = async (h: Harness, op: Operator, stack: string) =>
  planSchema.parse(
    await (
      await api(h, op, "POST", "/api/plans", { action: "stack.deploy", host: HOST, stack })
    ).json(),
  );

describe("sandbox checks with IP_SANDBOX=fake", () => {
  let h: Harness;
  let op: Operator;
  beforeAll(async () => {
    const file = join(mkdtempSync(join(tmpdir(), "sbx-")), "checks.yaml");
    writeFileSync(file, RECIPES);
    h = await startHarness({
      deploy: deploy(),
      configEnv: { IP_SANDBOX: "fake", IP_SANDBOX_CHECKS_FILE: file },
    });
    op = await operatorOf(h);
  });
  afterAll(async () => {
    await h.close();
  });

  it("shows passed for valid files", async () => {
    const p = await plan(h, op, "shop");
    const ev = p.previews?.find((x) => x.kind === "sandbox-check")?.sandbox;
    expect(ev).toMatchObject({ recipe: "compose", passed: true, exitCode: 0, sandboxKind: "fake" });
  });

  it("shows failed with the excerpt for invalid files, and the plan still approves", async () => {
    const p = await plan(h, op, "blog");
    const ev = p.previews?.find((x) => x.kind === "sandbox-check")?.sandbox;
    expect(ev).toMatchObject({ passed: false, exitCode: 1 });
    expect(ev?.excerpt).toContain("services.web.image");
    const approved = await api(h, op, "POST", `/api/plans/${enc(p.id)}/approve`, {
      planVersion: p.version,
    });
    expect(approved.status).toBe(200);
  });

  it("lists the sandboxes (closed after each check), audits open, exec and close", async () => {
    const res = sandboxesResponseSchema.parse(
      await (await api(h, op, "GET", "/api/sandboxes")).json(),
    );
    expect(res).toMatchObject({ configured: true, adapter: "fake", openCount: 0, recipes: 1 });
    expect(res.sandboxes.length).toBeGreaterThanOrEqual(2);
    expect(res.sandboxes.every((s) => s.closedAt !== null && s.closeReason === "closed")).toBe(
      true,
    );
    const tools = (await h.audits()).map((e) => e.tool);
    expect(tools).toEqual(
      expect.arrayContaining(["sandbox.open", "sandbox.exec", "sandbox.close"]),
    );
  });

  it("refuses to close a sandbox it does not know", async () => {
    const r = await api(
      h,
      op,
      "POST",
      `/api/sandboxes/${enc("urn:infra-plane:sandbox:nope")}/close`,
    );
    expect(r.status).toBe(404);
    expect(((await r.json()) as { error: { code: string } }).error.code).toBe("sandbox.not_found");
  });
});

describe("sandbox unset", () => {
  let h: Harness;
  let op: Operator;
  beforeAll(async () => {
    h = await startHarness({ deploy: deploy() });
    op = await operatorOf(h);
  });
  afterAll(async () => {
    await h.close();
  });

  it("adds no preview and the list says it is not configured", async () => {
    const p = await plan(h, op, "shop");
    expect(p.previews?.some((x) => x.kind === "sandbox-check")).toBe(false);
    const res = sandboxesResponseSchema.parse(
      await (await api(h, op, "GET", "/api/sandboxes")).json(),
    );
    expect(res).toMatchObject({ configured: false, sandboxes: [] });
    const close = await api(h, op, "POST", "/api/sandboxes/x/close");
    expect(((await close.json()) as { error: { code: string } }).error.code).toBe(
      "sandbox.not_configured",
    );
  });
});
