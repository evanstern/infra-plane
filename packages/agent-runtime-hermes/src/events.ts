// Turns the SSE frames of one or more chained Hermes runs into port events. A pure function of the
// frames read so far: the same stream prefix always yields the same events with the same seq, so
// a cursor stays valid across polls although every poll re-reads the stream from its start.
// Rules that keep it so: message deltas are coalesced and held back until a boundary event (or the
// run's turn ending) closes them; terminal statuses come from the run's status, appended last.
import type { AgentRunEvent, AgentRunState } from "@infra-plane/core";
import {
  asArguments,
  asDate,
  EVENT,
  FIELD,
  isRecord,
  PLAN_ID,
  PLAN_TOOL,
  pick,
  pickString,
  summarize,
} from "./fields.js";
import type { SseFrame } from "./sse.js";

type Draft = DistributiveOmit<AgentRunEvent, "seq" | "at">;
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

interface OpenTool {
  readonly name: string;
  readonly id: string | null;
  readonly args: Record<string, unknown>;
}

const parseData = (raw: string): Record<string, unknown> => {
  if (raw === "") return {};
  try {
    const v: unknown = JSON.parse(raw);
    return isRecord(v) ? v : { text: typeof v === "string" ? v : raw };
  } catch {
    return { text: raw };
  }
};

/** The plan id in a plan_change result, whatever shape the runtime wrapped it in. */
export const planIdIn = (result: unknown): string | null => {
  const text = typeof result === "string" ? result : JSON.stringify(result ?? null);
  return PLAN_ID.exec(text ?? "")?.[0] ?? null;
};

export interface EventBuilder {
  /** A new Hermes run of the chain begins (its first event is working). */
  startRun(at: Date): void;
  frame(f: SseFrame): void;
  /**
   * The run's stream has been read. `state` is its status; `closed` is true for every run but the
   * tail of the chain, whose open deltas stay held while it is still working.
   */
  endRun(state: AgentRunState, closed: boolean, at: Date): void;
  /** Adds an event that is not part of any stream (the unknown-status note). */
  note(text: string, at: Date): void;
  events(): AgentRunEvent[];
}

const FINAL_OR_WAITING: readonly AgentRunState[] = [
  "completed",
  "failed",
  "canceled",
  "input-required",
];

export const createEventBuilder = (clock: () => Date): EventBuilder => {
  const out: AgentRunEvent[] = [];
  let lastStatus: AgentRunState | null = null;
  let buf = "";
  let bufAt: Date | null = null;
  let sawText = false;
  let open: OpenTool[] = [];
  let awaiting = false;

  const emit = (e: Draft, at: Date): void => {
    out.push({ ...e, seq: out.length + 1, at } as AgentRunEvent);
  };
  const status = (state: AgentRunState, at: Date): void => {
    if (lastStatus === state) return;
    lastStatus = state;
    emit({ type: "status", state }, at);
  };
  const flush = (): void => {
    if (buf.trim() !== "") emit({ type: "message", text: buf }, bufAt ?? clock());
    buf = "";
    bufAt = null;
  };
  /** Anything after an approval request means the agent has gone on. */
  const resumed = (at: Date): void => {
    if (awaiting) {
      awaiting = false;
      status("working", at);
    }
  };

  return {
    startRun(at) {
      buf = "";
      bufAt = null;
      sawText = false;
      open = [];
      awaiting = false;
      status("working", at);
    },

    frame(f) {
      const data = parseData(f.data);
      const type = f.event ?? pickString(data, FIELD.type);
      const at = asDate(pick(data, FIELD.timestamp), clock());
      switch (type) {
        case EVENT.delta: {
          resumed(at);
          const t = pickString(data, FIELD.text);
          if (t) {
            if (buf === "") bufAt = at;
            buf += t;
            sawText = true;
          }
          return;
        }
        case EVENT.interim: {
          resumed(at);
          flush();
          const t = pickString(data, FIELD.text);
          if (t?.trim()) {
            emit({ type: "message", text: t }, at);
            sawText = true;
          }
          return;
        }
        case EVENT.toolStarted: {
          resumed(at);
          flush();
          const name = pickString(data, FIELD.toolName) ?? "tool";
          const args = asArguments(pick(data, FIELD.toolArgs));
          open.push({ name, id: pickString(data, FIELD.toolCallId), args });
          emit({ type: "tool.started", name, arguments: args }, at);
          return;
        }
        case EVENT.toolCompleted: {
          resumed(at);
          flush();
          const name = pickString(data, FIELD.toolName) ?? "tool";
          const id = pickString(data, FIELD.toolCallId);
          let idx = id ? open.findIndex((o) => o.id === id) : -1;
          if (idx === -1) idx = open.findIndex((o) => o.name === name);
          const started = idx === -1 ? undefined : open.splice(idx, 1)[0];
          const given = pick(data, FIELD.toolArgs);
          const args = given === undefined ? (started?.args ?? {}) : asArguments(given);
          const result = pick(data, FIELD.toolResult);
          emit({ type: "tool.completed", name, arguments: args, summary: summarize(result) }, at);
          if (PLAN_TOOL.test(name)) {
            const planId = planIdIn(result);
            if (planId) emit({ type: "plan.proposed", planId }, at);
          }
          return;
        }
        case EVENT.approval: {
          flush();
          awaiting = true;
          status("input-required", at);
          return;
        }
        case EVENT.completed: {
          flush();
          const output = pickString(data, FIELD.output);
          if (!sawText && output?.trim()) emit({ type: "message", text: output }, at);
          return;
        }
        default:
          // run.interrupted (the status says how it ended), subagent.*, and anything newer.
          if (type === "run.interrupted") flush();
      }
    },

    endRun(state, closed, at) {
      if (closed || FINAL_OR_WAITING.includes(state)) flush();
      if (FINAL_OR_WAITING.includes(state)) status(state, at);
    },

    note(text, at) {
      emit({ type: "message", text }, at);
    },

    events: () => out,
  };
};
