import { useChat } from "@ai-sdk/react";
import type { AssistProfileId } from "@infra-plane/contracts";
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
import { DisplayBlock, type PlanHooks } from "@infra-plane/ui/components/ds/display-blocks";
import { PlanBlock } from "@infra-plane/ui/components/ds/plan-block";
import {
  type DisagreementSide,
  ProvenanceMark,
  SourcesDisagreeMark,
} from "@infra-plane/ui/components/ds/provenance";
import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { StepsLine } from "@infra-plane/ui/components/ds/tool-steps";
import { ViewActionLine } from "@infra-plane/ui/components/ds/view-action-line";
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
import { Link, useInRouterContext, useNavigate } from "react-router";
import { ViewMarker } from "~/components/assistant/now-looking-card";
import { CaptureFlow } from "~/components/capture/capture-flow";
import { MakeEvalCaseButton } from "~/components/evals/make-eval-case";
import { TurnConfirmation } from "~/components/qa-confirmation";
import { useCsrf } from "~/components/vm-actions";
import {
  ApiError,
  applyPlan,
  decidePlan,
  gateRefusalText,
  getPlan,
  openResearchItem,
  type PlanDetail,
} from "~/lib/api";
import { PROFILE_NAMES } from "~/lib/assist";
import { renderInline } from "~/lib/inline-markdown";
import { displaySourceName, engineAddress, useEngineNames } from "~/lib/personal-sources";
import { ask, findChat, type QaChatEntry } from "~/lib/qa-chat";
import { loadFreshness } from "~/lib/qa-freshness";
import { fullFromDetail, PLAN_MOVED, planNow, readablePlanIds } from "~/lib/qa-plans";
import { ABSTAIN_TEXT, reasonText } from "~/lib/qa-reason-text";
import { loadHistory, stopHistory, useHistory, usePastTurns } from "~/lib/qa-session";
import {
  citationSummary,
  type DisplayPart,
  mergeTurns,
  type SentenceView,
  stableTurns,
  type TurnState,
  turnsFromChat,
} from "~/lib/qa-turn";
import { applyUiIntent, undoUiIntent, useIntentOutcome } from "~/lib/ui-intents";
import { useNowMs } from "~/lib/use-now";

const MAX_QUESTION = 2000;

/** A one-line "Now looking at: <view>" marker kept before a turn (panel only). */
export interface TurnMarker {
  beforeTurn: number;
  name: string;
}

/** A leading list marker: a bullet or a number. Group 1 is the marker. */
const LIST_MARKER = /^([-*+]|\d+[.)])\s+/;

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

