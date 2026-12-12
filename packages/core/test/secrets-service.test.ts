import { describe, expect, it } from "vitest";
import {
  type CatalogService,
  createSecretsService,
  isGateError,
  type SecretMeta,
  type SecretRef,
  type SecretSourcePort,
} from "../src/index.js";

const NOW = new Date("2026-12-12T00:00:00Z");
const ago = (days: number) => new Date(NOW.getTime() - days * 86_400_000).toISOString();

const ref = (stack: string, name: string, over: Partial<SecretRef> = {}): SecretRef => ({
  sourceId: "refs",
  host: "docker-example-01",
  stack,
  unit: "web",
  name,
  via: "env",
  inlineValue: false,
  ...over,
});

const meta = (folder: string | null, name: string, revisedDays: number | null): SecretMeta => ({
  sourceId: "mgr",
  name,
  folder,
  createdAt: ago(400),
  revisedAt: revisedDays === null ? null : ago(revisedDays),
});

const source = (
  id: string,
  roles: ("references" | "manager")[],
  listing: { secrets?: SecretMeta[]; references?: SecretRef[] },
  fail = false,
): SecretSourcePort => ({
  describe: () => ({ id, kind: "fake", roles }),
  async list() {
    if (fail) throw new Error("x");
    return { secrets: listing.secrets ?? [], references: listing.references ?? [], issues: [] };
  },
});

const failing = (id: string, roles: ("references" | "manager")[]): SecretSourcePort => ({
  describe: () => ({ id, kind: "fake", roles }),
  async list() {
    const { PortError } = await import("../src/index.js");
    throw new PortError("Unreachable", `${id} unreachable`);
  },
});

const MAPPING = [{ ref: "*/*", entry: "{stack}/{kebab}" }];
const ROTATION = [
  { match: "shop/*", rotateEveryDays: 180, runbook: "https://example.internal/runbook" },
  { match: "blog/*", rotateEveryDays: 90, runbook: null },
];

const make = (sources: SecretSourcePort[], over = {}) =>
  createSecretsService({
    sources,
    mapping: MAPPING,
    rotation: ROTATION,
    clock: () => NOW,
    ...over,
  });

describe("secrets service", () => {
  it("is overdue at or past the rule, due within 14 days, fresh before", async () => {
    const svc = make([
      source("refs", ["references"], {
        references: [
          ref("shop", "DB_PASSWORD"),
          ref("shop", "API_KEY"),
          ref("blog", "SESSION_SECRET"),
        ],
      }),
      source("mgr", ["manager"], {
        secrets: [
          meta("shop", "db-password", 200),
          meta("shop", "api-key", 170),
          meta("blog", "session-secret", 10),
        ],
      }),
    ]);
    const inv = await svc.inventory();
    expect(inv.rows.map((r) => [r.name, r.state, r.ageDays])).toEqual([
      ["db-password", "overdue", 200],
      ["api-key", "due", 170],
      ["session-secret", "fresh", 10],
    ]);
    expect(inv.rows[0]?.rule?.runbook).toBe("https://example.internal/runbook");
    expect(inv.rows[0]?.refs[0]?.name).toBe("DB_PASSWORD");
  });

  it("marks a reference with no managed entry unmanaged and an entry with no rule no-rule", async () => {
    const svc = make([
      source("refs", ["references"], { references: [ref("shop", "CACHE_TOKEN")] }),
      source("mgr", ["manager"], { secrets: [meta("shared", "backup-token", 30)] }),
    ]);
    const inv = await svc.inventory();
    expect(inv.rows.map((r) => [r.name, r.state])).toEqual([
      ["CACHE_TOKEN", "unmanaged"],
      ["backup-token", "no-rule"],
    ]);
  });

  it("joins two references to one entry in one row, and flags inline values by name", async () => {
    const svc = make([
      source("refs", ["references"], {
        references: [
          ref("shop", "DB_PASSWORD"),
          ref("shop", "DB_PASSWORD", { unit: "worker", inlineValue: true }),
        ],
      }),
      source("mgr", ["manager"], { secrets: [meta("shop", "db-password", 1)] }),
    ]);
    const rows = (await svc.inventory()).rows;
    expect(rows).toHaveLength(1);
    expect(rows[0]?.refs).toHaveLength(2);
    expect(rows[0]?.findings).toEqual(["inline-value"]);
  });

  it("shows references only, as unmanaged, when no manager is configured", async () => {
    const svc = make([
      source("refs", ["references"], { references: [ref("shop", "DB_PASSWORD")] }),
    ]);
    expect((await svc.inventory()).rows.map((r) => r.state)).toEqual(["unmanaged"]);
  });

  it("marks unmatched rows unknown when a manager cannot be read, and names the source", async () => {
    const svc = make([
      source("refs", ["references"], { references: [ref("shop", "DB_PASSWORD")] }),
      failing("mgr", ["manager"]),
    ]);
    const inv = await svc.inventory();
    expect(inv.rows.map((r) => r.state)).toEqual(["unknown"]);
    expect(inv.sources.find((s) => s.id === "mgr")).toMatchObject({ reachable: false });
  });

  it("is unknown when an entry has no times", async () => {
    const svc = make([
      source("mgr", ["manager"], {
        secrets: [{ ...meta("shop", "x", null), createdAt: null }],
      }),
    ]);
    expect((await svc.inventory()).rows[0]?.state).toBe("unknown");
  });

  it("truncates a long name to 40 characters", async () => {
    const long = "n".repeat(80);
    const svc = make([source("mgr", ["manager"], { secrets: [meta("shop", long, 1)] })]);
    expect((await svc.inventory()).rows[0]?.name).toHaveLength(40);
  });

  it("caches reads for the ttl", async () => {
    let calls = 0;
    const counting: SecretSourcePort = {
      describe: () => ({ id: "mgr", kind: "fake", roles: ["manager"] }),
      async list() {
        calls += 1;
        return { secrets: [], references: [], issues: [] };
      },
    };
    let now = NOW.getTime();
    const svc = createSecretsService({
      sources: [counting],
      clock: () => new Date(now),
      ttlMs: 1000,
    });
    await svc.inventory();
    await svc.inventory();
    expect(calls).toBe(1);
    now += 2000;
    await svc.inventory();
    expect(calls).toBe(2);
  });

  it("filters by stack key or catalog service, and refuses an unknown entity", async () => {
    const catalog = {
      get: async (name: string) =>
        name === "shop-web" ? ({ placement: { stack: "docker-example-01/shop" } } as never) : null,
    } as Pick<CatalogService, "get">;
    const svc = make(
      [
        source("refs", ["references"], {
          references: [ref("shop", "DB_PASSWORD"), ref("blog", "SESSION_SECRET")],
        }),
        source("mgr", ["manager"], { secrets: [] }),
      ],
      { catalog: () => catalog },
    );
    expect((await svc.forEntity("docker-example-01/shop")).rows.map((r) => r.name)).toEqual([
      "DB_PASSWORD",
    ]);
    expect((await svc.forEntity("shop-web")).rows.map((r) => r.name)).toEqual(["DB_PASSWORD"]);
    const err = await svc.forEntity("nope").then(
      () => null,
      (e: unknown) => e,
    );
    expect(isGateError(err) && err.code).toBe("secrets.bad_entity");
  });

  it("rejects duplicate source ids", () => {
    expect(() => make([source("a", ["manager"], {}), source("a", ["references"], {})])).toThrow(
      /duplicate/,
    );
  });
});
