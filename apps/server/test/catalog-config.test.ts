// Spec 046 T009: catalog configuration (IP_CATALOG, IP_CATALOG_FILE) and its wiring into the
// catalog service, the coverage service and the operations. No Akashic is ever contacted: the
// Akashic path runs over a stub client.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRuntimeInventoryService } from "@infra-plane/core";
import { createDemoRuntimes } from "@infra-plane/runtime-fake";
import type { AkashicClient } from "@infra-plane/source-akashic";
import { ToolFailure } from "@infra-plane/source-akashic";
import { describe, expect, it } from "vitest";
import { buildCatalog } from "../src/catalog-wiring.js";
import { ConfigError, type Env, loadConfig } from "../src/config.js";

const base: Env = {
  IP_PUBLIC_URL: "http://localhost:8080",
  IP_DATABASE_URL: "postgres://ip:ip-db-pass@db.example.internal/ip",
  IP_SESSION_SECRET: "s3cr3t-value-that-is-long-enough-123456",
  IP_OIDC_ISSUER: "https://id.example.internal",
  IP_OIDC_CLIENT_ID: "infra-plane",
  IP_OIDC_CLIENT_SECRET: "client-secret-value",
  IP_OIDC_OPERATOR_GROUP: "ops",
  IP_HYPERVISOR: "fake",
};
const clock = () => new Date();

const problems = (env: Env): string => {
  try {
    loadConfig({ ...base, ...env });
  } catch (err) {
    if (err instanceof ConfigError) return err.problems.join("\n");
    throw err;
  }
  throw new Error("expected ConfigError");
};

describe("catalog configuration", () => {
  it("is absent when nothing is set", () => {
    expect(loadConfig(base).catalog).toBeNull();
  });

  it("IP_CATALOG=fake selects the demo catalog; production and a file are refused", () => {
    expect(loadConfig({ ...base, IP_CATALOG: "fake" }).catalog).toEqual({ source: "fake" });
    expect(problems({ IP_CATALOG: "fake", NODE_ENV: "production" })).toContain(
      "IP_CATALOG: fake is not allowed when NODE_ENV=production",
    );
    expect(problems({ IP_CATALOG: "fake", IP_CATALOG_FILE: "/x/catalog.json" })).toContain(
      "IP_CATALOG_FILE",
    );
  });

  it("IP_CATALOG_FILE alone selects the file; IP_CATALOG=file needs it", () => {
    expect(
      loadConfig({ ...base, IP_CATALOG_FILE: "/etc/infra-plane/catalog.json" }).catalog,
    ).toEqual({ source: "file", file: "/etc/infra-plane/catalog.json" });
    expect(problems({ IP_CATALOG: "file" })).toContain(
      "IP_CATALOG_FILE: is required when IP_CATALOG=file",
    );
  });

  it("IP_CATALOG=akashic needs the Akashic settings and refuses a file", () => {
    const msg = problems({ IP_CATALOG: "akashic" });
    expect(msg).toContain("IP_CATALOG: akashic needs the Akashic connection");
    expect(msg).toContain("IP_AKASHIC_URL");
    expect(
      loadConfig({
        ...base,
        IP_CATALOG: "akashic",
        IP_AKASHIC_URL: "https://akashic.example.internal/mcp",
      }).catalog,
    ).toEqual({ source: "akashic" });
    expect(
      problems({
        IP_CATALOG: "akashic",
        IP_AKASHIC_URL: "https://akashic.example.internal/mcp",
        IP_CATALOG_FILE: "/x",
      }),
    ).toContain("IP_CATALOG_FILE: not allowed with IP_CATALOG=akashic");
  });

  it("refuses an unknown kind", () => {
    expect(() => loadConfig({ ...base, IP_CATALOG: "wiki" })).toThrow(/must be "akashic"/);
  });
});

