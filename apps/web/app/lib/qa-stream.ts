// Browser-side client for POST /api/qa/turns (specs/007-cited-qa/contracts/qa-surfaces.md).
// Three parts: an SSE parser, a reducer that folds the events into one turn, and the fetch call.
// The parser and the reducer are pure, so tests need no network.
import { ApiError } from "./api";

export type Level3 = "checking" | "supported" | "unsupported" | "not-verified";

/** Why level 3 ended not verified; mirrors core's `Level3Reason` (specs/011-judge-budget-reason). */
export type Level3Reason =
  | "parse"
  | "call-failed"
  | "deadline"
  | "missing-chunk"
  | "stopped"
  | "interrupted";

export interface CitationView {
  handle: string;
  source: string;
  title: string;
  snippet: string;
  ref: { locator: string; version: string | null; url: string | null };
  updatedAt: string;
  kind: "document" | "live";
  level1: "pass";
  level2: "pass" | "fail" | "n/a";
  level3: Level3;
  /** Required (FR-011): null unless level 3 ended not verified. */
  level3Reason: Level3Reason | null;
}

export interface SentenceView {
  index: number;
  text: string;
  citations: CitationView[];
  uncited: boolean;
  /** True for a section label; it makes no claim and carries no citations (spec 016). */
  heading: boolean;
}

export type AbstainReason =
  | "no-hits"
  | "no-support"
  | "all-citations-failed"
  | "uncited"
  | "sources-down";

export type QaStreamEvent =
  | { type: "turn"; data: { answerId: string; conversationId: string; turn: number } }
  | { type: "sources"; data: { searched: string[]; timedOut: string[]; failed: string[] } }
  | { type: "sentence"; data: SentenceView }
  | { type: "abstain"; data: { reason: AbstainReason; searched: string[]; retract: boolean } }
  | { type: "error"; data: { code: "model-unavailable" | "internal"; message: string } }
  | {
      type: "verdict";
      data: {
        handle: string;
        sentenceIndex: number;
        level3: Exclude<Level3, "checking">;
        reason: Level3Reason | null;
      };
    }
  | { type: "done"; data: { answerId: string; cutOff?: boolean } };

const EVENT_TYPES = new Set(["turn", "sources", "sentence", "abstain", "error", "verdict", "done"]);

/**
 * An incremental server-sent-events parser. Feed it text as it arrives; it returns the events the
 * text completed. Unknown event names and data that is not JSON are dropped.
 */
export class SseParser {
  private buffer = "";

  feed(chunk: string): QaStreamEvent[] {
    this.buffer += chunk;
    const out: QaStreamEvent[] = [];
    // A frame ends at a blank line. Accept LF, CRLF and CR line endings.
    const frames = this.buffer.split(/\r\n\r\n|\n\n|\r\r/);
    this.buffer = frames.pop() ?? "";
    for (const frame of frames) {
      const parsed = parseFrame(frame);
      if (parsed) out.push(parsed);
    }
    return out;
  }
}

function parseFrame(frame: string): QaStreamEvent | null {
  let name = "message";
  const data: string[] = [];
  for (const line of frame.split(/\r\n|\n|\r/)) {
    if (line === "" || line.startsWith(":")) continue;
    const colon = line.indexOf(":");
    const field = colon === -1 ? line : line.slice(0, colon);
    let value = colon === -1 ? "" : line.slice(colon + 1);
    if (value.startsWith(" ")) value = value.slice(1);
    if (field === "event") name = value;
    else if (field === "data") data.push(value);
  }
  if (!EVENT_TYPES.has(name) || data.length === 0) return null;
  try {
    return { type: name, data: JSON.parse(data.join("\n")) } as QaStreamEvent;
  } catch {
    return null;
  }
}

/** One question and its answer, as the page shows it. */
export interface TurnState {
  /** Unique within the page session. */
  key: string;
  question: string;
  answerId: string | null;
  turn: number | null;
  searched: string[];
  timedOut: string[];
  failed: string[];
  sentences: SentenceView[];
  abstain: { reason: AbstainReason; searched: string[] } | null;
  /** How many released sentences a late abstention took back. */
  retracted: number;
  error: { code: string; message: string } | null;
  /** The model stopped at the answer length limit (FR-033). */
  cutOff: boolean;
  /**
   * streaming: events still arrive. done: the stream ended with `done`. interrupted: it ended
   * without `done`.
   */
  status: "streaming" | "done" | "interrupted";
  /** Level-3 phase of a turn loaded from the server; unset for a turn streamed in this page. */
  level3?: "pending" | "running" | "finished" | "deadline";
}

