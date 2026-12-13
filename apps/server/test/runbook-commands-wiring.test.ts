// Spec 119 D4: the ssh host-command port reads its targets from host access, per call, and only a
// host with a runbook account is one. The read, patch and drill accounts never make a target.
import { randomBytes } from "node:crypto";
import type { HostAccessFields } from "@infra-plane/contracts";
import { createMemoryStore } from "@infra-plane/store-memory";
import { describe, expect, it } from "vitest";
import { type Env, loadConfig } from "../src/config.js";
import { buildHostCommand, buildHostPorts } from "../src/host-wiring.js";

const base: Env = {
  IP_PUBLIC_URL: "http://localhost:8080",
  IP_DATABASE_URL: "postgres://ip:ip-db-pass@db.example.internal/ip",
  IP_SESSION_SECRET: "s3cr3t-value-that-is-long-enough-123456",
  IP_OIDC_ISSUER: "https://id.example.internal",
  IP_OIDC_CLIENT_ID: "infra-plane",
  IP_OIDC_CLIENT_SECRET: "client-secret-value",
  IP_OIDC_OPERATOR_GROUP: "ops",
  IP_HYPERVISOR: "fake",
  IP_HYGIENE: "ssh",
  IP_RUNBOOK_COMMANDS: "ssh",
};
const clock = () => new Date("2026-12-12T12:00:00.000Z");
const operator = { kind: "operator", subject: "op-1", issuer: "https://idp.test" } as const;
const KEY = [
  ["-----BEGIN", "OPENSSH PRIVATE KEY-----"].join(" "),
  randomBytes(24).toString("base64"),
  ["-----END", "OPENSSH PRIVATE KEY-----"].join(" "),
].join("\n");
const LINE = `vm-5.example.internal ssh-ed25519 ${"D".repeat(43)}`;
const host: HostAccessFields = {
  address: "vm-5.example.internal",
  hygiene: { user: "ip-hygiene", keyRef: { kind: "env", name: "IP_KEY_HYGIENE" } },
  knownHosts: [LINE],
};

const setup = (env: Env) => {
  const config = loadConfig(base);
  const ports = buildHostPorts(config, { clock, store: createMemoryStore(), env });
  if (!ports) throw new Error("expected ports");
  const command = buildHostCommand(config, { clock, hostAccess: ports.hostAccess });
  if (!command) throw new Error("expected a host-command port");
  return { ports, command };
};

describe("the ssh host-command port over host access", () => {
  it("lists a host only once it has a runbook account, and follows the app's changes", async () => {
    const { ports, command } = setup({ IP_KEY_HYGIENE: KEY, IP_KEY_RUNBOOK: KEY });
    await command.refresh?.();
    expect(command.targets()).toEqual([]);
    // A hygiene-only host (and one with patch and drill accounts) is not a command target.
    await ports.hostAccess.set(
      operator,
      "vm:9005",
      {
        ...host,
        patch: { user: "ip-patch", keyRef: { kind: "env", name: "IP_KEY_HYGIENE" } },
        drill: { user: "ip-drill", keyRef: { kind: "env", name: "IP_KEY_HYGIENE" } },
      },
      null,
    );
    await command.refresh?.();
    expect(command.targets()).toEqual([]);
    await ports.hostAccess.set(
      operator,
      "vm:9005",
      {
        ...host,
        runbook: { user: "ip-runbook", keyRef: { kind: "env", name: "IP_KEY_RUNBOOK" } },
      },
      1,
    );
    await command.refresh?.();
    expect(command.targets()).toEqual([{ entity: "vm:9005", account: "ip-runbook" }]);
    await ports.hostAccess.disable(operator, "vm:9005");
    await command.refresh?.();
    expect(command.targets()).toEqual([]);
  });

  it("a missing runbook key fails that host as unauthorized before any connection, naming no value", async () => {
    const { ports, command } = setup({ IP_KEY_HYGIENE: KEY });
    await ports.hostAccess.set(
      operator,
      "vm:9005",
      {
        ...host,
        runbook: { user: "ip-runbook", keyRef: { kind: "env", name: "IP_KEY_RUNBOOK" } },
      },
      null,
    );
    // key-not-available hosts are not "enabled and complete" targets until the key exists, but the
    // service still lists them as ok-or-named; the port must refuse by word, not connect.
    await command.refresh?.();
    const err = await command
      .run({ entity: "vm:9005" }, { command: "id", timeoutMs: 1000 }, new Date(Date.now() + 5000))
      .then(
        () => null,
        (e: unknown) => e as Error,
      );
    expect(err).toMatchObject({ word: "unauthorized" });
    expect(String(err?.message)).not.toContain(KEY.slice(40, 60));
  });
});