describe("catalog wiring", () => {
  it("builds nothing when no catalog is configured", () => {
    expect(buildCatalog(loadConfig(base), { clock })).toBeNull();
  });

  it("the fake catalog serves the demo services and a coverage matrix over the fake runtime", async () => {
    const config = loadConfig({ ...base, IP_CATALOG: "fake" });
    const demo = createDemoRuntimes();
    const runtime = createRuntimeInventoryService(
      demo.map((d) => ({ port: d.runtime, vmid: d.vmid })),
      { clock },
    );
    await runtime.refreshNow();
    const built = buildCatalog(config, { clock, runtime });
    expect(built).not.toBeNull();
    const list = await built?.catalog.list();
    expect(list?.entries.map((e) => e.name).sort()).toEqual(["dns", "proxy", "scratch", "shop"]);
    const cov = await built?.coverage.get();
    expect(cov?.rows.map((r) => r.service).sort()).toEqual(["dns", "proxy", "scratch", "shop"]);
    const cols = cov?.columns ?? [];
    expect(cols).toContain("image-pinned");
    // No health service: the Monitored column is absent.
    expect(cols).not.toContain("monitored");
    expect(built?.catalog.writable()).toBe(true);
  });

  it("the file catalog reads and writes the named file", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ip-catalog-"));
    const file = join(dir, "catalog.json");
    const built = buildCatalog(loadConfig({ ...base, IP_CATALOG_FILE: file }), { clock });
    expect((await built?.catalog.list())?.entries).toEqual([]);
    const saved = await built?.catalog.put(
      { kind: "operator", subject: "op-1", issuer: "https://id.example.internal" },
      {
        name: "wiki",
        displayName: null,
        purpose: "Team wiki.",
        placement: null,
        docs: [],
        backup: null,
        notes: "",
      },
      null,
    );
    expect(saved?.version).toBe(1);
    const again = buildCatalog(loadConfig({ ...base, IP_CATALOG_FILE: file }), { clock });
    expect((await again?.catalog.list())?.entries.map((e) => e.name)).toEqual(["wiki"]);
  });

  describe("akashic", () => {
    const config = loadConfig({
      ...base,
      IP_CATALOG: "akashic",
      IP_AKASHIC_URL: "https://akashic.example.internal/mcp",
    });
    const record = (name: string, docs: { title: string; ref: string }[]) =>
      JSON.stringify({
        name,
        displayName: null,
        purpose: "p",
        placement: null,
        docs,
        backup: null,
        notes: "",
        version: 1,
        updatedAt: "2026-01-01T00:00:00.000Z",
        updatedBy: null,
        sourceId: null,
      });
    const stub = (calls: string[]): AkashicClient => ({
      call: async (name, args) => {
        calls.push(`${name}:${String(args.id ?? args.tag ?? "")}`);
        if (name === "get_knowledge_by_tag")
          return { entries: [{ id: "e1", tags: ["infra-plane-catalog"] }] };
        if (name === "get_knowledge" && args.id === "e1") {
          return {
            id: "e1",
            tags: ["infra-plane-catalog", "infra-plane-service:wiki"],
            body: `Team wiki.\n\n\`\`\`infra-plane-service\n${record("wiki", [
              { title: "Runbook", ref: "akashic:doc-1" },
            ])}\n\`\`\`\n`,
          };
        }
        if (name === "get_knowledge" && args.id === "doc-1") return { id: "doc-1", body: "x" };
        throw new ToolFailure("not found");
      },
    });

    it("an akashic doc ref resolves only when get_knowledge finds it, cached per catalog read", async () => {
      const calls: string[] = [];
      const built = buildCatalog(config, { clock, akashicClient: stub(calls) });
      const row = (await built?.coverage.get())?.rows[0];
      expect(row?.service).toBe("wiki");
      expect(row?.cells.find((c) => c.column === "documented")?.state).toBe("covered");
      await built?.coverage.get();
      expect(calls.filter((c) => c === "get_knowledge:doc-1")).toHaveLength(1);
    });

    it("an akashic doc ref Akashic cannot find is a gap", async () => {
      const client = stub([]);
      const missing: AkashicClient = {
        call: async (name, args, d) => {
          if (name === "get_knowledge" && args.id === "doc-1") throw new ToolFailure("not found");
          return client.call(name, args, d);
        },
      };
      const built = buildCatalog(config, { clock, akashicClient: missing });
      const cell = (await built?.coverage.get())?.rows[0]?.cells.find(
        (c) => c.column === "documented",
      );
      expect(cell?.state).toBe("gap");
    });
  });
});
