// Contract suite for HostCommandPort (ADR-0075, spec 119). A case whose harness hook is omitted is
// skipped. The port runs one command and reports its exit code and capped output; a non-zero exit is
// a result, and every failure is exactly one of the five host error words.
import { HOST_COMMAND_OUTPUT_MAX, hostCommandResultSchema } from "@infra-plane/contracts";
import { afterAll, describe, expect, it } from "vitest";
import {
  type HostCommandPort,
  type HostErrorWord,
  type HostTarget,
  isHostCommandError,
} from "../../src/index.js";

export interface HostCommandHarness {
  readonly port: HostCommandPort;
  /** A target whose commands run. */
  readonly good: HostTarget;
  /** A command that exits 0 on `good`. */
  readonly okCommand: string;
  /** A command that exits non-zero on `good`, and the code it exits with. */
  readonly failCommand: { readonly command: string; readonly exitCode: number };
  /** A command that prints more than HOST_COMMAND_OUTPUT_MAX characters to stdout. */
  readonly loudCommand?: string;
  /** A target whose run fails with an error word. */
  readonly failing?: { readonly target: HostTarget; readonly word: HostErrorWord };
  cleanup(): Promise<void>;
}

const soon = () => new Date(Date.now() + 30_000);

export const hostCommandContract = (
  name: string,
  build: () => Promise<HostCommandHarness>,
): void => {
  describe(`HostCommandPort contract: ${name}`, () => {
    let h: HostCommandHarness | undefined;
    const harness = async (): Promise<HostCommandHarness> => {
      h ??= await build();
      return h;
    };
    afterAll(async () => {
      await h?.cleanup();
    });

    it("lists targets with a runbook account, placed on inventory entities", async () => {
      const { port, good } = await harness();
      const found = port.targets().find((t) => t.entity === good.entity);
      expect(found).toBeDefined();
      expect(found?.account.length).toBeGreaterThan(0);
    });

    it("runs a command and returns a result that satisfies the schema", async () => {
      const { port, good, okCommand } = await harness();
      const r = await port.run(good, { command: okCommand, timeoutMs: 10_000 }, soon());
      expect(hostCommandResultSchema.parse(r)).toEqual(r);
      expect(r.exitCode).toBe(0);
    });

    it("returns a non-zero exit as a result, not an error", async () => {
      const { port, good, failCommand } = await harness();
      const r = await port.run(good, { command: failCommand.command, timeoutMs: 10_000 }, soon());
      expect(r.exitCode).toBe(failCommand.exitCode);
    });

    it("caps each output stream and says so", async () => {
      const { port, good, loudCommand } = await harness();
      if (!loudCommand) return;
      const r = await port.run(good, { command: loudCommand, timeoutMs: 10_000 }, soon());
      expect(r.stdout.length).toBeLessThanOrEqual(HOST_COMMAND_OUTPUT_MAX);
      expect(r.stderr.length).toBeLessThanOrEqual(HOST_COMMAND_OUTPUT_MAX);
      expect(r.truncated).toBe(true);
    });

    it("fails with a timeout when the deadline is already past", async () => {
      const { port, good, okCommand } = await harness();
      const err = await port
        .run(good, { command: okCommand, timeoutMs: 10_000 }, new Date(Date.now() - 1))
        .then(
          () => null,
          (e: unknown) => e,
        );
      expect(isHostCommandError(err, "timeout")).toBe(true);
    });

    it("refuses a target it does not hold, as unsupported", async () => {
      const { port, okCommand } = await harness();
      const err = await port
        .run({ entity: "vm:1" }, { command: okCommand, timeoutMs: 10_000 }, soon())
        .then(
          () => null,
          (e: unknown) => e,
        );
      expect(isHostCommandError(err, "unsupported")).toBe(true);
    });

    it("refuses an empty command, as unsupported", async () => {
      const { port, good } = await harness();
      const err = await port.run(good, { command: "  ", timeoutMs: 10_000 }, soon()).then(
        () => null,
        (e: unknown) => e,
      );
      expect(isHostCommandError(err, "unsupported")).toBe(true);
    });

    it("fails with exactly one word", async () => {
      const { port, failing, okCommand } = await harness();
      if (!failing) return;
      const err = await port
        .run(failing.target, { command: okCommand, timeoutMs: 10_000 }, soon())
        .then(
          () => null,
          (e: unknown) => e,
        );
      expect(isHostCommandError(err, failing.word)).toBe(true);
    });
  });
};
