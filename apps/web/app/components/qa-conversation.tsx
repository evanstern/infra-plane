import { useChat } from "@ai-sdk/react";
import { Conversation, type ConversationState } from "@infra-plane/ui/components/ai/conversation";
import {
  PromptInput,
  PromptInputFooter,
  PromptInputSubmit,
  PromptInputTextarea,
  PromptInputTools,
} from "@infra-plane/ui/components/ai/prompt-input";
import { AnswerSources } from "@infra-plane/ui/components/ds/answer-sources";
import { type ChipFreshness, CitationChip } from "@infra-plane/ui/components/ds/citation-chip";
import { DisplayBlock } from "@infra-plane/ui/components/ds/display-blocks";
import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { StepsLine } from "@infra-plane/ui/components/ds/tool-steps";
import { Button } from "@infra-plane/ui/components/ui/button";
import { Label } from "@infra-plane/ui/components/ui/label";
import {
  type FormEvent,
  Fragment,
  memo,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Link, useNavigate } from "react-router";
import { ViewMarker } from "~/components/assistant/now-looking-card";
import { useCsrf } from "~/components/vm-actions";
import { ApiError } from "~/lib/api";
import { renderInline } from "~/lib/inline-markdown";
import { ask, findChat, type QaChatEntry } from "~/lib/qa-chat";
import { loadFreshness } from "~/lib/qa-freshness";
import { reasonText } from "~/lib/qa-reason-text";
import { loadHistory, stopHistory, useHistory, usePastTurns } from "~/lib/qa-session";
import {
  type AbstainReason,
  citationSummary,
  mergeTurns,
  type SentenceView,
  stableTurns,
  type TurnState,
  turnsFromChat,
} from "~/lib/qa-turn";

const MAX_QUESTION = 2000;

/** A one-line "Now looking at: <view>" marker kept before a turn (panel only). */
export interface TurnMarker {
  beforeTurn: number;
  name: string;
}

/** A leading list marker: a bullet or a number. Group 1 is the marker. */
const LIST_MARKER = /^([-*+]|\d+[.)])\s+/;

const ABSTAIN_TEXT: Record<AbstainReason, string> = {
  "no-hits": "No source supports an answer to this question.",
  "no-support": "The sources searched do not support an answer.",
  "all-citations-failed": "Every citation the draft answer made failed its checks.",
  uncited: "The draft answer made claims without citing a source.",
  "sources-down": "No source could be reached, so no model was asked.",
};

/** The text of a refusal that arrives before the stream starts. */
export function refusalText(err: unknown): { text: string; newConversation: boolean } {
  if (err instanceof ApiError && err.code === "turn-limit") {
    return {
      text: "This conversation reached its turn limit. Start a new conversation to keep asking.",
      newConversation: true,
    };
  }
  if (err instanceof ApiError && err.code === "turn-running") {
    return {
      text: "A turn is still running in this conversation. Wait for it to finish, then ask again.",
      newConversation: false,
    };
  }
  return { text: err instanceof Error ? err.message : "Unexpected error", newConversation: false };
}

/**
 * Freshness of one answer's citations, fetched the first time any hover card of the answer opens.
 * The result is cached per answer for the page session. A failure leaves every chip as it was.
 */
function useFreshness(answerId: string | null): {
  onOpen: () => void;
  of: (handle: string) => ChipFreshness | null;
} {
  const [byHandle, setByHandle] = useState<Awaited<ReturnType<typeof loadFreshness>>>(null);
  const onOpen = useCallback(() => {
    if (!answerId || byHandle) return;
    void loadFreshness(answerId).then((m) => {
      if (m) setByHandle(m);
    });
  }, [answerId, byHandle]);
  const of = (handle: string): ChipFreshness | null => {
    const e = byHandle?.get(handle);
    if (!e) return null;
    return {
      state: e.state,
      cited: e.cited,
      current: e.current.known ? e.current.version : null,
      basis: e.versionBasis,
    };
  };
  return { onOpen, of };
}

