import type { HypervisorPort, TaskRef, TaskState } from "@infra-plane/core";

export interface WaitForTaskOptions {
  /** Wall-clock budget. Default 30 s, far above what a fixture or fake task needs. */
  readonly timeoutMs?: number;
  /** Pause between polls. Default 2 ms, for fixtures; use about 1000 against a real host. */
  readonly intervalMs?: number;
}

/**
 * Polls `taskStatus` until the task leaves "running" or the wall-clock deadline passes. The
 * deadline is time, not a poll count, so slow round trips cannot shorten it.
 */
export const waitForTask = async (
  hv: HypervisorPort,
  task: TaskRef,
  { timeoutMs = 30_000, intervalMs = 2 }: WaitForTaskOptions = {},
): Promise<TaskState> => {
  const deadline = Date.now() + timeoutMs;
  let last: TaskState | undefined;
  for (;;) {
    last = await hv.taskStatus(task);
    if (last.status !== "running") return last;
    if (Date.now() >= deadline) break;
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  throw new Error(
    `task ${task} did not finish within ${timeoutMs} ms; last status: ${last.status}` +
      (last.exitMessage ? ` (${last.exitMessage})` : ""),
  );
};
