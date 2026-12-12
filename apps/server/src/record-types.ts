import type { RecordType } from "@infra-plane/core";

/** Every record type the server routes to the built-in store (ADR-0011, ADR-0013). */
export const RECORD_TYPES: readonly RecordType[] = [
  "plan",
  "approval",
  "audit",
  "session",
  "agent-key",
  "target-counter",
  "task-log",
  "conversation",
  "answer",
  "restore-proof",
  "inbox-disposition",
  "alert",
  "alert-group",
  "heartbeat",
  "notification",
  "schedule",
  "schedule-run",
  "host-facts",
  "agent-runtime",
  "agent-run",
  "capacity-sample",
  "agent-report",
  "eval-run",
  "research-item",
];