/** A sentence with each `[Sn]` marker replaced by its chip. Cited chunks never marked in the text follow. */
export function SentenceText({
  sentence,
  answerId = null,
  freshness,
}: {
  sentence: SentenceView;
  answerId?: string | null;
  /** The answer's freshness, lifted by `TurnView` so one fetch serves every sentence. */
  freshness?: ReturnType<typeof useFreshness>;
}) {
  const own = useFreshness(freshness ? null : answerId);
  const fresh = freshness ?? own;
  const byHandle = new Map(sentence.citations.map((c) => [c.handle, c]));
  const used = new Set<string>();
  const lead = sentence.heading ? null : LIST_MARKER.exec(sentence.text);
  const body = lead ? sentence.text.slice(lead[0].length) : sentence.text;
  const parts = body.split(/(\[S\d+\])/);
  const chip = (handle: string) => {
    const c = byHandle.get(handle);
    if (!c) return null;
    used.add(handle);
    return (
      <CitationChip
        key={`${handle}-${used.size}`}
        handle={c.handle}
        state={c.level3}
        snippet={c.snippet}
        source={`${c.source}: ${c.title}`}
        version={c.ref.version}
        kind={c.kind}
        updatedAt={c.updatedAt}
        href={c.ref.url ?? undefined}
        onOpen={answerId ? fresh.onOpen : undefined}
        freshness={fresh.of(c.handle)}
        reason={reasonText(c.level3Reason)}
      />
    );
  };
  const content = (
    <>
      {parts.map((part, i) => {
        const m = /^\[(S\d+)\]$/.exec(part);
        // biome-ignore lint/suspicious/noArrayIndexKey: the split is positional and never reorders
        return <Fragment key={i}>{m?.[1] ? chip(m[1]) : renderInline(part)}</Fragment>;
      })}
      {sentence.citations.filter((c) => !used.has(c.handle)).map((c) => chip(c.handle))}
      {sentence.uncited && !sentence.heading ? (
        <>
          {" "}
          <StatusBadge family="Marker" state="uncited" />
        </>
      ) : null}
    </>
  );
  if (sentence.heading) {
    return (
      <span
        data-slot="section-label"
        data-index={sentence.index}
        className="mt-3 block text-sm font-semibold text-muted-foreground"
      >
        {content}
      </span>
    );
  }
  if (lead) {
    const bullet = /^\d/.test(lead[1] ?? "") ? (lead[1] ?? "") : "\u2022";
    return (
      <span data-slot="sentence" data-index={sentence.index}>
        <span data-slot="list-item" className="flex gap-2 pl-2">
          <span aria-hidden="true" className="shrink-0 text-muted-foreground">
            {bullet}
          </span>
          <span>{content}</span>
        </span>
      </span>
    );
  }
  return (
    <span data-slot="sentence" data-index={sentence.index}>
      {content}{" "}
    </span>
  );
}

function SourcesLine({ turn }: { turn: TurnState }) {
  const searched = turn.abstain?.searched.length ? turn.abstain.searched : turn.searched;
  if (searched.length === 0 && turn.timedOut.length === 0 && turn.failed.length === 0) return null;
  return (
    <div className="mt-3 space-y-0.5 text-xs text-muted-foreground" data-slot="sources">
      <p data-slot="sources-searched">
        Sources searched: {searched.length ? searched.join(", ") : "none"}
      </p>
      {turn.timedOut.length ? (
        <p data-slot="sources-timed-out">Did not respond in time: {turn.timedOut.join(", ")}</p>
      ) : null}
      {turn.failed.length ? (
        <p data-slot="sources-failed">Could not be reached: {turn.failed.join(", ")}</p>
      ) : null}
    </div>
  );
}

