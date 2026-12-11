// The assistant panel's state (spec 033 D1, D5 to D9, SPEC 11): one provider above the routed page,
// so navigation never unmounts it. It holds whether the panel is open, its mode, the sheet's
// minimised state, the conversation the panel is on, the view the page shows and the "Now looking
// at" bookkeeping. It draws nothing: the panel, button and cards read it (spec 033 phase 2).
//
// The conversation itself lives in the module-level qa-chat store, which is keyed by conversation
// id and not bound to a route, so the panel only needs to remember which conversation it is on.

import type { AssistProfileId, AssistProfileView } from "@infra-plane/contracts";
import {
  createContext,
  type MutableRefObject,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useLocation, useMatches, useNavigate } from "react-router";
import {
  assistIdFromMatches,
  buildAssistContext,
  type ProfileState,
  useAssistProfile,
} from "~/lib/assist";
import {
  type AssistSelection,
  setAssistSelection,
  useAssistSelection,
} from "~/lib/assist-selection";
import { type AssistantMode, applyAssistantMode, nextAssistantMode } from "~/lib/assistant-mode";
import { registerIntentHandlers } from "~/lib/ui-intents";
import { type ViewInfo, type ViewMatch, viewFromMatches } from "~/lib/views";

/** Under this width the panel is a sheet with a minimise bar (SPEC 11.12). */
export const SHEET_MAX_PX = 700;
/** Under this width there is no mode: the panel lies over the page and stays open (SPEC 11.2). */
export const DOCK_MIN_PX = 1000;

const SHEET_QUERY = `(max-width: ${SHEET_MAX_PX - 0.02}px)`;
const NARROW_QUERY = `(max-width: ${DOCK_MIN_PX - 0.02}px)`;

function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (notify: () => void) => {
      if (typeof window === "undefined" || !window.matchMedia) return () => {};
      const mql = window.matchMedia(query);
      mql.addEventListener?.("change", notify);
      return () => mql.removeEventListener?.("change", notify);
    },
    [query],
  );
  return useSyncExternalStore(
    subscribe,
    () =>
      typeof window !== "undefined" && window.matchMedia ? window.matchMedia(query).matches : false,
    () => false,
  );
}

/** A one-line marker kept before a turn: "Now looking at: <name>" (spec 033 D6, session only). */
export interface ViewMarker {
  /** Index of the turn it precedes, counting the turns asked in this panel. */
  beforeTurn: number;
  name: string;
}

interface Chat {
  conversationId: string | null;
  turnCount: number;
  lastTurnKey: string | null;
  markers: readonly ViewMarker[];
}

const EMPTY_CONTEXT: Record<string, unknown> = {};

const EMPTY_CHAT: Chat = { conversationId: null, turnCount: 0, lastTurnKey: null, markers: [] };

/** Which card the conversation ends with (SPEC 11.4). Pure so it can be tested on its own. */
export function cardFor(
  turnCount: number,
  lastTurnKey: string | null,
  viewKey: string,
): "here" | "now" | null {
  if (turnCount === 0) return "here";
  return lastTurnKey !== viewKey ? "now" : null;
}

/** A question handed over by the command bar (spec 035 D3), waiting for a conversation to ask it. */
export interface PendingAsk {
  id: number;
  text: string;
}

/** The view fields a turn carries (spec 042): the profile, its ids, and "Leave this view out". */
export interface AssistTurnFields {
  profileId: AssistProfileId;
  context: Record<string, unknown>;
  leftOut: boolean;
}

