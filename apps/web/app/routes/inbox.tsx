import { Button } from "@infra-plane/ui/components/ui/button";
import { cn } from "@infra-plane/ui/lib/utils";
import { useCallback, useEffect, useState } from "react";
import { Link, Outlet, useParams } from "react-router";
import { HiddenList } from "~/components/inbox/hidden-list";
import { InboxRow } from "~/components/inbox/inbox-item";
import type { InboxOutletContext } from "~/components/inbox/outlet-context";
import { QuietPanel } from "~/components/inbox/quiet-panel";
import { RankHeading } from "~/components/inbox/rank-heading";
import { SignInCard } from "~/components/sign-in-card";
import { useCsrf } from "~/components/vm-actions";
import {
  getInbox,
  getInboxQuiet,
  INBOX_CHANGED_EVENT,
  type InboxList,
  type InboxQuiet,
  isSignedOut,
  loadSignedIn,
  undoInboxItem,
} from "~/lib/api";
import { footText } from "~/lib/inbox";
import { inboxView } from "~/lib/views";
import type { Route } from "./+types/inbox";

export const handle = { view: inboxView, assist: "inbox" as const };

export function meta(_: Route.MetaArgs) {
  return [{ title: "Inbox - infra-plane" }];
}

async function loadInbox() {
  const [list, quiet] = await Promise.all([
    getInbox(),
    // The list is worth showing without the Quiet panel; the panel says it did not load.
    getInboxQuiet().catch((): InboxQuiet | null => null),
  ]);
  return { list, quiet };
}

export async function clientLoader() {
  return loadSignedIn(loadInbox);
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return (
    <section className="p-4">
      <h1 className="text-xl font-semibold">Inbox</h1>
      <p className="mt-2 text-sm text-muted-foreground">Loading...</p>
    </section>
  );
}

export default function InboxPage({ loaderData }: Route.ComponentProps) {
  if (isSignedOut(loaderData)) return <SignInCard />;
  return <InboxView loaderData={loaderData} />;
}

function needsYou(total: number): string {
  if (total === 0) return "Nothing needs you.";
  return `${total} ${total === 1 ? "item needs" : "items need"} you, one per decision.`;
}

function InboxView({ loaderData }: { loaderData: { list: InboxList; quiet: InboxQuiet | null } }) {
  const csrf = useCsrf();
  const selected = useParams().item ?? null;
  const [list, setList] = useState(loaderData.list);
  const [quiet, setQuiet] = useState(loaderData.quiet);
  const [showHidden, setShowHidden] = useState(false);
  const [notice, setNotice] = useState<{ text: string; undoId?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setList(loaderData.list);
    setQuiet(loaderData.quiet);
  }, [loaderData]);

  const refresh = useCallback(async () => {
    const next = await loadInbox();
    setList(next.list);
    setQuiet(next.quiet);
    window.dispatchEvent(new Event(INBOX_CHANGED_EVENT));
  }, []);

  async function undo(id: string) {
    setBusy(true);
    setError(null);
    try {
      await undoInboxItem(id, csrf);
      setNotice(null);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unexpected error");
    } finally {
      setBusy(false);
    }
  }

  const outlet: InboxOutletContext = { refresh, notify: setNotice };
  const nowMs = Date.now();
  const total = list.counts.total;
  const groups = list.groups.filter((g) => g.items.length > 0);
  const hiddenItems = [...list.hidden.snoozed, ...list.hidden.dismissed];
  const foot = footText(list.hidden);
  const quietChecks = quiet ? quiet.lines.reduce((n, l) => n + l.count, 0) : null;

  return (
    <div className="grid h-full min-h-0 tree:grid-cols-[minmax(320px,430px)_minmax(0,1fr)]">
      <div
        data-slot="inbox-list"
        className={cn(
          "min-h-0 overflow-y-auto border-r bg-[var(--bg-panel)]",
          selected && "hidden tree:block",
        )}
      >
        <div className="border-b px-4 pt-4 pb-3">
          <h1 className="text-xl font-semibold">Inbox</h1>
          <p className="text-sm text-fg-muted">{needsYou(total)}</p>
          {quiet && quietChecks !== null ? (
            <p data-slot="quiet-line" className="mt-2 text-xs text-fg-muted tree:hidden">
              {`${quietChecks} checks quiet, ${quiet.reporting.up} of ${quiet.reporting.total} sources reporting. `}
              <Link to="/estate" className="text-fg-accent underline-offset-2 hover:underline">
                Coverage and reports
              </Link>
            </p>
          ) : null}
        </div>

        {notice ? (
          <div
            role="status"
            className="flex flex-wrap items-center gap-2 border-b px-4 py-2 text-sm"
          >
            <span>{notice.text}</span>
            {notice.undoId ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => void undo(notice.undoId as string)}
              >
                Undo
              </Button>
            ) : null}
          </div>
        ) : null}

        {total === 0 ? <p className="px-4 py-6 text-sm text-fg-muted">Nothing needs you</p> : null}
        {groups.map((g) => (
          <section key={g.group} aria-labelledby={`ig-${g.group}`}>
            <RankHeading group={g.group} count={g.items.length} id={`ig-${g.group}`} />
            <ol>
              {g.items.map((item) => (
                <InboxRow key={item.id} item={item} selected={item.id === selected} nowMs={nowMs} />
              ))}
            </ol>
          </section>
        ))}

        {foot ? (
          <div className="flex items-center gap-2 px-4 py-2.5 text-xs text-fg-muted">
            <span>{foot}</span>
            <Button
              type="button"
              variant="link"
              size="sm"
              aria-expanded={showHidden}
              className="h-auto p-0 text-xs"
              onClick={() => setShowHidden((v) => !v)}
            >
              Show
            </Button>
          </div>
        ) : null}
        {foot && showHidden ? (
          <HiddenList
            items={hiddenItems}
            busy={busy}
            error={error}
            onUndo={(id) => void undo(id)}
          />
        ) : null}
      </div>

      <div
        data-slot="inbox-detail"
        className={cn(
          "min-h-0 min-w-0 overflow-y-auto px-3 pt-3.5 tree:px-6 tree:pt-5",
          !selected && "hidden tree:block",
        )}
      >
        {selected ? (
          <Outlet context={outlet} />
        ) : quiet ? (
          <QuietPanel quiet={quiet} nowMs={nowMs} />
        ) : (
          <p className="text-sm text-fg-muted">
            The Quiet panel did not load. Reload to try again.
          </p>
        )}
      </div>
    </div>
  );
}
