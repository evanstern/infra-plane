// Spec 181 T006: a proxy route plan carries a sandbox-check on the rendered route files; a DNS plan
// does not; with no recipe or no sandbox nothing is added.
import { describe, expect, it } from "vitest";
import { createAuditService } from "../src/app/audit-service.js";
import { createNetworkService } from "../src/app/network/service.js";
import { createSandboxChecks } from "../src/app/sandbox/checks.js";
import { createSandboxService } from "../src/app/sandbox/service.js";
import { makeHarness, opCaller } from "./support/harness.js";
import { createMiniStore } from "./support/mini-store.js";
import { stubDns, stubProxy } from "./support/stub-network.js";
import { createStubSandbox } from "./support/stub-sandbox.js";

const DECL = `
routes:
  - { name: wiki, proxy: edge, hosts: [wiki.example.internal], target: "http://192.0.2.21:3000" }
records:
  - { name: wiki.example.internal, dns: lan, type: A, value: 192.0.2.30 }
`;

const setup = (withSandbox: boolean) => {
  const clock = () => new Date("2026-12-17T10:00:00.000Z");
  const store = createMiniStore();
  const port = createStubSandbox();
  port.onExec = (argv, files) =>
    argv[0] === "yaml-check" && ![...files.keys()].some((p) => p.startsWith("/work/"))
      ? { exitCode: 2 }
      : undefined;
  const service = createSandboxService({
    port,
    store,
    audit: createAuditService(store, clock, { readWindowSec: 0 }),
    guard: {
      check: async () => ({ decision: "pass", reasons: [], spans: [], adapter: "t", ms: 0 }),
    },
    maxOpen: 2,
    defaults: { cpu: 1, memoryMb: 512, diskMb: 2048, idleSec: 600 },
    execTimeoutSec: 60,
    clock,
  });
  const checks = createSandboxChecks({
    service,
    execTimeoutSec: 60,
    clock,
    recipes: [
      {
        id: "traefik",
        applies: { family: "proxy" },
        image: "check-tools",
        files: "rendered",
        workdir: "/work",
        argv: ["yaml-check", "."],
      },
    ],
  });
  const net = createNetworkService({
    store: createMiniStore(),
    clock,
    proxies: [{ port: stubProxy("edge", {}), service: "traefik" }],
    dns: [{ port: stubDns("lan"), service: "pihole" }],
    declarations: async () => ({ text: DECL, file: "network.yml", revision: "r1" }),
    resolver: { placementHost: async () => "docker-example-01", addressOf: () => "192.0.2.20" },
  });
  const h = makeHarness({
    network: { network: net, ...(withSandbox ? { sandbox: checks } : {}) },
  });
  return { h, port };
};

describe("sandbox check on a network plan", () => {
  it("adds a sandbox-check to a route plan, after the route diff", async () => {
    const { h, port } = setup(true);
    const p = await h.gate.planChange(opCaller, {
      action: "route.sync",
      params: { proxy: "edge" },
    });
    expect(p.previews?.map((x) => x.kind)).toEqual(["route-diff", "sandbox-check"]);
    expect(p.previews?.[1]?.sandbox).toMatchObject({ recipe: "traefik", passed: true });
    expect([...port.files.keys()].some((k) => k.startsWith("sb-1:/work/"))).toBe(true);
  });

  it("adds nothing to a DNS plan, nor without a sandbox", async () => {
    const a = setup(true);
    const dns = await a.h.gate.planChange(opCaller, { action: "dns.sync", params: { dns: "lan" } });
    expect(dns.previews?.map((x) => x.kind)).toEqual(["record-table"]);
    const b = setup(false);
    const p = await b.h.gate.planChange(opCaller, {
      action: "route.sync",
      params: { proxy: "edge" },
    });
    expect(p.previews?.map((x) => x.kind)).toEqual(["route-diff"]);
    expect(b.port.execs).toEqual([]);
  });
});
