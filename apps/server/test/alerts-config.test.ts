// Spec 059 T015: IP_ALERTS_FILE and IP_ALERTS=fake, and their wiring into the alert and detector
// services. The file is read through the injected reader; no notifier or sender is contacted.
import { createInventoryService } from "@infra-plane/core";
import { createFakeHypervisor } from "@infra-plane/hypervisor-fake";
import { createMemoryStore } from "@infra-plane/store-memory";
import { describe, expect, it } from "vitest";
import { buildMonitoring, DEMO_HEARTBEAT, DEMO_LEARNED } from "../src/alerts-wiring.js";
import { buildBackupService } from "../src/backups-wiring.js";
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

const FILE = "/etc/infra-plane/alerts.yaml";
const YAML_TEXT = `
defaults: { groupWindow: 5m, staleAfter: 2h }
senders:
  - { name: uptime, format: generic, tokenEnv: IP_TEST_ALERT_TOKEN }
notifiers:
  - { name: phone, kind: gotify, url: "https://gotify.example.internal", tokenEnv: IP_TEST_GOTIFY_TOKEN }
routes:
  - { name: default, match: {}, notifiers: [phone] }
detectors:
  - { name: cron-sync, kind: heartbeat, entity: "stack:example/sync", every: 1h, token: uptime }
`;
const creds: Env = {
  IP_TEST_ALERT_TOKEN: "sender-token-value-1",
  IP_TEST_GOTIFY_TOKEN: "gotify-token-value-1",
};
const withFile = (text: string, env: Env = creds) =>
  loadConfig({ ...base, IP_ALERTS_FILE: FILE, ...env }, () => text);
const problemsOf = (text: string, env: Env = creds): string => {
  try {
    withFile(text, env);
  } catch (err) {
    if (err instanceof ConfigError) return err.problems.join("\n");
    throw err;
  }
  throw new Error("expected ConfigError");
};

describe("alerts configuration", () => {
  it("is absent when nothing is set", () => {
    expect(loadConfig(base).alerts).toBeNull();
  });

  it("reads a YAML file", () => {
    const c = withFile(YAML_TEXT);
    expect(c.alerts?.source).toBe("file");
    if (c.alerts?.source === "file") {
      expect(c.alerts.config.senders.map((s) => s.name)).toEqual(["uptime"]);
      expect(c.alerts.config.detectors).toHaveLength(1);
    }
  });

  it("reads the same file as JSON", () => {
    const json = JSON.stringify({
      senders: [{ name: "uptime", format: "generic", tokenEnv: "IP_TEST_ALERT_TOKEN" }],
    });
    expect(withFile(json).alerts?.source).toBe("file");
  });

  it("refuses an unset token variable by its name only", () => {
    const p = problemsOf(YAML_TEXT, { IP_TEST_GOTIFY_TOKEN: "x" });
    expect(p).toContain("IP_TEST_ALERT_TOKEN is not set");
    expect(p).not.toContain("gotify-token");
  });

  it("names the entry and the rule for a schema problem", () => {
    const p = problemsOf("senders: [{ name: a, format: nope, tokenEnv: X }]");
    expect(p).toContain("IP_ALERTS_FILE");
    expect(p).toContain("senders.0.format");
  });

  it("refuses a file that is not YAML or JSON, and fake notifiers in a file", () => {
    expect(problemsOf("a: [unclosed")).toContain("is not valid YAML or JSON");
    const fake = "notifiers: [{ name: f, kind: fake }]";
    expect(problemsOf(fake)).toContain("only for the demo");
  });

  it("refuses IP_ALERTS together with the file, and the demo in production", () => {
    expect(() => loadConfig({ ...base, IP_ALERTS: "fake", IP_ALERTS_FILE: FILE })).toThrow(
      ConfigError,
    );
    expect(() => loadConfig({ ...base, IP_ALERTS: "fake", NODE_ENV: "production" })).toThrow(
      /not allowed when NODE_ENV=production/,
    );
  });
});

describe("alerts wiring", () => {
  const monitoringFor = async (env: Env, read?: (p: string) => string) => {
    const config = loadConfig({ ...base, ...env }, read);
    const store = createMemoryStore();
    const hv = createFakeHypervisor();
    const inventory = createInventoryService(hv, { clock: () => new Date() });
    await inventory.refreshNow();
    const backups = buildBackupService({
      config,
      store,
      hypervisor: hv,
      inventory,
      clock: () => new Date(),
    });
    return buildMonitoring(config, {
      clock: () => new Date(),
      store,
      backups,
      vms: inventory,
      env: { ...creds },
    });
  };

  it("builds nothing without configuration", async () => {
    const m = await monitoringFor({});
    expect(m.alerts).toBeNull();
    expect(m.detectors).toBeNull();
    expect(m.health).toBeNull();
  });

  it("builds the demo: one detector of each kind, a fake notifier, and joins health", async () => {
    const m = await monitoringFor({ IP_ALERTS: "fake" });
    expect(m.alerts).not.toBeNull();
    expect(m.detectors?.views().map((d) => d.kind)).toEqual([
      "heartbeat",
      "activity",
      "learned",
      "freshness",
    ]);
    expect(m.fakeNotifiers.map((n) => n.name)).toEqual(["demo-push", "demo-expiry-push"]);
    expect(m.health?.service.report().checks).toBeDefined();
    const settings = await m.alerts?.settings();
    expect(settings?.senders.map((s) => s.name)).toEqual(["demo"]);
    expect(m.alerts?.authenticate("demo", "demo-token")).toBe(true);
    expect(m.alerts?.authenticate("demo", "other")).toBe(false);
  });

  it("lapses the demo heartbeat so its detector is down", async () => {
    const m = await monitoringFor({ IP_ALERTS: "fake" });
    await m.health?.service.refreshNow();
    await m.lapseHeartbeat?.(DEMO_HEARTBEAT);
    const check = m.health?.service
      .report()
      .checks.find((c) => c.id === `detectors:${DEMO_HEARTBEAT}`);
    expect(check?.state).toBe("down");
    expect(m.fakeNotifiers[0]?.sent.length).toBe(1);
  });

  it("serves the demo's learned detector from the fake history, and a control call drops it (spec 130)", async () => {
    const m = await monitoringFor({ IP_ALERTS: "fake" });
    await m.health?.service.refreshNow();
    const learned = () => m.detectors?.views().find((d) => d.name === DEMO_LEARNED);
    expect(learned()).toMatchObject({ state: "up", historySource: "demo-history" });
    expect(m.dropHistory).not.toBeNull();
    await m.dropHistory?.("vm:9002", true);
    expect(learned()).toMatchObject({ state: "down" });
    expect(learned()?.reason).toMatch(/^Activity \d+% of usual for \w{3} \d\d:00-\d\d:00/);
    const check = m.health?.service
      .report()
      .checks.find((c) => c.id === `detectors:${DEMO_LEARNED}`);
    expect(check?.state).toBe("down");
    // Inbox only: the demo's route matches vm: entities, and still no push is made.
    expect(m.fakeNotifiers.every((n) => n.sent.length === 0)).toBe(true);
    await m.dropHistory?.("vm:9002", false);
    expect(learned()?.state).toBe("up");
  });

  it("builds the file's senders and detectors", async () => {
    const m = await monitoringFor({ IP_ALERTS_FILE: FILE, ...creds }, () => YAML_TEXT);
    expect(m.detectors?.views().map((d) => d.name)).toEqual(["cron-sync"]);
    expect(m.alerts?.authenticate("uptime", "sender-token-value-1")).toBe(true);
    expect(m.lapseHeartbeat).toBeNull();
  });
});