export interface AssistantApi {
  /** Whether the panel (or the sheet, or its minimised bar) is up. Never true on the Ask screen. */
  open: boolean;
  mode: AssistantMode;
  /** Under 700 px: the full-height sheet. */
  sheet: boolean;
  /** Under 1000 px: the panel lies over the page whatever the mode, and there is no mode toggle. */
  narrow: boolean;
  /** Sheet only: reduced to the bar above the tab bar. */
  minimised: boolean;
  /** The Ask screen is up: the panel is not offered (D8). */
  askScreen: boolean;
  view: ViewInfo;
  /** The deepest route's profile id; `base` for a route with none. */
  profileId: AssistProfileId;
  /** The panel's view of the profile: tools, suggestions, limit. */
  profileState: ProfileState;
  profile: AssistProfileView | null;
  /** The ids this view sends with a question (empty after "Leave this view out"). */
  context: Record<string, unknown>;
  /** "Leave this view out" is on: base context, the view's tools stay. Ends at the next page change. */
  leftOut: boolean;
  setLeftOut: (leftOut: boolean) => void;
  /** The selection the prompt field's chip shows, if any. */
  selection: AssistSelection | null;
  removeSelection: () => void;
  /** What the next question sends. */
  turnFields: AssistTurnFields;
  conversationId: string | null;
  /** Changes on New conversation; use it as the conversation component's `key`. */
  conversationKey: number;
  turnCount: number;
  card: "here" | "now" | null;
  markers: readonly ViewMarker[];
  /** The control that opened the panel, for focus return on close (D9). */
  openerRef: MutableRefObject<HTMLElement | null>;
  openPanel: (opener?: HTMLElement | null) => void;
  closePanel: () => void;
  toggle: (opener?: HTMLElement | null) => void;
  setMode: (mode: AssistantMode) => void;
  toggleMode: () => void;
  minimise: () => void;
  restore: () => void;
  newConversation: () => void;
  /** The question the command bar handed over and no conversation has taken yet. */
  pendingAsk: PendingAsk | null;
  /**
   * Hands `text` to the assistant: opens the panel and asks it in the current view. On the Ask
   * screen the panel is not offered and the Ask screen's conversation takes it instead.
   */
  askText: (text: string, opener?: HTMLElement | null) => void;
  /** The conversation that took the pending question calls this once, so none asks it twice. */
  consumeAsk: (id: number) => void;
  /** A question was claimed by the server. Pass the conversation's id when it has one. */
  noteAsked: (conversationId: string | null) => void;
}

const AssistantContext = createContext<AssistantApi | null>(null);

export function useAssistant(): AssistantApi {
  const value = useContext(AssistantContext);
  if (!value) throw new Error("useAssistant must be used inside <AssistantProvider>");
  return value;
}

/** Like `useAssistant`, but null outside a provider (for components also rendered in isolation). */
export function useOptionalAssistant(): AssistantApi | null {
  return useContext(AssistantContext);
}

