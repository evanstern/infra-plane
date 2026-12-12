// The configured deploy runners and which stacks each serves (spec 058, FR-002, FR-009). Each entry
// pairs a runner with globs over `<host>/<stack>`; the first entry that matches serves the stack.
import { globMatch } from "../domain/glob.js";
import type { DeployRunnerDescription, DeployRunnerPort } from "../ports/deploy-runner.js";

export interface DeployRunnerEntry {
  readonly runner: DeployRunnerPort;
  /** Globs over `<host>/<stack>`; `*` matches any run of characters. */
  readonly stacks: readonly string[];
}

export interface DeployRunners {
  /** The runner that serves the stack, or null when none does. */
  runnerFor(host: string, stack: string): DeployRunnerPort | null;
  /** The runners in configuration order, with the globs each serves. */
  describe(): readonly {
    readonly runner: DeployRunnerDescription;
    readonly stacks: readonly string[];
  }[];
}

export const createDeployRunners = (entries: readonly DeployRunnerEntry[]): DeployRunners => ({
  runnerFor(host, stack) {
    const key = `${host}/${stack}`;
    return entries.find((e) => e.stacks.some((g) => globMatch(g, key)))?.runner ?? null;
  },
  describe: () => entries.map((e) => ({ runner: e.runner.describe(), stacks: [...e.stacks] })),
});
