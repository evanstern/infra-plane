import type { HypervisorPort, TaskState } from "@infra-plane/core";
import { describe, expect, it } from "vitest";
import { waitForTask } from "./helpers.js";

const stub = (states: (n: number) => TaskState) => {
  let calls = 0;
  const hv = {
    taskStatus: async () => states(++calls),
  } as unknown as HypervisorPort;
  return { hv, calls: () => calls };
};

describe("waitForTask", () => {
  it("resolves with the final state of a task that finishes after several polls", async () => {
    const { hv, calls } = stub((n) =>
      n < 5 ? { status: "running", exitMessage: null } : { status: "ok", exitMessage: "OK" },
    );
    const state = await waitForTask(hv, "UPID:example", { timeoutMs: 5000, intervalMs: 1 });
    expect(state).toEqual({ status: "ok", exitMessage: "OK" });
    expect(calls()).toBe(5);
  });

  it("returns a failed task's state instead of throwing", async () => {
    const { hv } = stub(() => ({ status: "failed", exitMessage: "boom" }));
    expect(await waitForTask(hv, "UPID:example")).toEqual({
      status: "failed",
      exitMessage: "boom",
    });
  });

  it("rejects at the wall-clock deadline, naming the task and its last state", async () => {
    const { hv, calls } = stub(() => ({ status: "running", exitMessage: null }));
    const started = Date.now();
    await expect(waitForTask(hv, "UPID:example", { timeoutMs: 60, intervalMs: 5 })).rejects.toThrow(
      /UPID:example did not finish within 60 ms; last status: running/,
    );
    expect(Date.now() - started).toBeGreaterThanOrEqual(60);
    expect(calls()).toBeGreaterThan(1);
  });
});
