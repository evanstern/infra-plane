import { ContextChip } from "@infra-plane/ui/components/ds/context-chip";
import { Button } from "@infra-plane/ui/components/ui/button";
import { cn } from "@infra-plane/ui/lib/utils";
import { ChevronDown, ExternalLink, SquarePen, X } from "lucide-react";
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import { QaConversation } from "~/components/qa-conversation";
import { suggestionsForProfile } from "~/lib/assist";
import { nextAssistantMode } from "~/lib/assistant-mode";
import { suggestionsFor } from "~/lib/views";
import { useAssistant } from "./assistant-provider";
import { MinimisedBar } from "./assistant-sheet";
import { ContextBar } from "./context-bar";
import { HereICanCard } from "./here-i-can-card";
import { NowLookingCard } from "./now-looking-card";
import { SuggestionSlot } from "./suggestion-slot";

type Placement = "docked" | "overlay" | "sheet";

/**
 * The assistant panel (SPEC 11, spec 033), mounted once by the shell so navigation never unmounts
 * it. Its conversation is the Ask screen's `QaConversation` in its panel variant.
 *
 * Placement: docked from 1000 px in the default mode, a column beside the page; an overlay in
 * overlay mode, and between 700 and 1000 px whatever the mode; a full-height sheet under 700 px,
 * with the minimised bar from `MinimisedBar`. Closed, it stays mounted (so the draft and scroll
 * position survive) but is out of the page and the accessibility tree.
 */
export function AssistantPanel() {
  const a = useAssistant();
  const [everOpened, setEverOpened] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const aside = useRef<HTMLElement>(null);
  const promptRef = useRef<HTMLTextAreaElement | null>(null);
  const visible = a.open && !a.minimised && !a.askScreen;

  useEffect(() => {
    if (visible) setEverOpened(true);
  }, [visible]);

  // Focus goes to the prompt field on open, and back to the opener on close (D9).
  const wasVisible = useRef(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs on the visibility change only
  useEffect(() => {
    if (visible && !wasVisible.current) {
      promptRef.current?.focus();
    } else if (!visible && wasVisible.current) {
      const active = document.activeElement;
      const lost = !active || active === document.body || aside.current?.contains(active);
      const opener = a.openerRef.current;
      if (lost && opener?.isConnected) opener.focus();
    }
    wasVisible.current = visible;
  }, [visible]);

  const suggestions = useMemo(
    () =>
      suggestionsForProfile(a.profileId, a.profile, suggestionsFor(a.view), a.view.subject ?? null),
    [a.profileId, a.profile, a.view],
  );
  const placement: Placement = a.sheet
    ? "sheet"
    : a.narrow || a.mode === "overlay"
      ? "overlay"
      : "docked";

  if (!(visible || everOpened)) return null;

  function onKeyDown(e: KeyboardEvent<HTMLElement>) {
    if (e.key !== "Escape" || e.defaultPrevented) return;
    if (expanded) {
      setExpanded(false);
      e.preventDefault();
      e.stopPropagation();
    } else if (placement !== "docked") {
      e.preventDefault();
      a.closePanel();
    }
  }

  const askHref = a.conversationId ? `/ask/${encodeURIComponent(a.conversationId)}` : "/ask";

  return (
    <>
      <aside
        ref={aside}
        id="assistant-panel"
        aria-label="Assistant"
        data-variant={placement}
        aria-hidden={visible ? undefined : true}
        inert={!visible}
        onKeyDown={onKeyDown}
        className={cn(
          "flex min-h-0 flex-col border-l border-border-strong bg-bg-panel",
          placement === "docked" &&
            "sticky top-14 h-[calc(100dvh-3.5rem)] w-[420px] flex-none self-start",
          placement === "overlay" &&
            "fixed top-14 right-0 bottom-0 z-40 w-[420px] max-w-full shadow-pop",
          placement === "sheet" && "fixed inset-0 z-50 w-full border-l-0",
          !visible && (placement === "docked" ? "hidden" : "invisible"),
        )}
      >
        <div className="flex h-11 flex-none items-center gap-1 border-b pr-2 pl-3.5">
          <h2 className="mr-auto text-sm font-semibold">Assistant</h2>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="New conversation"
            title="New conversation"
            onClick={a.newConversation}
          >
            <SquarePen aria-hidden="true" className="size-4" />
          </Button>
          <Button asChild variant="ghost" size="icon" title="Open in Ask">
            <Link to={askHref} aria-label="Open in Ask">
              <ExternalLink aria-hidden="true" className="size-4" />
            </Link>
          </Button>
          {a.narrow ? null : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label={`Panel mode: ${a.mode}. Switch to ${nextAssistantMode(a.mode)}.`}
              onClick={a.toggleMode}
            >
              {a.mode === "docked" ? "Docked" : "Overlay"}
            </Button>
          )}
          {a.sheet ? (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Minimise assistant"
              title="Minimise"
              onClick={a.minimise}
            >
              <ChevronDown aria-hidden="true" className="size-4" />
            </Button>
          ) : null}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Close assistant"
            title="Close"
            onClick={a.closePanel}
          >
            <X aria-hidden="true" className="size-4" />
          </Button>
        </div>
        <ContextBar
          view={a.view}
          profileId={a.profileId}
          profileState={a.profileState}
          context={a.context}
          leftOut={a.leftOut}
          onLeftOutChange={a.setLeftOut}
          hasTurns={a.turnCount > 0}
          expanded={expanded}
          onExpandedChange={setExpanded}
        />
        <div className="min-h-0 flex-1">
          <QaConversation
            key={a.conversationKey}
            variant="panel"
            conversationId={a.conversationId}
            onTurnClaimed={a.noteAsked}
            incoming={a.askScreen ? null : a.pendingAsk}
            onIncomingTaken={a.consumeAsk}
            panel={{
              markers: a.markers,
              view: a.turnFields,
              chips: a.leftOut ? (
                <ContextChip
                  fallback
                  label="whole realm, not this view"
                  onRestore={() => a.setLeftOut(false)}
                />
              ) : a.selection ? (
                <ContextChip label={a.selection.label} onRemove={a.removeSelection} />
              ) : null,
              promptRef,
              onNewConversation: a.newConversation,
              end: ({ fill }) =>
                a.card === "here" ? (
                  <HereICanCard suggestions={suggestions} onPick={fill} />
                ) : a.card === "now" ? (
                  <NowLookingCard view={a.view} suggestions={suggestions} onPick={fill} />
                ) : null,
              aboveInput: ({ atBottom, scrollToBottom, streaming, fill }) => (
                <SuggestionSlot
                  hasTurns={a.turnCount > 0}
                  card={a.card}
                  atBottom={atBottom}
                  streaming={streaming}
                  suggestions={suggestions}
                  onPick={fill}
                  onJump={scrollToBottom}
                />
              ),
            }}
          />
        </div>
      </aside>
      <MinimisedBar />
    </>
  );
}
