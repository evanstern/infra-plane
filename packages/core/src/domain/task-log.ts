import type { StoredRecord } from "../ports/record-store.js";
import { parseId } from "./ids.js";

/** Cap on stored lines per step; once reached, no further line is stored. */
export const TASK_LOG_MAX_LINES = 5000;

export interface StoredTaskLogLine {
  readonly n: number;
  /** Redacted line text. */
  readonly text: string;
  /** ISO 8601 receive time. */
  readonly at: string;
}

/** Stored log of one plan step's hypervisor task (record type `task-log`). */
export interface TaskLogRecord extends StoredRecord {
  readonly planId: string;
  readonly step: number;
  readonly taskRef: string;
  readonly lines: readonly StoredTaskLogLine[];
  /** The hypervisor's `nextLine` after the last stored page. */
  readonly cursor: number;
  /** True only after the drain that follows a final task status. */
  readonly complete: boolean;
  /** True once the cap was reached. */
  readonly truncated: boolean;
}

export interface ServedStoredTaskLogLine {
  readonly n: number;
  readonly text: string;
  /** Receive time for stored lines; null for live lines. */
  readonly at: string | null;
}

export interface ServedTaskLogPage {
  readonly lines: readonly ServedStoredTaskLogLine[];
  readonly nextLine: number;
  readonly truncated: boolean;
}

/** Derived record id: `urn:infra-plane:task-log:<plan-uuid>:<step>`. */
export const taskLogId = (planId: string, step: number): string => {
  const parsed = parseId(planId);
  if (parsed?.type !== "plan") throw new Error(`not a plan id: ${planId}`);
  return `urn:infra-plane:task-log:${parsed.uuid}:${step}`;
};
