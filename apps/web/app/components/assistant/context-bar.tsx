import type { AssistProfileId, AssistProfileView } from "@infra-plane/contracts";
import { EffectMark } from "@infra-plane/ui/components/ds/effect-mark";
import { ChevronDown } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { BASE_TOOL_IDS, type ProfileState } from "~/lib/assist";
import type { ViewInfo } from "~/lib/views";
import { ViewGlyph } from "./view-icon";

/** The count the collapsed bar shows: "base tools" for a view with no profile, else "<n> tools". */
export function toolCountText(profileId: AssistProfileId, state: ProfileState): string {
  if (profileId === "base") return "base tools";
  if (state.status === "ready") {
    if (state.profile.toolsAvailable === false) return "Tools not available";
    const n = state.profile.count;
    return `${n} ${n === 1 ? "tool" : "tools"}`;
  }
  return state.status === "error" ? "Tools unavailable" : "Loading tools";
}

function ToolRows({
  tools,
  planKinds,
}: {
  tools: AssistProfileView["tools"];
  planKinds: readonly string[];
}) {
  return (
    <ul data-slot="tool-list" className="m-0 grid list-none p-0">
      {tools.map((t) => (
        <li
          key={t.id}
          data-slot="tool-li"
          data-effect={t.mark ?? t.effect}
          data-in-turn={t.inTurn ? "true" : "false"}
          className="flex min-h-[26px] items-center gap-2 border-t border-border py-0.5 text-xs first:border-t-0"
        >
          <span className="mono font-medium text-fg">{t.id}</span>
          {t.id === "plan_change" && planKinds.length > 0 ? (
            <span
              data-slot="plan-kinds"
              className="mono min-w-0 flex-1 text-[11px] [overflow-wrap:anywhere]"
            >
              {planKinds.join(", ")}
            </span>
          ) : null}
          {t.inTurn ? null : <span className="text-[11px]">not in a turn</span>}
          <EffectMark effect={t.mark ?? t.effect} className="ml-auto" />
        </li>
      ))}
    </ul>
  );
}

/**
 * The context bar (SPEC 11.3, spec 033 D3, spec 042): one disclosure button pinned under the panel
 * header, naming the view and counting its tools. Expanded it shows "Tools here": the view's tools
 * first, then the base set, each with its effect mark and the plan kinds on `plan_change`; then the
 * profile id, the count against the turn limit, the context sent (ids only), and "Leave this view
 * out".
 *
 * A page change changes the text in place, flashes the line once (not under reduced motion) and,
 * once the conversation has a turn, is announced politely.
 */
