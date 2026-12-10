import { type ChipFreshness, CitationChip } from "@infra-plane/ui/components/ds/citation-chip";
import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { Button } from "@infra-plane/ui/components/ui/button";
import { Label } from "@infra-plane/ui/components/ui/label";
import { Textarea } from "@infra-plane/ui/components/ui/textarea";
import { type FormEvent, Fragment, useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router";
import { useCsrf } from "~/components/vm-actions";
import { ApiError } from "~/lib/api";
import { renderInline } from "~/lib/inline-markdown";
import { loadFreshness } from "~/lib/qa-freshness";
import { reasonText } from "~/lib/qa-reason-text";
import { ask, loadHistory, stopHistory, useHistory, useTurns } from "~/lib/qa-session";
import type { AbstainReason, SentenceView, TurnState } from "~/lib/qa-stream";

const MAX_QUESTION = 2000;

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

export function TurnView({ turn }: { turn: TurnState }) {
  const freshness = useFreshness(turn.answerId);
  return (
    <article className="rounded-lg border p-4" data-slot="turn" data-status={turn.status}>
      <h2 className="text-sm font-medium text-muted-foreground">
        {turn.turn ? `Question ${turn.turn}` : "Question"}
      </h2>
      <p className="mt-1 whitespace-pre-wrap font-medium">{turn.question}</p>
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
      <SourcesLine turn={turn} />
      {/* One persistent node: mounted with the turn so a screen reader hears the text change. */}
      <p role="status" className="sr-only" data-slot="turn-announce">
        {turn.status !== "streaming" && turn.sentences.length > 0 ? "Answer finished." : ""}
      </p>
    </article>
  );
}

/** The question box and the turns of one conversation (null: a new one). */
export function QaConversation({ conversationId }: { conversationId: string | null }) {
  const csrf = useCsrf();
  const navigate = useNavigate();
  const turns = useTurns(conversationId);
  const historyStatus = useHistory(conversationId);
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<ReturnType<typeof refusalText> | null>(null);

  // Earlier turns come from the server on every visit. Turns streamed in this page session stay.
  useEffect(() => {
    if (!conversationId) return;
    void loadHistory(conversationId);
    return () => stopHistory(conversationId);
  }, [conversationId]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const text = question.trim();
    if (!text || busy) return;
    setBusy(true);
    setRefusal(null);
    try {
      const id = await ask(text, conversationId, csrf);
      setQuestion("");
      if (id !== conversationId) await navigate(`/ask/${encodeURIComponent(id)}`);
    } catch (err) {
      setRefusal(refusalText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section>
      <h1 className="text-2xl font-semibold">Ask</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        Answers cite the sources they draw on. Each citation shows whether it was checked.
      </p>
      <div className="mt-4 grid gap-4">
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
        {turns.map((t) => (
          <TurnView key={t.key} turn={t} />
        ))}
      </div>
      <form onSubmit={(e) => void submit(e)} className="mt-4 grid gap-2">
        <Label htmlFor="qa-question">{conversationId ? "Ask a follow-up" : "Ask a question"}</Label>
        <Textarea
          id="qa-question"
          value={question}
          maxLength={MAX_QUESTION}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void submit(e);
          }}
          placeholder="How do I restart demo-web?"
        />
        <div className="flex items-center gap-3">
          <Button type="submit" disabled={busy || question.trim() === ""}>
            {busy ? "Asking..." : "Ask"}
          </Button>
          {conversationId ? (
            <Button asChild variant="ghost">
              <Link to="/ask">New conversation</Link>
            </Button>
          ) : null}
        </div>
        {refusal ? (
          <p role="alert" className="text-sm text-destructive" data-slot="refusal">
            {refusal.text}{" "}
            {refusal.newConversation ? (
              <Link to="/ask" className="font-medium underline">
                New conversation
              </Link>
            ) : null}
          </p>
        ) : null}
      </form>
    </section>
  );
}
