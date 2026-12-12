// Turns the SSE frames of one or more chained Hermes runs into port events. A pure function of the
// frames read so far: the same stream prefix always yields the same events with the same seq, so
// a cursor stays valid across polls although every poll re-reads the stream from its start.
// Seq comes from the Hermes payload `seq` (spec 060 D5), not from a count, so it also holds after
// the runtime drops the head of a stream:
//   chainIndex * 10_000_000 + (frameSeq + 1) * 10 + k
// k is the event's position among those emitted for that frame. The run-start status takes the
// chain's base + 1; the end status of a run that ended takes base + 9_999_990.
// Rules that keep it so: message deltas are coalesced and held back until a boundary event (or the
// run's turn ending) closes them; terminal statuses come from the run's status, appended last.
import type { AgentRunEvent, AgentRunState } from "@infra-plane/core";
import {
  alreadyStreamed,
  argumentsOf,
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
  startRun(at: Date, chainIndex: number): void;
  /** `position` is the frame's place in its stream, used when the payload has no `seq`. */
  frame(f: SseFrame, position: number): void;
  /**
   * The run's stream has been read. `state` is its status; `closed` is true for every run but the
   * tail of the chain, whose open deltas stay held while it is still working.
   */
  endRun(state: AgentRunState, closed: boolean, at: Date): void;
  /** Adds an event that is not part of any stream (the unknown-status note). */
  note(text: string, at: Date): void;
  events(): AgentRunEvent[];
}

const FINAL: readonly AgentRunState[] = ["completed", "failed", "canceled"];

const CHAIN_SPAN = 10_000_000;
const END_OFFSET = 9_999_990;
const FLUSH_OFFSET = 9_999_980;
const NOTE_GAP = 1;

export const createEventBuilder = (clock: () => Date): EventBuilder => {
  const out: AgentRunEvent[] = [];
  let lastStatus: AgentRunState | null = null;
  let buf = "";
  let bufAt: Date | null = null;
  let sawText = false;
  let open: OpenTool[] = [];
  let awaiting = false;

  let base = 0;
  let frameBase = 0;
  let k = 0;
  let lastSeq = 0;

  /** Seq never repeats or falls, whatever the stream sends. */
  const emitAt = (seq: number, e: Draft, at: Date): void => {
    const s = Math.max(seq, lastSeq + 1);
    lastSeq = s;
    out.push({ ...e, seq: s, at } as AgentRunEvent);
  };
  /** An event of the frame being read. */
  const emit = (e: Draft, at: Date): void => {
    emitAt(frameBase + Math.min(k, 9), e, at);
    k += 1;
  };
  const status = (state: AgentRunState, at: Date, seq?: number): void => {
    if (lastStatus === state) return;
    lastStatus = state;
    if (seq === undefined) emit({ type: "status", state }, at);
    else emitAt(seq, { type: "status", state }, at);
  };
  const flush = (seq?: number): void => {
    if (buf.trim() !== "") {
      const e: Draft = { type: "message", text: buf };
      if (seq === undefined) emit(e, bufAt ?? clock());
      else emitAt(seq, e, bufAt ?? clock());
    }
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
    startRun(at, chainIndex) {
      base = chainIndex * CHAIN_SPAN;
      buf = "";
      bufAt = null;
      sawText = false;
      open = [];
      awaiting = false;
      status("working", at, base + 1);
    },

    frame(f, position) {
      const data = parseData(f.data);
      const given = pick(data, FIELD.seq);
      const idSeq = f.id !== null && /^\d+$/.test(f.id) ? Number(f.id) : null;
      const frameSeq =
        typeof given === "number" && Number.isInteger(given) && given >= 0
          ? given
          : (idSeq ?? position);
      frameBase = base + (frameSeq + 1) * 10;
      k = 0;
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
          // Already sent as deltas: the text is there; this only closes it (spec 060 D7).
          if (alreadyStreamed(data)) return;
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
          const args = argumentsOf(data);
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
          const own = asArguments(pick(data, FIELD.toolArgs));
          const args = Object.keys(own).length === 0 ? (started?.args ?? {}) : own;
          const result = pick(data, FIELD.toolResult);
          const summary = summarize(result);
          emit(
            {
              type: "tool.completed",
              name,
              arguments: args,
              summary: data.error === true ? `failed: ${summary}` : summary,
            },
            at,
          );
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
      if (closed || FINAL.includes(state) || state === "input-required") {
        flush(base + FLUSH_OFFSET);
      }
      // A run in Hermes' own approval keeps the status its approval.request frame gave (D6).
      if (FINAL.includes(state)) status(state, at, base + END_OFFSET);
    },

    note(text, at) {
      emitAt(lastSeq + NOTE_GAP, { type: "message", text }, at);
    },

    events: () => out,
  };
};
