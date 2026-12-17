// Contract suite for SandboxPort (ADR-0136, spec 181). A case whose harness hook is omitted is
// skipped. Every adapter runs it: the fake, and the Proxmox LXC adapter over API fakes.
import { afterAll, describe, expect, it } from "vitest";
import { isPortError, type SandboxPort, type SandboxSpec } from "../../src/index.js";

export interface SandboxHarness {
  readonly port: SandboxPort;
  /** A spec the adapter can open. */
  readonly spec: SandboxSpec;
  /** A command that exits 0 and prints `stdout` (as a substring) once the files are put. */
  readonly passing: { readonly argv: readonly string[]; readonly stdout: string };
  /** A command that exits with a non-zero code. */
  readonly failing: { readonly argv: readonly string[]; readonly exitCode: number };
  /** A command that outlives a one second limit; optional. */
  readonly slow?: readonly string[];
  /** A ref the adapter must refuse or not know. */
  readonly unknown: { readonly id: string; readonly kind: string };
  cleanup(): Promise<void>;
}

export const sandboxContract = (name: string, build: () => Promise<SandboxHarness>): void => {
  describe(`SandboxPort contract: ${name}`, () => {
    let h: SandboxHarness | undefined;
    const harness = async (): Promise<SandboxHarness> => {
      h ??= await build();
      return h;
    };
    afterAll(async () => {
      await h?.cleanup();
    });

    const rejects = async (p: Promise<unknown>, codes: readonly string[]): Promise<void> => {
      const err = await p.then(
        () => null,
        (e: unknown) => e,
      );
      expect(codes.some((c) => isPortError(err, c as never))).toBe(true);
    };

    it("states its capabilities", async () => {
      const { port, spec } = await harness();
      const caps = port.capabilities();
      expect(port.kind).not.toBe("");
      expect(caps.maxCpu).toBeGreaterThanOrEqual(spec.cpu);
      expect(caps.maxMemoryMb).toBeGreaterThanOrEqual(spec.memoryMb);
      expect(caps.maxDiskMb).toBeGreaterThanOrEqual(spec.diskMb);
    });

    it("opens, lists as a leftover, and closes; a second close is not an error", async () => {
      const { port, spec } = await harness();
      const sb = await port.open(spec);
      expect(sb.id).not.toBe("");
      expect(sb.kind).toBe(port.kind);
      expect(sb.limits.cpu).toBe(spec.cpu);
      expect((await port.listLeftovers()).map((r) => r.id)).toContain(sb.id);
      await port.close(sb);
      expect((await port.listLeftovers()).map((r) => r.id)).not.toContain(sb.id);
      await port.close(sb);
    });

    it("puts a file, reads it back and runs commands as a list", async () => {
      const { port, spec, passing, failing } = await harness();
      const sb = await port.open(spec);
      try {
        const bytes = new TextEncoder().encode("services: {}\n");
        await port.putFile(sb, "/work/compose.yaml", bytes, 0o644);
        expect(new TextDecoder().decode(await port.getFile(sb, "/work/compose.yaml"))).toBe(
          "services: {}\n",
        );
        const ok = await port.exec(sb, passing.argv, { cwd: "/work", timeoutSec: 30 });
        expect(ok.exitCode).toBe(0);
        expect(ok.timedOut).toBe(false);
        expect(ok.stdout).toContain(passing.stdout);
        const bad = await port.exec(sb, failing.argv, { cwd: "/work", timeoutSec: 30 });
        expect(bad.exitCode).toBe(failing.exitCode);
        expect(bad.timedOut).toBe(false);
      } finally {
        await port.close(sb);
      }
    });

    it("reports a timeout as a result", async () => {
      const { port, spec, slow } = await harness();
      if (!slow) return;
      const sb = await port.open(spec);
      try {
        const r = await port.exec(sb, slow, { timeoutSec: 1 });
        expect(r.timedOut).toBe(true);
      } finally {
        await port.close(sb);
      }
    });

    it("refuses a spec above its capabilities", async () => {
      const { port, spec } = await harness();
      const caps = port.capabilities();
      await rejects(port.open({ ...spec, cpu: caps.maxCpu + 1 }), ["Invalid"]);
      await rejects(port.open({ ...spec, memoryMb: caps.maxMemoryMb + 1 }), ["Invalid"]);
    });

    it("refuses a network it cannot give", async () => {
      const { port, spec } = await harness();
      if (port.capabilities().network === "allow-list") return;
      await rejects(port.open({ ...spec, network: { allow: ["registry.example.internal"] } }), [
        "Invalid",
      ]);
    });

    it("does not know a sandbox it did not open", async () => {
      const { port, unknown } = await harness();
      await rejects(port.exec(unknown, ["true"], { timeoutSec: 5 }), ["NotFound", "Forbidden"]);
      await rejects(port.getFile(unknown, "/etc/hostname"), ["NotFound", "Forbidden"]);
    });
  });
};
