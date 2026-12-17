// The turn view model of the Q&A page: one question and its answer, as `TurnView` shows it, and the
// pure mapping from the chat's messages to turns (spec 029). The answer stream is read by the AI
// SDK's `useChat` (see qa-chat.ts); this module only reads the messages the SDK built.
//
// An assistant message carries the answer's parts in arrival order: `data-sources`, one
// `data-sentence` per sentence (sent again with the same id when a citation's level 3 settles, and
// the SDK replaces the part in place), `data-abstain`. Its metadata carries the conversation and
// turn (from `start`) and `cutOff` (from `finish`, so its presence says the stream finished).
import type {
  AbstainReason,
  AssistProfileId,
  CitationView,
  ConfirmationView,
  DisplayPart,
  GuardReason,
  Level3Reason,
  Level3Verdict,
  SentenceView,
  StreamErrorCode,
  TaintRecord,
  ToolStepView,
  UiIntentPart,
} from "@infra-plane/contracts";
import { isDeepEqualData } from "ai";
import type { QaUIMessage } from "./qa-message";

export type {
  AbstainReason,
  CitationView,
  ConfirmationView,
  DisplayPart,
  Level3Reason,
  SentenceView,
  ToolStepView,
};
/** A citation's level-3 state: the verdicts, `checking` while the judge runs. */
export type Level3 = Level3Verdict;

/** A stream error read from an `error` chunk: a registry code and its message. */
export interface StreamError {
  code: StreamErrorCode;
  message: string;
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
  abstain: {
    reason: AbstainReason;
    searched: string[];
    /** Why the guard held the message or answer back (spec 173); set with a guard-held reason. */
    guardReasons?: GuardReason[];
  } | null;
  /** The guard tainted this turn (spec 173 D7): what it flagged, in words. */
  guard?: TaintRecord;
  /** How many released sentences a late abstention took back. */
  retracted: number;
  error: StreamError | null;
  /** The model stopped at the answer length limit (FR-033). */
  cutOff: boolean;
  /**
   * streaming: parts still arrive. done: the stream ended with `finish` or with an `error` chunk.
   * interrupted: it ended with neither.
   */
  status: "streaming" | "done" | "interrupted";
  /**
   * The turn's tool calls, in call order, for the steps line. Set only when there are any, so a
   * turn without tools is the object it was before spec 038.
   */
  toolCalls?: ToolStepView[];
  /**
   * The display blocks of the answer, in the order asked, shown after its text. Set only when
   * there are any, so a turn without displays is the object it was before spec 039.
   */
  displays?: DisplayPart[];
  /**
   * The record write the assistant asked for this turn, as the stream last sent it. Set only when
   * there is one, so a turn without a confirmation is the object it was before spec 040.
   */
  confirmation?: ConfirmationView;
  /**
   * The page actions the assistant asked for this turn (spec 042), in call order. Set only when
   * there are any. The browser applies each once; the action line shows what came of it.
   */
  uiIntents?: UiIntentPart[];
  /** The view the question was asked on, from the stored answer (spec 042). Unset for a streamed turn. */
  profileId?: AssistProfileId;
  /** Level-3 phase of a turn loaded from the server; unset for a turn streamed in this page. */
  level3?: "pending" | "running" | "finished" | "deadline";
}

/** A citation whose level 3 never ended shows as not verified. */
function settleOpen(sentences: SentenceView[]): SentenceView[] {
  return sentences.map((s) => ({
    ...s,
    citations: s.citations.map((c) =>
      c.level3 === "checking"
        ? { ...c, level3: "not-verified" as const, level3Reason: "interrupted" as const }
        : c,
    ),
  }));
}

/** What the chat knows about one assistant message beyond its parts. */
export interface MessageContext {
  /** The `error` chunk the stream ended with, when it did. */
  streamError: StreamError | null;
  /** The chat is still receiving this message: it is the last one and the request is open. */
  live: boolean;
}