export function AssistantProvider({
  initialMode,
  children,
}: {
  initialMode: AssistantMode;
  children: ReactNode;
}) {
  const { pathname, search } = useLocation();
  const matches = useMatches();
  const navigate = useNavigate();
  const sheet = useMediaQuery(SHEET_QUERY);
  const narrow = useMediaQuery(NARROW_QUERY);
  const askScreen = pathname === "/ask" || pathname.startsWith("/ask/");

  const view = useMemo(
    () =>
      viewFromMatches(
        matches.map(
          (m): ViewMatch => ({
            pathname: m.pathname,
            params: m.params,
            data: m.loaderData,
            handle: m.handle,
          }),
        ),
        pathname,
      ),
    [matches, pathname],
  );
  const viewRef = useRef(view);
  viewRef.current = view;

  const routeProfileId = assistIdFromMatches(matches);
  const params = matches[matches.length - 1]?.params ?? {};
  const rawSelection = useAssistSelection();
  const selection = rawSelection && routeProfileId === "inbox" ? rawSelection : null;
  const built = useMemo(
    () =>
      buildAssistContext({
        profileId: routeProfileId,
        params,
        search,
        selectedItemId: selection?.id ?? null,
      }),
    [routeProfileId, params, search, selection?.id],
  );
  const profileState = useAssistProfile(built.profileId);
  const [leftOut, setLeftOutState] = useState(false);
  // "Leave this view out" lasts until the next page change (SPEC 11.5).
  // biome-ignore lint/correctness/useExhaustiveDependencies: a changed view key ends it
  useEffect(() => setLeftOutState(false), [view.key]);
  const context = leftOut ? EMPTY_CONTEXT : built.context;
  const turnFields = useMemo<AssistTurnFields>(
    () => ({ profileId: built.profileId, context, leftOut }),
    [built.profileId, context, leftOut],
  );
  const removeSelection = useCallback(() => setAssistSelection(null), []);

  // `ui.navigate` works on every page: the panel itself performs it, and Undo goes back.
  const here = useRef("");
  here.current = `${pathname}${search}`;
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  useEffect(
    () =>
      registerIntentHandlers({
        navigate: ({ to }) => {
          const from = here.current;
          void navigateRef.current(to);
          return { text: `Went to ${to}.`, undo: () => void navigateRef.current(from) };
        },
      }),
    [],
  );

  const [open, setOpen] = useState(false);
  const [minimised, setMinimised] = useState(false);
  const [mode, setModeState] = useState<AssistantMode>(initialMode);
  const [chat, setChat] = useState<Chat>(EMPTY_CHAT);
  const [conversationKey, setConversationKey] = useState(0);
  const openerRef = useRef<HTMLElement | null>(null);

  const closePanel = useCallback(() => {
    setOpen(false);
    setMinimised(false);
  }, []);

  const openPanel = useCallback(
    (opener?: HTMLElement | null) => {
      if (askScreen) return;
      openerRef.current = opener ?? null;
      setOpen(true);
      setMinimised(false);
    },
    [askScreen],
  );

  const toggle = useCallback(
    (opener?: HTMLElement | null) => {
      if (askScreen) return;
      if (open && !minimised) closePanel();
      else openPanel(opener);
    },
    [askScreen, open, minimised, closePanel, openPanel],
  );

  // A page change: close on the Ask screen; minimise a sheet; close an overlay. A docked panel, and
  // a panel between 700 and 1000 px (which lies over the page but stays open), are left alone.
  const previousPath = useRef(pathname);
  const flags = useRef({ open, mode, sheet, narrow, turns: chat.turnCount });
  flags.current = { open, mode, sheet, narrow, turns: chat.turnCount };
  // biome-ignore lint/correctness/useExhaustiveDependencies: only a changed address counts as a page change
  useEffect(() => {
    if (previousPath.current === pathname) return;
    previousPath.current = pathname;
    const f = flags.current;
    if (!f.open) return;
    if (askScreen) {
      closePanel();
    } else if (f.sheet) {
      if (f.turns === 0) closePanel();
      else setMinimised(true);
    } else if (f.mode === "overlay" && !f.narrow) {
      closePanel();
    }
  }, [pathname]);

  const setMode = useCallback((next: AssistantMode) => {
    setModeState(next);
    applyAssistantMode(next);
  }, []);
  const toggleMode = useCallback(() => setMode(nextAssistantMode(mode)), [mode, setMode]);

  const minimise = useCallback(() => {
    if (chat.turnCount === 0) closePanel();
    else setMinimised(true);
  }, [chat.turnCount, closePanel]);
  const restore = useCallback(() => setMinimised(false), []);

  const newConversation = useCallback(() => {
    setChat(EMPTY_CHAT);
    setConversationKey((k) => k + 1);
  }, []);

  const [pendingAsk, setPendingAsk] = useState<PendingAsk | null>(null);
  const askCounter = useRef(0);
  const askText = useCallback(
    (text: string, opener?: HTMLElement | null) => {
      askCounter.current += 1;
      setPendingAsk({ id: askCounter.current, text });
      openPanel(opener);
    },
    [openPanel],
  );
  const consumeAsk = useCallback((id: number) => {
    setPendingAsk((p) => (p?.id === id ? null : p));
  }, []);

  const noteAsked = useCallback((conversationId: string | null) => {
    const current = viewRef.current;
    setChat((prev) => {
      const showedCard = cardFor(prev.turnCount, prev.lastTurnKey, current.key) === "now";
      return {
        conversationId: conversationId ?? prev.conversationId,
        turnCount: prev.turnCount + 1,
        lastTurnKey: current.key,
        markers: showedCard
          ? [...prev.markers, { beforeTurn: prev.turnCount, name: current.name }]
          : prev.markers,
      };
    });
  }, []);

  const value = useMemo<AssistantApi>(
    () => ({
      open,
      mode,
      sheet,
      narrow,
      minimised,
      askScreen,
      view,
      profileId: built.profileId,
      profileState,
      profile: profileState.profile,
      context,
      leftOut,
      setLeftOut: setLeftOutState,
      selection,
      removeSelection,
      turnFields,
      conversationId: chat.conversationId,
      conversationKey,
      turnCount: chat.turnCount,
      card: cardFor(chat.turnCount, chat.lastTurnKey, view.key),
      markers: chat.markers,
      openerRef,
      openPanel,
      closePanel,
      toggle,
      setMode,
      toggleMode,
      minimise,
      restore,
      newConversation,
      pendingAsk,
      askText,
      consumeAsk,
      noteAsked,
    }),
    [
      open,
      mode,
      sheet,
      narrow,
      minimised,
      askScreen,
      view,
      built.profileId,
      profileState,
      context,
      leftOut,
      selection,
      removeSelection,
      turnFields,
      chat,
      conversationKey,
      openPanel,
      closePanel,
      toggle,
      setMode,
      toggleMode,
      minimise,
      restore,
      newConversation,
      pendingAsk,
      askText,
      consumeAsk,
      noteAsked,
    ],
  );

  return <AssistantContext.Provider value={value}>{children}</AssistantContext.Provider>;
}