export function ContextBar({
  view,
  profileId,
  profileState,
  context,
  leftOut,
  onLeftOutChange,
  hasTurns,
  expanded,
  onExpandedChange,
}: {
  view: ViewInfo;
  profileId: AssistProfileId;
  profileState: ProfileState;
  context: Record<string, unknown>;
  leftOut: boolean;
  onLeftOutChange: (leftOut: boolean) => void;
  hasTurns: boolean;
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
}) {
  const detailId = useId();
  const [announcement, setAnnouncement] = useState("");
  const [flash, setFlash] = useState(0);
  const previousKey = useRef(view.key);
  const turnsRef = useRef(hasTurns);
  turnsRef.current = hasTurns;
  const countText = toolCountText(profileId, profileState);
  const countRef = useRef(countText);
  countRef.current = countText;
  const profileRef = useRef(profileId);
  profileRef.current = profileId;

  // biome-ignore lint/correctness/useExhaustiveDependencies: only a changed view key counts
  useEffect(() => {
    if (previousKey.current === view.key) return;
    previousKey.current = view.key;
    setFlash((n) => n + 1);
    if (turnsRef.current)
      setAnnouncement(
        `Now looking at ${view.name}. ${countRef.current}${profileRef.current === "base" ? "." : " here."}`,
      );
  }, [view.key]);

  const profile = profileState.profile;
  const viewTools = profile
    ? profile.tools.filter((t) => !BASE_TOOL_IDS.includes(t.id) && t.server === undefined)
    : [];
  // Pass-through tools (spec 078 D8), grouped under the name of their server.
  const serverGroups = profile
    ? [...new Set(profile.tools.flatMap((t) => (t.server === undefined ? [] : [t.server])))].map(
        (server) => ({ server, tools: profile.tools.filter((t) => t.server === server) }),
      )
    : [];
  const baseTools = profile ? profile.tools.filter((t) => BASE_TOOL_IDS.includes(t.id)) : [];
  const contextText = Object.keys(context).length === 0 ? "none" : JSON.stringify(context);

  return (
    <div data-slot="context-bar" className="relative flex-none border-b bg-bg">
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={detailId}
        onClick={() => onExpandedChange(!expanded)}
        className="relative flex h-[34px] w-full items-center gap-2 px-3.5 text-left text-xs outline-none hover:bg-bg-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset max-nav:h-10"
      >
        {flash > 0 ? (
          <span
            key={flash}
            aria-hidden="true"
            data-slot="context-flash"
            className="pointer-events-none absolute inset-0 motion-safe:animate-[ctxb-flash_1.2s_ease-out]"
          />
        ) : null}
        <span className="inline-flex flex-none text-ic-neutral">
          <ViewGlyph icon={view.icon} />
        </span>
        <span className="min-w-0 truncate text-[13px] text-fg">{view.name}</span>
        <span data-slot="tool-count" className="ml-auto flex-none whitespace-nowrap text-fg-muted">
          {countText}
        </span>
        <ChevronDown
          aria-hidden="true"
          className={`size-3.5 flex-none text-ic-neutral ${expanded ? "rotate-180" : ""}`}
        />
      </button>
      <div
        id={detailId}
        hidden={!expanded}
        data-slot="context-detail"
        className="max-h-[min(240px,32vh)] overflow-y-auto overscroll-contain border-t bg-bg-panel px-3.5 py-2.5 text-xs text-fg-muted"
      >
        <h3 className="m-0 text-[13px] font-semibold text-fg">Tools here</h3>
        {profile ? (
          <>
            {viewTools.length > 0 ? (
              <section aria-label="This view puts first" className="mt-2">
                <h4 className="m-0 mb-1 text-[11px] font-medium">This view puts first</h4>
                <ToolRows tools={viewTools} planKinds={profile.planKinds} />
              </section>
            ) : null}
            <section aria-label="Base set" className="mt-2">
              <h4 className="m-0 mb-1 text-[11px] font-medium">Base set</h4>
              <ToolRows tools={baseTools} planKinds={profile.planKinds} />
            </section>
            {serverGroups.map((g) => (
              <section
                key={g.server}
                aria-label={`MCP server ${g.server}`}
                data-slot="server-tools"
                className="mt-2"
              >
                <h4 className="m-0 mb-1 text-[11px] font-medium">
                  MCP server <span className="mono text-fg">{g.server}</span> (pass-through; output
                  is untrusted)
                </h4>
                <ToolRows tools={g.tools} planKinds={profile.planKinds} />
              </section>
            ))}
            {profile.limitSentence ? (
              <p data-slot="profile-limit" className="mt-2 text-fg">
                {profile.limitSentence}
              </p>
            ) : null}
            <p data-slot="profile-id" className="mt-2">
              Profile <span className="mono text-fg">{profile.id}</span>:{" "}
              <span data-slot="profile-count">
                {profile.count} {profile.count === 1 ? "tool" : "tools"}, a turn sees up to{" "}
                {profile.limit}
              </span>
            </p>
          </>
        ) : profileState.status === "error" ? (
          <p className="mt-2">
            The tool list could not be loaded. Answers still cite their sources.
          </p>
        ) : (
          <p className="mt-2">Loading the tool list...</p>
        )}
        <p data-slot="context-sent" className="mt-2">
          Context sent: <span className="mono text-fg">{contextText}</span>
        </p>
        {profileId !== "base" ? (
          <p className="mt-2">
            <button
              type="button"
              data-slot="leave-out"
              aria-pressed={leftOut}
              onClick={() => onLeftOutChange(!leftOut)}
              className="text-fg-accent underline underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {leftOut ? "Send this view again" : "Leave this view out"}
            </button>
          </p>
        ) : null}
      </div>
      <p
        role="status"
        aria-live="polite"
        aria-label="Context change"
        data-slot="context-announce"
        className="sr-only"
      >
        {announcement}
      </p>
    </div>
  );
}