export const TurnView = memo(function TurnView({ turn }: { turn: TurnState }) {
  const freshness = useFreshness(turn.answerId);
  const summary = citationSummary(
    turn.sentences,
    (handle) => freshness.of(handle)?.state === "stale",
  );
  return (
    <article className="rounded-lg border p-4" data-slot="turn" data-status={turn.status}>
      <h2 className="text-sm font-medium text-muted-foreground">
        {turn.turn ? `Question ${turn.turn}` : "Question"}
      </h2>
      <p className="mt-1 whitespace-pre-wrap font-medium">{turn.question}</p>
      {turn.toolCalls ? <StepsLine className="mt-3 mb-0" steps={turn.toolCalls} /> : null}
      <div className="mt-3 max-w-answer text-md leading-answer">
        {turn.sentences.map((s) => (
          <SentenceText key={s.index} sentence={s} answerId={turn.answerId} freshness={freshness} />
        ))}
        {turn.status === "streaming" && turn.sentences.length === 0 && !turn.abstain ? (
          <p role="status" className="text-sm text-muted-foreground">
            Searching sources...
          </p>
        ) : null}
      </div>
      {turn.displays ? (
        <div data-slot="displays" className="mt-3 grid max-w-answer gap-3">
          {turn.displays.map((d) => (
            <DisplayBlock key={d.id} part={d} />
          ))}
        </div>
      ) : null}
      {turn.cutOff && turn.sentences.length > 0 ? (
        <p role="status" className="mt-2 text-sm text-muted-foreground" data-slot="cut-off">
          This answer was cut off at the length limit. Ask a follow-up to continue.
        </p>
      ) : null}
      {turn.retracted > 0 ? (
        <p role="status" className="mt-2 text-sm font-medium" data-slot="retracted">
          Retracted: {turn.retracted} {turn.retracted === 1 ? "sentence was" : "sentences were"}{" "}
          taken back because no citation held up.
        </p>
      ) : null}
      {turn.abstain ? (
        <p role="status" className="mt-2 text-sm" data-slot="abstain">
          <span className="font-medium">No answer.</span> {ABSTAIN_TEXT[turn.abstain.reason]}
        </p>
      ) : null}
      {turn.error ? (
        <p role="alert" className="mt-2 text-sm text-destructive" data-slot="turn-error">
          {turn.error.code === "model-unavailable"
            ? "The language model is unavailable."
            : "The turn failed."}{" "}
          {turn.error.message}
        </p>
      ) : null}
      {turn.status === "interrupted" ? (
        <p role="alert" className="mt-2 text-sm text-destructive" data-slot="interrupted">
          The connection ended before the answer finished. Open citations show as not verified.
        </p>
      ) : null}
      <AnswerSources sources={summary.sources} counts={summary.counts} />
      <SourcesLine turn={turn} />
      {/* One persistent node: mounted with the turn so a screen reader hears the text change. */}
      <p role="status" className="sr-only" data-slot="turn-announce">
        {turn.status !== "streaming" && turn.sentences.length > 0 ? "Answer finished." : ""}
      </p>
    </article>
  );
});

/** The history lines and the turns of one conversation. */
function Turns({
  turns,
  conversationId,
  markers = [],
}: {
  turns: readonly TurnState[];
  conversationId: string | null;
  markers?: readonly TurnMarker[];
}) {
  const historyStatus = useHistory(conversationId);
  return (
    <div className="grid gap-4 pt-4">
      {conversationId && historyStatus === "loading" && turns.length === 0 ? (
        <p className="text-sm text-muted-foreground" data-slot="history-loading">
          Loading earlier turns...
        </p>
      ) : null}
      {conversationId && historyStatus === "error" ? (
        <p role="alert" className="text-sm text-destructive" data-slot="history-error">
          Earlier turns of this conversation could not be loaded. You can still ask a follow-up.
        </p>
      ) : null}
      {turns.map((t, i) => (
        <Fragment key={t.key}>
          {markers
            .filter((m) => m.beforeTurn === i)
            .map((m) => (
              <ViewMarker key={`marker-${m.beforeTurn}`} name={m.name} />
            ))}
          <TurnView turn={t} />
        </Fragment>
      ))}
    </div>
  );
}

