import type { HypervisorPort, TaskRef, TaskState } from "@infra-plane/core";

export const waitForTask = async (hv: HypervisorPort, task: TaskRef): Promise<TaskState> => {
  for (let i = 0; i < 2000; i++) {
    const state = await hv.taskStatus(task);
    if (state.status !== "running") return state;
    await new Promise((r) => setTimeout(r, 2));
  }
  throw new Error("task did not finish");
};