export function newTurn(key: string, question: string): TurnState {
  return {
    key,
    question,
    answerId: null,
    turn: null,
    searched: [],
    timedOut: [],
    failed: [],
    sentences: [],
    abstain: null,
    retracted: 0,
    error: null,
    cutOff: false,
    status: "streaming",
  };
}

/** A citation whose level 3 never ended shows as not verified. */
function settleOpen(turn: TurnState): TurnState {
  return {
    ...turn,
    sentences: turn.sentences.map((s) => ({
      ...s,
      citations: s.citations.map((c) =>
        c.level3 === "checking"
          ? { ...c, level3: "not-verified" as const, level3Reason: "interrupted" as const }
          : c,
      ),
    })),
  };
}

/** Folds one event into a turn. Pure. */
export function applyEvent(turn: TurnState, e: QaStreamEvent): TurnState {
  switch (e.type) {
    case "turn":
      return { ...turn, answerId: e.data.answerId, turn: e.data.turn };
    case "sources":
      return {
        ...turn,
        searched: e.data.searched,
        timedOut: e.data.timedOut,
        failed: e.data.failed,
      };
    case "sentence":
      // A repeated index replaces the earlier sentence; the stream never reorders.
      return {
        ...turn,
        sentences: [...turn.sentences.filter((s) => s.index !== e.data.index), e.data].sort(
          (a, b) => a.index - b.index,
        ),
      };
    case "abstain":
      return {
        ...turn,
        abstain: { reason: e.data.reason, searched: e.data.searched },
        // A late abstention retracts every released sentence of the turn.
        sentences: e.data.retract ? [] : turn.sentences,
        retracted: e.data.retract ? turn.retracted + turn.sentences.length : turn.retracted,
      };
    case "error":
      return { ...turn, error: e.data };
    case "verdict":
      return {
        ...turn,
        sentences: turn.sentences.map((s) =>
          s.index === e.data.sentenceIndex
            ? {
                ...s,
                citations: s.citations.map((c) =>
                  c.handle === e.data.handle
                    ? { ...c, level3: e.data.level3, level3Reason: e.data.reason ?? null }
                    : c,
                ),
              }
            : s,
        ),
      };
    case "done":
      return { ...settleOpen(turn), cutOff: e.data.cutOff === true, status: "done" };
  }
}

/** The stream closed. Without `done` the turn is interrupted and its open checks end unverified. */
export function closeTurn(turn: TurnState): TurnState {
  return turn.status === "done" ? turn : { ...settleOpen(turn), status: "interrupted" };
}

/**
 * Posts a question and reads the event stream. Resolves when the stream closes. Rejects with an
 * ApiError for a refusal that arrives before the stream starts (400, 403, 404, 409, 503); its
 * `code` is the server's error code, such as `turn_limit` or `turn_running`.
 */
export async function streamTurn(
  input: { question: string; conversationId: string | null },
  csrf: string | null,
  onEvent: (e: QaStreamEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  const response = await fetch("/api/qa/turns", {
    method: "POST",
    credentials: "same-origin",
    signal,
    headers: {
      accept: "text/event-stream",
      "content-type": "application/json",
      "x-csrf-token": csrf ?? "",
    },
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    let code: string | null = null;
    try {
      const body = (await response.json()) as { error?: unknown; message?: unknown };
      if (typeof body.message === "string") message = body.message;
      if (typeof body.error === "string") code = body.error;
    } catch {
      // Not JSON; the status line is enough.
    }
    throw new ApiError(message, response.status, code);
  }
  if (!response.body) throw new ApiError("The answer stream is unavailable", 502, null);
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const parser = new SseParser();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    for (const e of parser.feed(decoder.decode(value, { stream: true }))) onEvent(e);
  }
  for (const e of parser.feed("\n\n")) onEvent(e);
}
