// Spec 181 T006: the node runner of the Proxmox LXC adapter. Each argv element is quoted for the
// remote shell, stdin and the cap are handed to the SSH exec, and no host is contacted.
import type { HostAccessService } from "@infra-plane/core";
import type { ExecRequest } from "@infra-plane/host-ssh";
import { describe, expect, it } from "vitest";
import { createSandboxHostRunner, shellQuote } from "../src/sandbox-host-runner.js";

const KEY = "-----BEGIN OPENSSH PRIVATE KEY-----\nabc\n-----END OPENSSH PRIVATE KEY-----";

const access = (withDrill: boolean): HostAccessService =>
  ({
    targets: async () => [
      {
        entity: "pve-demo",
        address: "192.0.2.5",
        port: 22,
        knownHosts: ["pve-demo ssh-ed25519 AAAA"],
        knownHostsPath: null,
        hygiene: { user: "ro", keyRef: { kind: "env", name: "K" }, sudo: false },
        patch: null,
        drill: withDrill ? { user: "sbx", keyRef: { kind: "env", name: "K" } } : null,
        runbook: null,
      },
    ],
    readKey: () => KEY,
  }) as unknown as HostAccessService;

describe("sandbox host runner", () => {
  it("quotes every element so none can add a word or a command", () => {
    expect(shellQuote("a b; rm -rf /")).toBe("'a b; rm -rf /'");
    expect(shellQuote("it's")).toBe(`'it'\\''s'`);
  });

  it("runs the argv as quoted words as the drill account, with stdin and the output cap", async () => {
    const seen: ExecRequest[] = [];
    const runner = createSandboxHostRunner({
      host: "pve-demo",
      hostAccess: access(true),
      exec: async (req) => {
        seen.push(req);
        return { stdout: "ok", stderr: "", code: 0 };
      },
    });
    const r = await runner.run(["pct", "exec", "9000", "--", "echo", "a b; $(x)"], {
      stdin: "data",
      timeoutSec: 10,
      maxOutputBytes: 1000,
    });
    expect(r).toMatchObject({ exitCode: 0, stdout: "ok", timedOut: false });
    expect(seen[0]).toMatchObject({
      user: "sbx",
      command: "'pct' 'exec' '9000' '--' 'echo' 'a b; $(x)'",
      stdin: "data",
      capOutputBytes: 1000,
    });
  });

  it("refuses a host with no drill account, naming the doc page", async () => {
    const runner = createSandboxHostRunner({
      host: "pve-demo",
      hostAccess: access(false),
      exec: async () => ({ stdout: "", stderr: "", code: 0 }),
    });
    await expect(runner.run(["true"], { timeoutSec: 5, maxOutputBytes: 10 })).rejects.toThrow(
      /docs\/sandbox\/proxmox-lxc\.md/,
    );
  });
});
