// A scriptable HostCommandPort for gate and run-service tests (spec 119): it records every run and
// answers from a script, so a test can prove "nothing ran before approval" and "ran exactly once".
import type { HostCommandResult } from "@infra-plane/contracts";
import {
  HostCommandError,
  type HostCommandPort,
  type HostCommandRequest,
  type HostCommandTarget,
  type HostErrorWord,
  type HostTarget,
} from "../../src/index.js";

export interface StubHostCommand extends HostCommandPort {
  readonly runs: { entity: string; command: string; timeoutMs: number }[];
  /** What the next runs return; the default is exit 0 and `ok`. */
  answer: (command: string) => Partial<HostCommandResult>;
  /** Makes every run fail with the word. */
  failWith: HostErrorWord | null;
  /** The accounts on offer; remove one to model a host that lost its runbook account. */
  readonly accounts: Map<string, string>;
}

export const createStubHostCommand = (
  accounts: Readonly<Record<string, string>> = { "vm:101": "ip-runbook" },
): StubHostCommand => {
  const held = new Map(Object.entries(accounts));
  const stub: StubHostCommand = {
    kind: "stub",
    runs: [],
    accounts: held,
    answer: () => ({}),
    failWith: null,
    targets: (): readonly HostCommandTarget[] =>
      [...held.entries()].map(([entity, account]) => ({ entity, account })),
    async run(target: HostTarget, request: HostCommandRequest): Promise<HostCommandResult> {
      stub.runs.push({
        entity: target.entity,
        command: request.command,
        timeoutMs: request.timeoutMs,
      });
      if (stub.failWith)
        throw new HostCommandError(stub.failWith, `stub failure: ${stub.failWith}`);
      return {
        exitCode: 0,
        stdout: "ok\n",
        stderr: "",
        durationMs: 7,
        truncated: false,
        ...stub.answer(request.command),
      };
    },
  };
  return stub;
};