/** The text of a user message. */
export function questionOf(message: QaUIMessage): string {
  return message.parts.map((p) => (p.type === "text" ? p.text : "")).join("");
}

/**
 * The turn an assistant message is, with the question that opened it. Pure. Parts are read in
 * arrival order, so a late abstention takes back exactly the sentences released before it.
 */
export function turnFromMessage(
  key: string,
  question: string,
  message: QaUIMessage,
  ctx: MessageContext,
): TurnState {
  let searched: string[] = [];
  let timedOut: string[] = [];
  let failed: string[] = [];
  let sentences: SentenceView[] = [];
  let abstain: TurnState["abstain"] = null;
  let guard: TaintRecord | undefined;
  let retracted = 0;
  const toolCalls: ToolStepView[] = [];
  let displays: DisplayPart[] = [];
  let confirmation: ConfirmationView | undefined;
  const uiIntents: UiIntentPart[] = [];
  for (const part of message.parts) {
    switch (part.type) {
      case "data-sources":
        searched = part.data.searched;
        timedOut = part.data.timedOut;
        failed = part.data.failed;
        break;
      case "data-sentence":
        // A repeated index replaces the earlier sentence; the stream never reorders.
        sentences = [...sentences.filter((s) => s.index !== part.data.index), part.data].sort(
          (a, b) => a.index - b.index,
        );
        break;
      case "data-abstain":
        abstain = {
          reason: part.data.reason,
          searched: part.data.searched,
          ...(part.data.guardReasons ? { guardReasons: part.data.guardReasons } : {}),
        };
        if (part.data.retract) {
          // A late abstention retracts every released sentence of the turn.
          retracted += sentences.length;
          sentences = [];
          displays = [];
        }
        break;
      case "data-guard":
        guard = part.data;
        break;
      case "data-tool": {
        // One part per call id: the SDK replaces a running part with its settled one, and a
        // repeat here keeps the step where the call first appeared.
        const at = toolCalls.findIndex((c) => c.callId === part.data.callId);
        if (at >= 0) toolCalls[at] = part.data;
        else toolCalls.push(part.data);
        break;
      }
      case "data-display": {
        // Dedupe by display id: a block sent again replaces itself where it first appeared.
        const at = displays.findIndex((d) => d.id === part.data.id);
        if (at >= 0) displays[at] = part.data;
        else displays.push(part.data);
        break;
      }
      case "data-confirmation":
        // One confirmation a turn; a settled one sent again replaces the pending one.
        confirmation = part.data;
        break;
      case "data-ui-intent": {
        const at = uiIntents.findIndex((u) => u.callId === part.data.callId);
        if (at >= 0) uiIntents[at] = part.data;
        else uiIntents.push(part.data);
        break;
      }
      default:
        break;
    }
  }
  const finished = message.metadata?.cutOff !== undefined;
  const status: TurnState["status"] =
    finished || ctx.streamError ? "done" : ctx.live ? "streaming" : "interrupted";
  return {
    key,
    question,
    answerId: message.id,
    turn: message.metadata?.turn ?? null,
    searched,
    timedOut,
    failed,
    sentences: status === "streaming" ? sentences : settleOpen(sentences),
    abstain,
    retracted,
    error: ctx.streamError,
    cutOff: message.metadata?.cutOff === true,
    status,
    ...(guard ? { guard } : {}),
    ...(toolCalls.length > 0 ? { toolCalls } : {}),
    ...(displays.length > 0 ? { displays } : {}),
    ...(confirmation ? { confirmation } : {}),
    ...(uiIntents.length > 0 ? { uiIntents } : {}),
  };
}

/** What the chat knows about the request as a whole. */
export interface ChatContext {
  /** True while a request is open (`submitted` or `streaming`). */
  open: boolean;
  /** The stream errors the chat has seen, by assistant message id. */
  streamErrors: ReadonlyMap<string, StreamError>;
}

