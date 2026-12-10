// Browser-side client for POST /api/qa/turns (specs/007-cited-qa/contracts/qa-surfaces.md, as
// amended by spec 028). The endpoint sends the AI SDK UI message stream protocol v1. Three parts:
// an SSE parser that reads those chunks, a reducer that folds the turn's events into one turn, and
// the fetch call. The parser and the reducer are pure, so tests need no network.
//
// The reducer consumes the turn's events as before (`turn`, `sources`, `sentence`, `verdict`,
// `abstain`, `error`, `done`); the parser adapts the chunks back into them (spec 028 FR-006).
import {
  type AbstainEventData,
  type AbstainReason,
  type CitationView,
  type Level3Reason,
  type Level3Verdict,
  parseStreamError,
  qaStreamChunkSchema,
  type SentenceView,
  type SourcesEventData,
  type StreamErrorCode,
} from "@infra-plane/contracts";
import { ApiError, readErrorEnvelope } from "./api";

/** One step of a turn, as the reducer reads it. The parser builds these from the stream's chunks. */
export type QaStreamEvent =
  | { type: "turn"; data: { answerId: string; conversationId: string; turn: number } }
  | { type: "sources"; data: SourcesEventData }
  | { type: "sentence"; data: SentenceView }
  | { type: "abstain"; data: AbstainEventData }
  | { type: "error"; data: { code: StreamErrorCode; message: string } }
  | {
      type: "verdict";
      data: {
        handle: string;
        sentenceIndex: number;
        level3: Exclude<Level3Verdict, "checking">;
        reason: Level3Reason | null;
      };
    }
  | { type: "done"; data: { answerId: string; cutOff: boolean } };

export type { AbstainReason, CitationView, Level3Reason, SentenceView };
/** A citation's level-3 state: the verdicts, `checking` while the judge runs. */
export type Level3 = Level3Verdict;

/**
 * An incremental parser of the answer stream. Feed it text as it arrives; it returns the events the
 * text completed. The stream is server-sent events with no event names: each `data:` line holds one
 * JSON chunk, and `data: [DONE]` ends it. A frame whose data is not JSON, fails the chunk schema or
 * has an unknown type is dropped, and so is a comment (the heartbeat).
 *
 * It remembers each sentence it has seen. The first `data-sentence` of an id is a `sentence`; the
 * same id again is one `verdict` per citation whose level 3 has settled since. A repeat that changes
 * anything else replaces the sentence wholesale.
 */
export class SseParser {
  private buffer = "";
  private answerId = "";
  private readonly sentences = new Map<string, SentenceView>();

  feed(chunk: string): QaStreamEvent[] {
    this.buffer += chunk;
    const out: QaStreamEvent[] = [];
    // A frame ends at a blank line. Accept LF, CRLF and CR line endings.
    const frames = this.buffer.split(/\r\n\r\n|\n\n|\r\r/);
    this.buffer = frames.pop() ?? "";
    for (const frame of frames) out.push(...this.adapt(frame));
    return out;
  }

  private adapt(frame: string): QaStreamEvent[] {
    const data = frameData(frame);
    if (data === null || data === "[DONE]") return [];
    let payload: unknown;
    try {
      payload = JSON.parse(data);
    } catch {
      return [];
    }
    // An unknown chunk type, or a chunk that fails its schema, is dropped.
    const parsed = qaStreamChunkSchema.safeParse(payload);
    if (!parsed.success) return [];
    const c = parsed.data;
    switch (c.type) {
      case "start":
        this.answerId = c.messageId;
        return [
          {
            type: "turn",
            data: {
              answerId: c.messageId,
              conversationId: c.messageMetadata.conversationId,
              turn: c.messageMetadata.turn,
            },
          },
        ];
      case "data-sources":
        return [{ type: "sources", data: c.data }];
      case "data-sentence":
        return this.sentence(c.id, c.data);
      case "data-abstain":
        return [{ type: "abstain", data: c.data }];
      case "error":
        return [{ type: "error", data: parseStreamError(c.errorText) }];
      case "finish":
        return [
          { type: "done", data: { answerId: this.answerId, cutOff: c.messageMetadata.cutOff } },
        ];
    }
  }

  private sentence(id: string, view: SentenceView): QaStreamEvent[] {
    const before = this.sentences.get(id);
    this.sentences.set(id, view);
    if (!before) return [{ type: "sentence", data: view }];
    // Only level 3 moved: say which citations settled. Anything else: the sentence replaces itself.
    const settled = view.citations.filter((c, i) => {
      const prior = before.citations[i];
      return prior && (prior.level3 !== c.level3 || prior.level3Reason !== c.level3Reason);
    });
    const onlyLevel3 =
      JSON.stringify(withLevel3Of(view, before)) === JSON.stringify(before) &&
      settled.every((c) => c.level3 !== "checking");
    if (!onlyLevel3) return [{ type: "sentence", data: view }];
    const events: QaStreamEvent[] = [];
    for (const c of settled) {
      if (c.level3 === "checking") continue;
      events.push({
        type: "verdict",
        data: {
          handle: c.handle,
          sentenceIndex: view.index,
          level3: c.level3,
          reason: c.level3Reason,
        },
      });
    }
    return events;
  }
}

/** The data of a frame: its `data:` lines joined, or null when it has none (a comment). */
function frameData(frame: string): string | null {
  const data: string[] = [];
  for (const line of frame.split(/\r\n|\n|\r/)) {
    if (line === "" || line.startsWith(":")) continue;
    const colon = line.indexOf(":");
    const field = colon === -1 ? line : line.slice(0, colon);
    let value = colon === -1 ? "" : line.slice(colon + 1);
    if (value.startsWith(" ")) value = value.slice(1);
    if (field === "data") data.push(value);
  }
  return data.length === 0 ? null : data.join("\n");
}

/** `view` with the level-3 fields of each citation taken from `from`. */
function withLevel3Of(view: SentenceView, from: SentenceView): SentenceView {
  return {
    ...view,
    citations: view.citations.map((c, i) => {
      const prior = from.citations[i];
      return prior ? { ...c, level3: prior.level3, level3Reason: prior.level3Reason } : c;
    }),
  };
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
  error: { code: StreamErrorCode; message: string } | null;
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
 * Posts a question and reads the answer stream. Resolves when the stream closes. Rejects with an
 * ApiError for a refusal that arrives before the stream starts (400, 403, 404, 409, 503); its
 * `code` is the registry error code, such as `turn-limit` or `turn-running`.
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
    const { code, message } = await readErrorEnvelope(response);
    throw new ApiError(message ?? `Request failed (${response.status})`, response.status, code);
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