/** The turns streamed through a chat, merged over the stored ones. Reads the chat with `useChat`. */
function LiveTurns({
  entry,
  past,
  conversationId,
  markers,
  onStreamingChange,
}: {
  entry: QaChatEntry;
  past: readonly TurnState[];
  conversationId: string | null;
  markers?: readonly TurnMarker[];
  onStreamingChange?: (streaming: boolean) => void;
}) {
  const { messages, status, error } = useChat({ chat: entry.chat });
  const streaming = status === "submitted" || status === "streaming";
  useEffect(() => {
    onStreamingChange?.(streaming);
  }, [streaming, onStreamingChange]);
  const previous = useRef<TurnState[]>([]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: status and error mark when streamErrors may have changed
  const live = useMemo(() => {
    const next = stableTurns(
      previous.current,
      turnsFromChat(messages, {
        open: status === "submitted" || status === "streaming",
        streamErrors: entry.streamErrors,
      }),
    );
    previous.current = next;
    return next;
  }, [messages, status, error, entry]);
  const turns = useMemo(() => mergeTurns(past, live), [past, live]);
  return <Turns turns={turns} conversationId={conversationId} markers={markers} />;
}

/** What the panel's slots are told: where the reader is, and how to fill the prompt field. */
export interface PanelState {
  atBottom: boolean;
  scrollToBottom: () => void;
  streaming: boolean;
  fill: (text: string) => void;
}

/** What the assistant panel adds around the conversation (spec 033). The Ask screen passes none. */
export interface PanelSlots {
  /** The one-line "Now looking at" markers, each before the turn at `beforeTurn`. */
  markers?: readonly TurnMarker[];
  /** After the last turn, inside the scroll area: the "Here I can" and "Now looking at" cards. */
  end?: (state: PanelState) => ReactNode;
  /** Above the prompt field. Told where the reader is and whether an answer streams. */
  aboveInput?: (state: PanelState) => ReactNode;
  /** The prompt field, so the panel can move focus to it. */
  promptRef?: RefObject<HTMLTextAreaElement | null>;
  /** Starts a new conversation, for the turn-limit refusal's link. */
  onNewConversation?: () => void;
}

/**
 * The conversation column of the Ask screen: the heading, the turns in a scroll area that follows
 * the stream while the reader is at the bottom, and the prompt docked below. `null` is a new
 * conversation. The History rail lives beside it, in `AskScreen`.
 */
export function QaConversation({
  conversationId,
  railToggle,
  onTurnClaimed,
  variant = "ask",
  panel,
  incoming = null,
  onIncomingTaken,
}: {
  conversationId: string | null;
  /** Shown beside the heading on a narrow screen: the button that opens the rail. */
  railToggle?: ReactNode;
  /** Called with the conversation id once the server has claimed a turn. */
  onTurnClaimed?: (conversationId: string) => void;
  /**
   * `panel` is the assistant panel's column (spec 033): no heading, and the address never moves
   * when a new conversation is claimed. The turns, streaming and citations are the same code.
   */
  variant?: "ask" | "panel";
  panel?: PanelSlots;
  /** A question to ask on arrival, handed over by the command bar. Asked once per `id`. */
  incoming?: { id: number; text: string } | null;
  onIncomingTaken?: (id: number) => void;
}) {
  const inPanel = variant === "panel";
  const csrf = useCsrf();
  const navigate = useNavigate();
  const ownPromptRef = useRef<HTMLTextAreaElement | null>(null);
  const promptRef = panel?.promptRef ?? ownPromptRef;
  const [scroll, setScroll] = useState<ConversationState>({
    atBottom: true,
    scrollToBottom: () => {},
  });
  const [streaming, setStreaming] = useState(false);
  const past = usePastTurns(conversationId);
  // The chat this page asked through. Found in the registry for a conversation asked about before;
  // held here for a new one until the address moves. Never created while rendering.
  const [asked, setAsked] = useState<QaChatEntry | null>(null);
  const entry =
    (conversationId ? findChat(conversationId) : undefined) ??
    (asked && (conversationId === null || asked.conversationId === conversationId) ? asked : null);
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<ReturnType<typeof refusalText> | null>(null);

  // Earlier turns come from the server on every visit. Turns streamed in this page session stay.
  useEffect(() => {
    if (!conversationId) return;
    void loadHistory(conversationId);
    return () => stopHistory(conversationId);
  }, [conversationId]);

  async function send(raw: string) {
    const text = raw.trim();
    if (!text || busy) return;
    setBusy(true);
    setRefusal(null);
    try {
      const chat = await ask(text, conversationId, csrf, entry);
      const id = chat.conversationId ?? conversationId;
      setAsked(chat);
      setQuestion("");
      if (id) onTurnClaimed?.(id);
      if (!inPanel && id && id !== conversationId) {
        await navigate(`/ask/${encodeURIComponent(id)}`);
      }
    } catch (err) {
      setRefusal(refusalText(err));
    } finally {
      setBusy(false);
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    void send(question);
  }

  // A question handed over by the command bar (spec 035 D3) is asked once, as soon as this
  // conversation is up.
  const takenAsk = useRef<number | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: only a new handed-over question counts
  useEffect(() => {
    if (!incoming || takenAsk.current === incoming.id) return;
    takenAsk.current = incoming.id;
    onIncomingTaken?.(incoming.id);
    void send(incoming.text);
  }, [incoming?.id]);

  const fill = (text: string) => {
    setQuestion(text);
    promptRef.current?.focus();
  };
  const panelState: PanelState = {
    atBottom: scroll.atBottom,
    scrollToBottom: scroll.scrollToBottom,
    streaming,
    fill,
  };
  const fieldId = inPanel ? "assistant-question" : "qa-question";
  const column = inPanel ? "w-full px-3.5" : "mx-auto w-full max-w-2xl px-4";

  return (
    <section className="flex h-full min-h-0 min-w-0 flex-col bg-bg-panel">
      {inPanel ? null : (
        <header className="flex-none border-b py-3">
          <div className="mx-auto flex w-full max-w-2xl items-start gap-3 px-4">
            {railToggle}
            <div className="min-w-0">
              <h1 className="text-2xl font-semibold">Ask</h1>
              <p className="mt-1 text-sm text-muted-foreground">
                Answers cite the sources they draw on. Each citation shows whether it was checked.
              </p>
            </div>
          </div>
        </header>
      )}
      <Conversation
        label="Conversation"
        onScrollState={inPanel ? setScroll : undefined}
        hideScrollButton={inPanel}
      >
        <div className={inPanel ? "w-full px-3.5 pb-4" : "mx-auto w-full max-w-2xl px-4 pb-4"}>
          {entry ? (
            <LiveTurns
              entry={entry}
              past={past}
              conversationId={conversationId}
              markers={panel?.markers}
              onStreamingChange={inPanel ? setStreaming : undefined}
            />
          ) : (
            <Turns turns={past} conversationId={conversationId} markers={panel?.markers} />
          )}
          {inPanel && panel?.end ? <div className="pt-4">{panel.end(panelState)}</div> : null}
        </div>
      </Conversation>
      <div className="flex-none border-t py-3">
        {inPanel ? panel?.aboveInput?.(panelState) : null}
        <PromptInput onSubmit={submit} className={column}>
          <Label htmlFor={fieldId} className={inPanel ? "sr-only" : undefined}>
            {inPanel ? "Ask the assistant" : conversationId ? "Ask a follow-up" : "Ask a question"}
          </Label>
          <PromptInputTextarea
            id={fieldId}
            ref={promptRef}
            value={question}
            maxLength={MAX_QUESTION}
            onChange={(e) => setQuestion(e.target.value)}
            aria-describedby={`${fieldId}-hint`}
            className="field-sizing-content max-h-40 min-h-14 resize-none"
            placeholder={inPanel ? "Ask a question" : "How do I restart demo-web?"}
          />
          <PromptInputFooter className={inPanel ? "justify-end" : undefined}>
            <p
              id={`${fieldId}-hint`}
              className={inPanel ? "sr-only" : "text-sm text-muted-foreground max-sm:sr-only"}
            >
              Ctrl or Cmd+Enter to send
            </p>
            <PromptInputTools>
              {conversationId && !inPanel ? (
                <Button asChild variant="ghost">
                  <Link to="/ask">New conversation</Link>
                </Button>
              ) : null}
              <PromptInputSubmit disabled={busy || question.trim() === ""}>
                {busy ? "Asking..." : "Ask"}
              </PromptInputSubmit>
            </PromptInputTools>
          </PromptInputFooter>
          {refusal ? (
            <p role="alert" className="text-sm text-destructive" data-slot="refusal">
              {refusal.text}{" "}
              {refusal.newConversation && inPanel && panel?.onNewConversation ? (
                <button
                  type="button"
                  className="font-medium underline"
                  onClick={panel.onNewConversation}
                >
                  New conversation
                </button>
              ) : refusal.newConversation ? (
                <Link to="/ask" className="font-medium underline">
                  New conversation
                </Link>
              ) : null}
            </p>
          ) : null}
        </PromptInput>
      </div>
    </section>
  );
}
