import { PortError, type TaskLogPage, type TaskRef, type TaskState } from "@infra-plane/core";
import type { PveClient } from "./client.js";
import { isSyncRef } from "./resources.js";

const LOG_LIMIT = 500;

/** UPID:<node>:<pid>:<pstart>:<starttime>:<type>:<id>:<user>: — returns the node. */
export const nodeOfUpid = (task: TaskRef): string => {
  const parts = task.split(":");
  const node = parts[1];
  if (parts[0] !== "UPID" || parts.length < 8 || node === undefined || node === "") {
    throw new PortError("NotFound", "unknown task");
  }
  return node;
};

const taskPath = (task: TaskRef): string =>
  `/nodes/${encodeURIComponent(nodeOfUpid(task))}/tasks/${encodeURIComponent(task)}`;

export const taskStatus = async (client: PveClient, task: TaskRef): Promise<TaskState> => {
  if (isSyncRef(task)) return { status: "ok", exitMessage: null };
  const data = (await client.get(`${taskPath(task)}/status`)) as {
    status?: string;
    exitstatus?: string;
  } | null;
  if (data?.status !== "stopped") return { status: "running", exitMessage: null };
  const exit = data.exitstatus ?? "";
  if (exit === "OK" || /^WARNINGS: \d+$/.test(exit)) {
    return { status: "ok", exitMessage: exit === "OK" ? null : exit };
  }
  return { status: "failed", exitMessage: exit === "" ? "task failed" : exit };
};

export const taskLog = async (
  client: PveClient,
  task: TaskRef,
  opts: { fromLine: number },
): Promise<TaskLogPage> => {
  if (isSyncRef(task)) return { lines: [], nextLine: opts.fromLine };
  const data = (await client.get(`${taskPath(task)}/log`, {
    start: opts.fromLine,
    limit: LOG_LIMIT,
  })) as { n: number; t: string }[] | null;
  let rows = data ?? [];
  // An empty log comes back as one placeholder line.
  if (rows.length === 1 && rows[0]?.n === 1 && rows[0].t === "no content") rows = [];
  const lines = rows.map((r) => ({ n: r.n, text: r.t }));
  const last = lines.at(-1);
  return { lines, nextLine: last === undefined ? opts.fromLine : last.n };
};
