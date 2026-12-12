// Spec 064 T001: the SSH adapters read their targets through a provider. A change applies on the
// next call, inline known-hosts lines work beside a path, the key is resolved per call so a missing
// variable fails only its host with "key not available: <name>", and the old array form still works.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { HostActionsError, HostFactsError, HostKeyNotAvailableError } from "@infra-plane/core";
import { describe, expect, it } from "vitest";
import {
  createSshHostActions,
  createSshHostFacts,
  type ExecRequest,
  type SshExec,
  type SshPatchTargetConfig,
  type SshTargetConfig,
} from "../src/index.js";

const dir = join(dirname(fileURLToPath(import.meta.url)), "fixtures");
const fixture = (name: string) => readFileSync(join(dir, name), "utf8");
const NOW = new Date("2026-12-12T10:00:00.000Z");
const later = () => new Date(NOW.getTime() + 60_000);
const LINE = `host-a.example.internal ssh-ed25519 ${"A".repeat(40)}`;

const reader = (over: Partial<SshTargetConfig> = {}): SshTargetConfig => ({
  entity: "vm:9001",
  address: "host-a.example.internal",
  port: 22,
  user: "svc-hygiene",
  privateKey: "key-text",
  knownHosts: [LINE],
  sudo: false,
  ...over,
});
const patcher = (over: Partial<SshPatchTargetConfig> = {}): SshPatchTargetConfig => ({
  entity: "vm:9001",
  address: "host-a.example.internal",
  port: 22,
  user: "svc-patch",
  privateKey: "key-text",
  knownHosts: [LINE],
  ...over,
});

const collectOk: SshExec = async () => ({
  stdout: fixture("apt-nosudo.txt"),
  stderr: "",
  code: 0,
});
const patchOk: SshExec = async () => ({ stdout: fixture("patch-apt-ok.txt"), stderr: "", code: 0 });

describe("facts adapter over a provider", () => {
  it("reads the targets at each call: an added host is collectable at once, with no rebuild", async () => {
    let list: SshTargetConfig[] = [reader()];
    const port = createSshHostFacts({
      targets: () => list,
      clock: () => NOW,
      exec: collectOk,
    });
    expect(port.targets()).toEqual([{ entity: "vm:9001" }]);
    await expect(port.collect({ entity: "vm:9005" }, later())).rejects.toMatchObject({
      word: "unsupported",
    });
    list = [...list, reader({ entity: "vm:9005" })];
    expect(port.targets()).toEqual([{ entity: "vm:9001" }, { entity: "vm:9005" }]);
    await expect(port.collect({ entity: "vm:9005" }, later())).resolves.toMatchObject({
      entity: "vm:9005",
    });
  });

  it("accepts an async provider: collect awaits it, and refresh updates targets()", async () => {
    let list: SshTargetConfig[] = [reader()];
    const port = createSshHostFacts({
      targets: async () => list,
      clock: () => NOW,
      exec: collectOk,
    });
    expect(port.targets()).toEqual([]);
    await port.refresh?.();
    expect(port.targets()).toEqual([{ entity: "vm:9001" }]);
    list = [];
    await expect(port.collect({ entity: "vm:9001" }, later())).rejects.toMatchObject({
      word: "unsupported",
    });
  });

  it("still takes the old array form", async () => {
    const port = createSshHostFacts({
      targets: [reader({ knownHosts: undefined, knownHostsPath: "/etc/kh" })],
      clock: () => NOW,
      exec: collectOk,
      readFile: () => LINE,
    });
    await expect(port.collect({ entity: "vm:9001" }, later())).resolves.toBeDefined();
  });

  it("checks the host key against inline lines, and refuses a host with no lines and no path", async () => {
    const seen: ExecRequest[] = [];
    const port = createSshHostFacts({
      targets: [reader(), reader({ entity: "vm:9002", knownHosts: undefined })],
      clock: () => NOW,
      exec: async (req) => {
        seen.push(req);
        return { stdout: fixture("apt-nosudo.txt"), stderr: "", code: 0 };
      },
    });
    await port.collect({ entity: "vm:9001" }, later());
    // The inline line has an unrelated key body: the same address with another key is a mismatch.
    expect(seen[0]?.checkHostKey(Buffer.from("not the key"))).toBe("mismatch");
    await expect(port.collect({ entity: "vm:9002" }, later())).rejects.toMatchObject({
      word: "host-key-mismatch",
    });
  });

  it("resolves the key per call: a missing variable fails that host only, naming the variable", async () => {
    const port = createSshHostFacts({
      targets: [
        reader({
          privateKey: () => {
            throw new HostKeyNotAvailableError("IP_KEY_MISSING");
          },
        }),
        reader({ entity: "vm:9002", privateKey: () => "late-key" }),
      ],
      clock: () => NOW,
      exec: collectOk,
    });
    const err = await port.collect({ entity: "vm:9001" }, later()).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(HostFactsError);
    expect(err).toMatchObject({
      word: "unauthorized",
      message: "key not available: IP_KEY_MISSING",
    });
    await expect(port.collect({ entity: "vm:9002" }, later())).resolves.toBeDefined();
  });

  it("an unreadable credential says so without the underlying message", async () => {
    const port = createSshHostFacts({
      targets: [
        reader({
          privateKey: () => {
            throw new Error("ENOENT /secret/path/value");
          },
        }),
      ],
      clock: () => NOW,
      exec: collectOk,
    });
    const err = (await port
      .collect({ entity: "vm:9001" }, later())
      .catch((e: unknown) => e)) as Error;
    expect(err.message).toBe("the credential cannot be read");
  });
});

describe("actions adapter over a provider", () => {
  it("reads the targets at each call, so a patch account added later can patch", async () => {
    let list: SshPatchTargetConfig[] = [];
    const port = createSshHostActions({
      targets: () => list,
      clock: () => NOW,
      exec: patchOk,
    });
    expect(port.targets()).toEqual([]);
    await expect(
      port.patch({ entity: "vm:9001" }, { scope: "security" }, later()),
    ).rejects.toMatchObject({ word: "unsupported" });
    list = [patcher()];
    expect(port.targets()).toEqual([{ entity: "vm:9001" }]);
    await expect(
      port.patch({ entity: "vm:9001" }, { scope: "security" }, later()),
    ).resolves.toMatchObject({ outcome: "succeeded" });
  });

  it("a missing patch key refuses that host with key-not-available, and runs nothing", async () => {
    let ran = false;
    const port = createSshHostActions({
      targets: [
        patcher({
          privateKey: () => {
            throw new HostKeyNotAvailableError("IP_KEY_PATCH");
          },
        }),
      ],
      clock: () => NOW,
      exec: async () => {
        ran = true;
        return { stdout: "", stderr: "", code: 0 };
      },
    });
    const err = await port
      .patch({ entity: "vm:9001" }, { scope: "all" }, later())
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(HostActionsError);
    expect(err).toMatchObject({ word: "unauthorized", message: "key not available: IP_KEY_PATCH" });
    expect(ran).toBe(false);
  });
});
