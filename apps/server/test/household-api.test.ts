// Spec 133 SC1 to SC5 over HTTP, on the real Cedar engine: a household person, a viewer and the
// owner; the demo catalog (shop, proxy and dns are marked) over the demo health and the fake runtime.

import { createFileCatalog, demoCatalogEntries } from "@infra-plane/catalog-file";
import { householdStatusSchema, statusNoteSchema } from "@infra-plane/contracts";
import {
  createCatalogService,
  createHealthService,
  createInventoryService,
  createRuntimeInventoryService,
  type HealthService,
} from "@infra-plane/core";
import { createDemoHealth } from "@infra-plane/health-fake";
import { createFakeHypervisor } from "@infra-plane/hypervisor-fake";
import { createDemoRuntimes } from "@infra-plane/runtime-fake";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

let h: Harness;
const sessions: Record<string, { cookie: string; csrf: string }> = {};

const open = async (user: string): Promise<void> => {
  const cookie = (await signIn(h, `${user}@example.internal`)).cookie ?? "";
  const ctx = await h.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${cookie}` },
  });
  sessions[user] = { cookie, csrf: ((await ctx.json()) as { csrfToken: string }).csrfToken };
};

const as = (user: string, method: string, path: string, json?: unknown) => {
  const s = sessions[user];
  return h.app.request(path, {
    method,
    headers: {
      cookie: `ip_session=${s?.cookie}`,
      origin: ORIGIN,
      "x-csrf-token": s?.csrf ?? "",
      ...(json !== undefined ? { "content-type": "application/json" } : {}),
    },
    ...(json !== undefined ? { body: JSON.stringify(json) } : {}),
  });
};

const codeOf = async (res: Response): Promise<string> =>
  ((await res.json()) as { error: { code: string } }).error.code;

const startWorld = async (configEnv?: Record<string, string>): Promise<Harness> => {
  const clock = () => new Date();
  const hv = createFakeHypervisor();
  const inventory = createInventoryService(hv, { clock });
  await inventory.refreshNow();
  const runtime = createRuntimeInventoryService(
    createDemoRuntimes().map((d) => ({ port: d.runtime, vmid: d.vmid })),
    { clock },
  );
  await runtime.refreshNow();
  const d = createDemoHealth();
  const health: HealthService = createHealthService(
    { checkSources: [{ port: d.checks }], metricsSources: [{ port: d.metrics }] },
    { clock, runtime, vms: inventory },
  );
  await health.refreshNow();
  const catalog = createCatalogService(
    createFileCatalog({ name: "demo", path: null, seed: demoCatalogEntries(), clock }),
    { clock },
  );
  return startHarness({
    hypervisor: hv,
    runtime,
    health,
    catalog,
    ...(configEnv ? { configEnv } : {}),
  });
};

describe("the household status page under the Cedar engine", () => {
  beforeAll(async () => {
    h = await startWorld({ IP_AUTHZ: "cedar" });
    await open("operator");
    for (const [id, role] of [
      ["fake-household", "household"],
      ["fake-viewer", "viewer"],
    ] as const) {
      const res = await as("operator", "POST", "/api/authz/bindings", {
        principal: { kind: "user", id },
        role,
        scope: "all",
      });
      expect(res.status).toBe(201);
    }
    await open("household");
    await open("viewer");
  });
  afterAll(() => h.close());

  it("serves the household person the marked services in plain words, and nothing internal", async () => {
    const res = await as("household", "GET", "/api/household/status");
    expect(res.status).toBe(200);
    const text = await res.text();
    const view = householdStatusSchema.parse(JSON.parse(text));
    expect(view.services.map((s) => s.id)).toEqual(["dns", "shop", "proxy"]);
    // Sorted by the name the household sees: Network names, The family shop, Web gateway.
    expect(view.services.map((s) => s.name)).toEqual([
      "Network names",
      "The family shop",
      "Web gateway",
    ]);
    // The demo health holds a failing container check on the shop, a passing proxy, and nothing on dns.
    expect(Object.fromEntries(view.services.map((s) => [s.id, s.state]))).toEqual({
      dns: "unknown",
      shop: "not-working",
      proxy: "working",
    });
    // The demo's hosts, stacks and VM ids stay out of the answer.
    for (const internal of [
      "docker-example-01",
      "stack:",
      "vm:",
      "9001",
      "demo-checks",
      "scratch",
    ]) {
      expect(text, internal).not.toContain(internal);
    }
    const read = (await h.audits()).filter((a) => a.tool === "household.status").at(-1);
    expect(read).toMatchObject({ outcome: "succeeded", kind: "read" });
  });

  it("lets a viewer and the owner read it too", async () => {
    expect((await as("viewer", "GET", "/api/household/status")).status).toBe(200);
    expect((await as("operator", "GET", "/api/household/status")).status).toBe(200);
  });

  it("says who the household person is: household only, nothing to change", async () => {
    const me = (await (await as("household", "GET", "/api/authz/me")).json()) as {
      settings: boolean;
      canChange: boolean;
      householdOnly: boolean;
    };
    expect(me).toMatchObject({ settings: false, canChange: false, householdOnly: true });
    const owner = (await (await as("operator", "GET", "/api/authz/me")).json()) as {
      householdOnly: boolean;
    };
    expect(owner.householdOnly).toBe(false);
  });

  it("refuses the household person the estate, Inbox, Timeline, plans, audit, catalog and Settings", async () => {
    for (const path of [
      "/api/inventory",
      "/api/inbox",
      "/api/timeline",
      "/api/plans",
      "/api/audit",
      "/api/services",
      "/api/services/shop",
      "/api/health/report",
      "/api/runtime/hosts",
      "/api/incidents/anything",
      "/api/authz",
      "/api/agent-keys",
      "/api/realm",
    ]) {
      const res = await as("household", "GET", path);
      expect(res.status, path).toBe(403);
      expect(await codeOf(res), path).toBe("authz.denied");
    }
    // A chat question and a change are refused too.
    const ask = await as("household", "POST", "/api/qa/ask", { question: "what runs?" });
    expect(ask.status).toBe(403);
  });

  it("does not let the household person set or clear a note", async () => {
    const put = await as("household", "PUT", "/api/services/shop/status-note", { text: "hi" });
    expect(put.status).toBe(403);
    expect(await codeOf(put)).toBe("authz.denied");
    expect((await as("household", "DELETE", "/api/services/shop/status-note")).status).toBe(403);
    expect(
      (await as("viewer", "PUT", "/api/services/shop/status-note", { text: "x" })).status,
    ).toBe(403);
  });

  it("an operator sets a note, the household page shows it as the reason, and clearing removes it", async () => {
    const set = await as("operator", "PUT", "/api/services/shop/status-note", {
      text: "Back after the update tonight.",
    });
    expect(set.status).toBe(200);
    expect(statusNoteSchema.parse(await set.json())).toMatchObject({
      service: "shop",
      text: "Back after the update tonight.",
      expired: false,
    });
    const got = (await (await as("operator", "GET", "/api/services/shop/status-note")).json()) as {
      note: { text: string } | null;
    };
    expect(got.note?.text).toBe("Back after the update tonight.");

    const page = householdStatusSchema.parse(
      await (await as("household", "GET", "/api/household/status")).json(),
    );
    expect(page.services.find((s) => s.id === "shop")?.reason).toEqual({
      kind: "note",
      text: "Back after the update tonight.",
    });

    const cleared = await as("operator", "DELETE", "/api/services/shop/status-note");
    expect(cleared.status).toBe(200);
    const after = householdStatusSchema.parse(
      await (await as("household", "GET", "/api/household/status")).json(),
    );
    expect(after.services.find((s) => s.id === "shop")?.reason).toBeNull();

    const audits = await h.audits();
    const writes = audits.filter((a) => a.tool.startsWith("household.status_note."));
    expect(writes.filter((a) => a.outcome === "succeeded").map((a) => [a.tool, a.kind])).toEqual(
      expect.arrayContaining([
        ["household.status_note.set", "change"],
        ["household.status_note.clear", "change"],
      ]),
    );
  });

  it("refuses a bad note, an expiry in the past and a service that is not in the catalog", async () => {
    for (const body of [
      { text: "x".repeat(281) },
      { text: "" },
      { text: "ok", expiresAt: "2020-01-01T00:00:00.000Z" },
      { text: "ok", extra: 1 },
    ]) {
      const res = await as("operator", "PUT", "/api/services/shop/status-note", body);
      expect(res.status, JSON.stringify(body)).toBe(400);
    }
    const ghost = await as("operator", "PUT", "/api/services/ghost/status-note", { text: "ok" });
    expect(ghost.status).toBe(404);
    expect(await codeOf(ghost)).toBe("catalog.not_found");
  });

  it("cannot bind the household role to an agent key or to part of the estate", async () => {
    const agent = await as("operator", "POST", "/api/authz/bindings", {
      principal: { kind: "agent", id: "some-key" },
      role: "household",
      scope: "all",
    });
    expect(agent.status).toBe(400);
    const scoped = await as("operator", "POST", "/api/authz/bindings", {
      principal: { kind: "user", id: "someone" },
      role: "household",
      scope: ["vm:100"],
    });
    expect(scoped.status).toBe(400);
  });

  it("the catalog edit form carries the household block and keeps it", async () => {
    const entry = (await (await as("operator", "GET", "/api/services/dns")).json()) as {
      household: unknown;
      version: number;
    };
    expect(entry.household).toEqual({ show: true, name: "Network names" });
  });
});

describe("the household status page under the legacy engine", () => {
  beforeAll(async () => {
    h = await startWorld();
    await open("operator");
  });
  afterAll(() => h.close());

  it("serves an operator, and has no household members", async () => {
    const res = await as("operator", "GET", "/api/household/status");
    expect(res.status).toBe(200);
    expect(householdStatusSchema.parse(await res.json()).services).toHaveLength(3);
    const me = (await (await as("operator", "GET", "/api/authz/me")).json()) as {
      householdOnly: boolean;
    };
    expect(me.householdOnly).toBe(false);
    // Legacy admits operators only: the demo household person cannot sign in.
    expect((await signIn(h, "household@example.internal")).status).toBe(403);
  });
});