/** One side of a sentence's disagreement, from the citation that carries its excerpt. */
function sideOf(c: SentenceView["citations"][number]): DisagreementSide {
  return {
    handle: c.handle,
    source: `${displaySourceName(c.source)}: ${c.title}`,
    version: c.ref.version,
    updatedAt: c.updatedAt,
    kind: c.kind,
    snippet: c.snippet,
  };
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
        source={`${displaySourceName(c.source)}: ${c.title}`}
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
  const sideA = sentence.disagreement ? byHandle.get(sentence.disagreement.a) : undefined;
  const sideB = sentence.disagreement ? byHandle.get(sentence.disagreement.b) : undefined;
  const disagreement =
    sentence.disagreement && sideA && sideB
      ? { a: sideOf(sideA), b: sideOf(sideB), live: sentence.disagreement.live }
      : null;
  const content = (
    <>
      {parts.map((part, i) => {
        const m = /^\[(S\d+)\]$/.exec(part);
        // biome-ignore lint/suspicious/noArrayIndexKey: the split is positional and never reorders
        return <Fragment key={i}>{m?.[1] ? chip(m[1]) : renderInline(part)}</Fragment>;
      })}
      {sentence.citations.filter((c) => !used.has(c.handle)).map((c) => chip(c.handle))}
      {!sentence.heading && sentence.provenance ? (
        <>
          {" "}
          <ProvenanceMark value={sentence.provenance} />
        </>
      ) : null}
      {disagreement ? <SourcesDisagreeMark {...disagreement} /> : null}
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

/** A source's name; an engine's name links to its page (spec 082 D12). Built-in sources stay plain. */
function SourceName({
  name,
  engines,
  personal,
  inRouter,
}: {
  name: string;
  engines: readonly string[];
  personal: readonly string[];
  inRouter: boolean;
}) {
  const suffix = personal.includes(name) ? " (personal)" : "";
  if (!engines.includes(name)) return <>{`${displaySourceName(name)}${suffix}`}</>;
  const to = engineAddress(name);
  return (
    <>
      {inRouter ? (
        <Link to={to} className="underline underline-offset-2" data-slot="engine-link">
          {name}
        </Link>
      ) : (
        <a href={to} className="underline underline-offset-2" data-slot="engine-link">
          {name}
        </a>
      )}
      {suffix}
    </>
  );
}

function joined(items: readonly React.ReactNode[]): React.ReactNode {
  return items.map((item, i) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: a fixed list of names, in order
    <Fragment key={i}>
      {i > 0 ? ", " : null}
      {item}
    </Fragment>
  ));
}

function SourcesLine({ turn }: { turn: TurnState }) {
  // Which sources are engines, and which are personal, come from the configured engines, not from the turn.
  const { all: engines, personal } = useEngineNames();
  const inRouter = useInRouterContext();
  const searched = turn.abstain?.searched.length ? turn.abstain.searched : turn.searched;
  if (searched.length === 0 && turn.timedOut.length === 0 && turn.failed.length === 0) return null;
  const name = (n: string) => (
    <SourceName name={n} engines={engines} personal={personal} inRouter={inRouter} />
  );
  // An engine that was routed but did not answer is named under "Not searched" with its reason; a
  // built-in source keeps the two lines it always had.
  const isEngine = (n: string) => engines.includes(n);
  const timedOutPlain = turn.timedOut.filter((n) => !isEngine(n));
  const failedPlain = turn.failed.filter((n) => !isEngine(n));
  const notSearched = [
    ...turn.timedOut.filter(isEngine).map((n) => ({ n, reason: "did not answer in time" })),
    ...turn.failed
      .filter((n) => isEngine(n) && !turn.timedOut.includes(n))
      .map((n) => ({ n, reason: "failed" })),
  ];
  return (
    <div className="mt-3 space-y-0.5 text-xs text-muted-foreground" data-slot="sources">
      <p data-slot="sources-searched">
        Sources searched: {searched.length ? joined(searched.map(name)) : "none"}
      </p>
      {notSearched.length ? (
        <p data-slot="sources-not-searched">
          Not searched:{" "}
          {joined(
            notSearched.map(({ n, reason }) => (
              <>
                {name(n)} ({reason})
              </>
            )),
          )}
        </p>
      ) : null}
      {timedOutPlain.length ? (
        <p data-slot="sources-timed-out">
          Did not respond in time: {joined(timedOutPlain.map(name))}
        </p>
      ) : null}
      {failedPlain.length ? (
        <p data-slot="sources-failed">Could not be reached: {joined(failedPlain.map(name))}</p>
      ) : null}
    </div>
  );
}

const message = (e: unknown): string => (e instanceof Error ? e.message : "Unexpected error");

/**
 * The display blocks of a turn that holds a plan (spec 040). The plan block approves and rejects
 * through the plan endpoints with `via: chat`, sending the version it showed; each plan is read
 * again from the server so a reloaded answer shows the plan as it is now. Approve and run
 * and Run now make the apply call here too (ADR-0130). Used only for a turn with a plan block, so other turns need no router context.
 */
function PlanDisplays({ displays }: { displays: readonly DisplayPart[] }) {
  const csrf = useCsrf();
  const nowMs = useNowMs();
  const [details, setDetails] = useState<Record<string, PlanDetail>>({});
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [errors, setErrors] = useState<Record<string, string | null>>({});
  // Why the apply half of an Approve and run was refused; the approval stands (ADR-0130).
  const [refusals, setRefusals] = useState<Record<string, string | null>>({});
  // Plans a run was asked for from here: read again every 2 s until they settle, so the block shows
  // its steps as they go (the apply call returns only when the run ends).
  const [running, setRunning] = useState<Record<string, boolean>>({});
  const ids = readablePlanIds(displays);
  const key = ids.join("|");

  const read = useCallback(async (id: string) => {
    try {
      const d = await getPlan(id);
      setDetails((prev) => ({ ...prev, [id]: d }));
    } catch (e) {
      // The block keeps the payload it was drawn from; say so only where it matters.
      setErrors((prev) => ({ ...prev, [id]: message(e) }));
    }
  }, []);

  useEffect(() => {
    for (const id of key.split("|").filter(Boolean)) void read(id);
  }, [key, read]);

  const runningKey = ids
    .filter((id) => running[id] === true || details[id]?.status === "applying")
    .join("|");
  useEffect(() => {
    if (!runningKey) return;
    const timer = setInterval(() => {
      for (const id of runningKey.split("|")) void read(id);
    }, 2000);
    return () => clearInterval(timer);
  }, [runningKey, read]);

  const decide = useCallback(
    async (id: string, decision: "approve" | "reject", version: number) => {
      setBusy((p) => ({ ...p, [id]: true }));
      setErrors((p) => ({ ...p, [id]: null }));
      try {
        await decidePlan(id, decision, version, csrf, "chat");
        await read(id);
      } catch (e) {
        if (e instanceof ApiError && (e.code === "stale-version" || e.status === 409)) {
          await read(id);
          setErrors((p) => ({ ...p, [id]: PLAN_MOVED }));
        } else {
          setErrors((p) => ({ ...p, [id]: message(e) }));
        }
      } finally {
        setBusy((p) => ({ ...p, [id]: false }));
      }
    },
    [csrf, read],
  );

  /** Approve, then apply: the two gate calls, in order. A refused apply leaves the plan approved. */
  const approveAndRun = useCallback(
    async (id: string, version: number) => {
      setBusy((p) => ({ ...p, [id]: true }));
      setErrors((p) => ({ ...p, [id]: null }));
      setRefusals((p) => ({ ...p, [id]: null }));
      try {
        await decidePlan(id, "approve", version, csrf, "chat");
      } catch (e) {
        if (e instanceof ApiError && (e.code === "stale-version" || e.status === 409)) {
          await read(id);
          setErrors((p) => ({ ...p, [id]: PLAN_MOVED }));
        } else {
          setErrors((p) => ({ ...p, [id]: message(e) }));
        }
        setBusy((p) => ({ ...p, [id]: false }));
        return;
      }
      setRunning((p) => ({ ...p, [id]: true }));
      try {
        await applyPlan(id, csrf);
      } catch (e) {
        setRefusals((p) => ({ ...p, [id]: gateRefusalText(e) }));
      } finally {
        setRunning((p) => ({ ...p, [id]: false }));
        await read(id);
        setBusy((p) => ({ ...p, [id]: false }));
      }
    },
    [csrf, read],
  );

  const run = useCallback(
    async (id: string) => {
      setBusy((p) => ({ ...p, [id]: true }));
      setRefusals((p) => ({ ...p, [id]: null }));
      setRunning((p) => ({ ...p, [id]: true }));
      try {
        await applyPlan(id, csrf);
      } catch (e) {
        setRefusals((p) => ({ ...p, [id]: gateRefusalText(e) }));
      } finally {
        setRunning((p) => ({ ...p, [id]: false }));
        await read(id);
        setBusy((p) => ({ ...p, [id]: false }));
      }
    },
    [csrf, read],
  );

  const versionOf = (id: string): number => {
    const d = details[id];
    if (d) return d.version;
    for (const p of displays) {
      const pl = p.payload as { planId?: string; version?: number };
      if (p.kind === "plan" && pl.planId === id && typeof pl.version === "number")
        return pl.version;
    }
    return 1;
  };

  const hooks: PlanHooks = {
    nowMs,
    currentOf: (id) => {
      const d = details[id];
      return d ? planNow(d) : null;
    },
    busyOf: (id) => busy[id] === true,
    errorOf: (id) => errors[id] ?? null,
    onApprove: (id, version) => void decide(id, "approve", version),
    onApproveAndRun: (id, version) => void approveAndRun(id, version),
    onRun: (id) => void run(id),
    refusalOf: (id) => refusals[id] ?? null,
    onReject: (id) => void decide(id, "reject", versionOf(id)),
    onOpenRow: (id) => void read(id),
    rowBody: (id) => {
      const d = details[id];
      const row = displays.find(
        (p) => p.kind === "plan" && (p.payload as { planId?: string }).planId === id,
      );
      if (!d || !row) return null;
      const payload = row.payload as { title: string; planPath: string };
      return (
        <PlanBlock
          plan={fullFromDetail(payload.title, payload.planPath, d)}
          current={planNow(d)}
          nowMs={nowMs}
          busy={busy[id] === true}
          error={errors[id] ?? null}
          onApprove={(v) => void decide(id, "approve", v)}
          onApproveAndRun={(v) => void approveAndRun(id, v)}
          onRun={() => void run(id)}
          runRefusal={refusals[id] ?? null}
          onReject={() => void decide(id, "reject", d.version)}
        />
      );
    },
  };
  return (
    <>
      {displays.map((d) => (
        <DisplayBlock key={d.id} part={d} context={{ plan: hooks }} />
      ))}
    </>
  );
}

/** The view action line of one applied (or refused) page action, with its Undo. */
function IntentLine({ outcomeKey }: { outcomeKey: string }) {
  const outcome = useIntentOutcome(outcomeKey);
  if (!outcome) return null;
  return (
    <ViewActionLine
      text={outcome.text}
      state={outcome.state}
      onUndo={outcome.undo ? () => undoUiIntent(outcomeKey) : undefined}
    />
  );
}

/**
 * "Open a research item" on an abstained answer (spec 072 D5): one click puts the question, the
 * sources searched and the reason in the inbox. It is the operator's own inbox, so there is no
 * confirmation; asking twice opens one item.
 */
function OpenResearch({ answerId }: { answerId: string }) {
  const csrf = useCsrf();
  const [state, setState] = useState<
    | { step: "idle" }
    | { step: "busy" }
    | { step: "opened"; href: string }
    | { step: "failed"; text: string }
  >({ step: "idle" });
  async function open() {
    setState({ step: "busy" });
    try {
      const out = await openResearchItem(answerId, csrf);
      setState({ step: "opened", href: out.href });
    } catch (e) {
      setState({
        step: "failed",
        text: e instanceof ApiError ? (e.detail ?? e.message) : message(e),
      });
    }
  }
  return (
    <div data-slot="open-research" className="mt-2 text-sm">
      {state.step === "opened" ? (
        <p role="status" className="m-0">
          Research item opened.{" "}
          <Link to={state.href} className="font-medium underline underline-offset-2">
            See it in the inbox
          </Link>
        </p>
      ) : (
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={state.step === "busy"}
          onClick={() => void open()}
        >
          {state.step === "busy" ? "Opening..." : "Open a research item"}
        </Button>
      )}
      {state.step === "failed" ? (
        <p role="alert" className="mt-1 mb-0 text-destructive">
          {state.text}
        </p>
      ) : null}
    </div>
  );
}

/**
 * "Make eval case" on a finished turn and on each tool step the guard or policy refused (spec 176
 * D3). The draft is a record; nothing reaches a set file until the operator adds it there.
 */
function EvalCaseActions({
  answerId,
  steps,
}: {
  answerId: string;
  steps: readonly { callId: string; operation: string; state: string }[];
}) {
  const refused = steps.filter((s) => s.state === "refused");
  return (
    <div data-slot="eval-case-actions" className="mt-2 flex flex-wrap items-start gap-2">
      <MakeEvalCaseButton from={{ from: "answer", answerId }} />
      {refused.map((s) => (
        <MakeEvalCaseButton
          key={s.callId}
          from={{ from: "tool", answerId, callId: s.callId }}
          label={`Make eval case from refused ${s.operation}`}
        />
      ))}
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
      {turn.profileId && turn.profileId !== "base" ? (
        <p data-slot="asked-on" className="mt-0.5 text-xs text-muted-foreground">
          Asked on {PROFILE_NAMES[turn.profileId]}
        </p>
      ) : null}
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
          {turn.displays.some((d) => d.kind === "plan") ? (
            <PlanDisplays displays={turn.displays} />
          ) : (
            turn.displays.map((d) => <DisplayBlock key={d.id} part={d} />)
          )}
        </div>
      ) : null}
      {turn.uiIntents ? (
        <div data-slot="view-actions" className="mt-3 grid max-w-answer gap-2">
          {turn.uiIntents.map((u) => (
            <IntentLine key={u.callId} outcomeKey={`${turn.key}:${u.callId}`} />
          ))}
        </div>
      ) : null}
      {turn.confirmation && turn.answerId ? (
        <TurnConfirmation answerId={turn.answerId} confirmation={turn.confirmation} />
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
          {turn.abstain.guardReasons && turn.abstain.guardReasons.length > 0
            ? ` ${turn.abstain.guardReasons.map((r) => r.message).join(" ")}`
            : ""}
        </p>
      ) : null}
      {turn.guard ? (
        <p role="status" className="mt-2 text-sm" data-slot="guard-note">
          <span className="font-medium">The guard flagged something in this turn.</span>{" "}
          {turn.guard.reasons.map((r) => r.message).join(" ")} Any change proposed here needs a full
          review on its plan page.
        </p>
      ) : null}
      {turn.abstain && turn.answerId && turn.status !== "streaming" ? (
        <OpenResearch answerId={turn.answerId} />
      ) : null}
      {turn.answerId && turn.status === "done" && !turn.error ? (
        <EvalCaseActions answerId={turn.answerId} steps={turn.toolCalls ?? []} />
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
  // The Capture menu rides on the last turn, once it has finished with an answer (spec 072 D1).
  const last = turns[turns.length - 1];
  const captureTurn =
    last && last.status === "done" && last.sentences.length > 0 && !last.abstain && !last.error
      ? last
      : null;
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
      {conversationId && captureTurn?.answerId ? (
        <CaptureFlow conversationId={conversationId} answerId={captureTurn.answerId} />
      ) : null}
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
  // A page action the stream carried is applied once, as it arrives (spec 042).
  useEffect(() => {
    for (const t of live) {
      for (const u of t.uiIntents ?? []) applyUiIntent(`${t.key}:${u.callId}`, u);
    }
  }, [live]);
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
  /** Inside the prompt field, above the text: the selection chip, or the left-out chip. */
  chips?: ReactNode;
  /** What the next question carries: the view's profile and ids (spec 042). */
  view?: { profileId: AssistProfileId; context: Record<string, unknown>; leftOut: boolean };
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
      const chat = await ask(text, conversationId, csrf, entry, inPanel ? panel?.view : undefined);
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
          {inPanel && panel?.chips ? (
            <div data-slot="context-chips" className="flex min-w-0 flex-wrap gap-1.5">
              {panel.chips}
            </div>
          ) : null}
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
