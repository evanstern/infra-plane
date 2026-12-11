// Conversation pattern, after AI Elements' Conversation (Radix variant, hand-written: the registry
// was not reachable). A scroll area that follows its content only while the reader is at the
// bottom, plus a button that brings a reader who scrolled away back. Presentational: it takes
// props and children, no `ai` import (check-boundaries.mjs).
import { ArrowDown } from "lucide-react";
import {
  type ComponentProps,
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { cn } from "../../lib/utils";

/** Within this many pixels of the end still counts as at the bottom. */
const BOTTOM_SLACK = 24;

export interface ConversationState {
  atBottom: boolean;
  scrollToBottom: () => void;
}

const ConversationContext = createContext<ConversationState | null>(null);

function useConversation(): ConversationState {
  const ctx = useContext(ConversationContext);
  if (!ctx) throw new Error("ConversationScrollButton must be used inside <Conversation>");
  return ctx;
}

/**
 * Whether the reader is at the end of the enclosing `Conversation`, and how to take them there.
 * Null outside a `Conversation`.
 */
export function useConversationScroll(): ConversationState | null {
  return useContext(ConversationContext);
}

export function Conversation({
  label,
  className,
  children,
  onScrollState,
  hideScrollButton = false,
  ...props
}: Omit<ComponentProps<"section">, "aria-label"> & {
  /** Names the scroll area for assistive technology. */
  label: string;
  children: ReactNode;
  /** Told whenever the reader moves to or from the end, so a parent outside can react. */
  onScrollState?: (state: ConversationState) => void;
  /** Leave out the floating button, for a parent that offers its own way back. */
  hideScrollButton?: boolean;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  // The ref decides whether to follow; the state only drives the button.
  const following = useRef(true);
  const [atBottom, setAtBottom] = useState(true);

  const scrollToBottom = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    following.current = true;
    el.scrollTop = el.scrollHeight;
    setAtBottom(true);
  }, []);

  const onScroll = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    const near = el.scrollHeight - el.scrollTop - el.clientHeight <= BOTTOM_SLACK;
    following.current = near;
    setAtBottom(near);
  }, []);

  useEffect(() => {
    const el = scroller.current;
    const inner = content.current;
    if (!el) return;
    // The reader starts at the end; later growth follows only while they stay there.
    el.scrollTop = el.scrollHeight;
    if (!inner || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (following.current) el.scrollTop = el.scrollHeight;
    });
    observer.observe(inner);
    return () => observer.disconnect();
  }, []);

  const state = useMemo(() => ({ atBottom, scrollToBottom }), [atBottom, scrollToBottom]);
  useEffect(() => {
    onScrollState?.(state);
  }, [state, onScrollState]);
  return (
    <ConversationContext.Provider value={state}>
      <div data-slot="conversation" className="relative flex min-h-0 flex-1 flex-col">
        <section
          ref={scroller}
          aria-label={label}
          // A scroll area must be reachable by keyboard (WCAG 2.1.1).
          // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region needs keyboard focus
          tabIndex={0}
          onScroll={onScroll}
          data-slot="conversation-scroll"
          className={cn(
            "min-h-0 flex-1 overflow-y-auto outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
            className,
          )}
          {...props}
        >
          <div ref={content} data-slot="conversation-content">
            {children}
          </div>
        </section>
        {hideScrollButton ? null : <ConversationScrollButton />}
      </div>
    </ConversationContext.Provider>
  );
}

/** Shown only while the reader is away from the bottom. */
export function ConversationScrollButton({
  label = "Scroll to latest",
  className,
}: {
  label?: string;
  className?: string;
}) {
  const { atBottom, scrollToBottom } = useConversation();
  if (atBottom) return null;
  return (
    <button
      type="button"
      data-slot="conversation-scroll-button"
      onClick={scrollToBottom}
      className={cn(
        "absolute bottom-3 left-1/2 inline-flex h-8 -translate-x-1/2 items-center gap-1.5 rounded-full border border-border-strong bg-bg-panel px-3 text-sm font-medium text-fg shadow-pop outline-none hover:bg-bg-hover focus-visible:ring-2 focus-visible:ring-ring",
        className,
      )}
    >
      <ArrowDown aria-hidden="true" className="size-3.5" />
      {label}
    </button>
  );
}