/**
 * The turns of a chat: each user message with the assistant message that answers it. A question the
 * server has not claimed yet (no assistant message, or one with no conversation in its metadata) is
 * not a turn, as before. Pure.
 */
export function turnsFromChat(messages: readonly QaUIMessage[], chat: ChatContext): TurnState[] {
  const turns: TurnState[] = [];
  let question: string | null = null;
  messages.forEach((m, i) => {
    if (m.role === "user") {
      question = questionOf(m);
      return;
    }
    if (m.role !== "assistant" || question === null || !m.metadata?.conversationId) return;
    turns.push(
      turnFromMessage(`live-${m.id}`, question, m, {
        streamError: chat.streamErrors.get(m.id) ?? null,
        live: chat.open && i === messages.length - 1,
      }),
    );
    question = null;
  });
  return turns;
}

/**
 * `next`, with every turn and sentence that did not change replaced by the one in `prev`. The SDK
 * hands out a new message on every write, even for a sentence sent again unchanged; sharing the
 * unchanged parts keeps React from re-rendering what did not change.
 */
export function stableTurns(prev: readonly TurnState[], next: readonly TurnState[]): TurnState[] {
  const before = new Map(prev.map((t) => [t.key, t]));
  const out = next.map((t) => {
    const old = before.get(t.key);
    if (!old) return t;
    if (isDeepEqualData(old, t)) return old;
    const sentences = t.sentences.map(
      (s) => old.sentences.find((o) => o.index === s.index && isDeepEqualData(o, s)) ?? s,
    );
    return { ...t, sentences };
  });
  return out.length === prev.length && out.every((t, i) => t === prev[i])
    ? (prev as TurnState[])
    : out;
}

/**
 * Past turns (stored on the server) and live turns (streamed in this page), in turn order. A live
 * turn wins over the stored copy of the same answer, so a turn still streaming keeps its live state.
 */
export function mergeTurns(
  past: readonly TurnState[],
  live: readonly TurnState[],
): readonly TurnState[] {
  const liveIds = new Set(live.map((t) => t.answerId));
  const storedView = new Map(past.map((t) => [t.answerId, t.profileId]));
  // A streamed turn carries no view of its own; the stored copy knows where it was asked.
  const withView = (t: TurnState): TurnState => {
    const profileId = t.profileId ?? storedView.get(t.answerId);
    return profileId === undefined || t.profileId !== undefined ? t : { ...t, profileId };
  };
  const order = (t: TurnState): number => t.turn ?? Number.MAX_SAFE_INTEGER;
  return [...past.filter((t) => !liveIds.has(t.answerId)), ...live.map(withView)].sort(
    (a, b) => order(a) - order(b),
  );
}

/** The state a citation counts as in the summary under an answer. */
export type SummaryState = "supported" | "unsupported" | "checking" | "stale" | "not-verified";

/**
 * What the line under an answer shows (spec 029 FR-006): the titles of the sources it cites, and
 * the citations counted by state. A citation counts once however many sentences carry it. It counts
 * as stale when the source's freshness is known to have moved and its verdict is supported; the
 * freshness is only known once a card of the answer has been opened. Pure.
 */
export function citationSummary(
  sentences: readonly SentenceView[],
  isStale: (handle: string) => boolean = () => false,
): { sources: string[]; counts: Partial<Record<SummaryState, number>> } {
  const seen = new Set<string>();
  const sources: string[] = [];
  const counts: Partial<Record<SummaryState, number>> = {};
  for (const s of sentences) {
    for (const c of s.citations) {
      if (seen.has(c.handle)) continue;
      seen.add(c.handle);
      if (c.title && !sources.includes(c.title)) sources.push(c.title);
      const state: SummaryState =
        c.level3 === "supported" && isStale(c.handle) ? "stale" : c.level3;
      counts[state] = (counts[state] ?? 0) + 1;
    }
  }
  return { sources, counts };
}
