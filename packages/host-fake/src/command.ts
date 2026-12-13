// Fake host-command adapter (ADR-0075, spec 119): deterministic command runs for tests and the
// demo. It never touches a host. Output is canned by exact command text; a command that is not
// canned prints a short fixed line and exits 0, except one containing the word `false`, which
// exits 1 (the fake of a command that fails). A target may be made to fail with a host error word.
import {
  HOST_COMMAND_OUTPUT_MAX,
  HostCommandError,
  type HostCommandPort,
  type HostCommandRequest,
  type HostCommandResult,
  type HostCommandTarget,
  type HostErrorWord,
  type HostTarget,
} from "@infra-plane/core";

export interface FakeCommandOutput {
  readonly exitCode?: number;
  readonly stdout?: string;
  readonly stderr?: string;
}

export interface FakeHostCommandOptions {
  /** The hosts that have a runbook account. */
  readonly targets: readonly HostCommandTarget[];
  /** Canned output by exact command text. */
  readonly outputs?: Readonly<Record<string, FakeCommandOutput>>;
  readonly clock?: () => Date;
}

export interface FakeHostCommand extends HostCommandPort {
  /** Makes every run on the target fail with the word; null restores it. */
  setError(entity: string, word: HostErrorWord | null): void;
  /** Every command run so far, in order. */
  readonly runs: readonly { readonly entity: string; readonly command: string }[];
}

const cap = (text: string): { text: string; cut: boolean } =>
  text.length > HOST_COMMAND_OUTPUT_MAX
    ? { text: text.slice(0, HOST_COMMAND_OUTPUT_MAX), cut: true }
    : { text, cut: false };

export const createFakeHostCommand = (opts: FakeHostCommandOptions): FakeHostCommand => {
  const clock = opts.clock ?? (() => new Date());
  const errors = new Map<string, HostErrorWord>();
  const runs: { entity: string; command: string }[] = [];
  const held = new Map(opts.targets.map((t) => [t.entity, t]));
  return {
    kind: "fake",
    runs,
    targets: () => [...held.values()],
    setError(entity, word) {
      if (word === null) errors.delete(entity);
      else errors.set(entity, word);
    },
    async run(
      target: HostTarget,
      request: HostCommandRequest,
      deadline: Date,
    ): Promise<HostCommandResult> {
      if (deadline.getTime() <= clock().getTime()) {
        throw new HostCommandError("timeout", "the command did not finish before its deadline");
      }
      if (!held.has(target.entity)) {
        throw new HostCommandError("unsupported", "the target has no runbook account");
      }
      if (request.command.trim() === "") {
        throw new HostCommandError("unsupported", "the command is empty");
      }
      const word = errors.get(target.entity);
      if (word) throw new HostCommandError(word, `fake host set to fail: ${word}`);
      runs.push({ entity: target.entity, command: request.command });
      const canned = opts.outputs?.[request.command];
      const exitCode = canned?.exitCode ?? (/\bfalse\b/.test(request.command) ? 1 : 0);
      const out = cap(canned?.stdout ?? (exitCode === 0 ? "ok\n" : ""));
      const err = cap(canned?.stderr ?? (exitCode === 0 ? "" : "command failed\n"));
      return {
        exitCode,
        stdout: out.text,
        stderr: err.text,
        durationMs: 12,
        truncated: out.cut || err.cut,
      };
    },
  };
};
