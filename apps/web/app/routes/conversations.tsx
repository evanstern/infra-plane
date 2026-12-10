import { ActorTag, toActorTag } from "@infra-plane/ui/components/ds/actor-tag";
import { Button } from "@infra-plane/ui/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@infra-plane/ui/components/ui/table";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { SignInCard } from "~/components/sign-in-card";
import { formatTime, isSignedOut, loadSignedIn, type SignedOut } from "~/lib/api";
import { type ConversationSummary, listConversations } from "~/lib/qa-review";
import type { Route } from "./+types/conversations";

export function meta(_: Route.MetaArgs) {
  return [{ title: "Conversations - infra-plane" }];
}

export async function clientLoader() {
  return loadSignedIn(() => listConversations());
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return (
    <section>
      <h1 className="text-2xl font-semibold">Conversations</h1>
      <p className="mt-2 text-sm text-muted-foreground">Loading...</p>
    </section>
  );
}

/** The conversation list as a table: first question, who asked, turns, last activity. */
export function ConversationList({
  items,
  nextCursor,
  onMore,
  busy = false,
}: {
  items: readonly ConversationSummary[];
  nextCursor: string | null;
  onMore?: () => void;
  busy?: boolean;
}) {
  return (
    <>
      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground" data-slot="conversations-empty">
          No conversations yet.{" "}
          <Link to="/ask" className="underline">
            Ask a question
          </Link>{" "}
          to start one.
        </p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>First question</TableHead>
              <TableHead>Asked by</TableHead>
              <TableHead>Turns</TableHead>
              <TableHead>Last activity</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((c) => (
              <TableRow key={c.conversationId} data-slot="conversation-row">
                <TableCell className="max-w-[40ch] truncate">
                  <Link to={`/ask/${encodeURIComponent(c.conversationId)}`} className="underline">
                    {c.firstQuestion}
                  </Link>
                </TableCell>
                <TableCell>
                  <ActorTag {...toActorTag(c.actor)} />
                </TableCell>
                <TableCell>{c.turnCount}</TableCell>
                <TableCell>{formatTime(c.lastTurnAt)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {nextCursor && onMore ? (
        <Button type="button" variant="outline" disabled={busy} onClick={onMore}>
          Load more
        </Button>
      ) : null}
    </>
  );
}

export default function ConversationsPage({ loaderData }: Route.ComponentProps) {
  if (isSignedOut(loaderData)) return <SignInCard />;
  return <ConversationsView loaderData={loaderData} />;
}

function ConversationsView({
  loaderData,
}: {
  loaderData: Exclude<Route.ComponentProps["loaderData"], SignedOut>;
}) {
  const [items, setItems] = useState<ConversationSummary[]>(loaderData.items);
  const [cursor, setCursor] = useState<string | null>(loaderData.nextCursor);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setItems(loaderData.items);
    setCursor(loaderData.nextCursor);
  }, [loaderData]);

  async function more() {
    setBusy(true);
    setError(null);
    try {
      const page = await listConversations(cursor);
      setItems((prev) => [...prev, ...page.items]);
      setCursor(page.nextCursor);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unexpected error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-semibold">Conversations</h1>
      <p className="text-sm text-muted-foreground">
        Every question asked, by operators and agents. Open one to see its answers and citations.
      </p>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <ConversationList items={items} nextCursor={cursor} onMore={() => void more()} busy={busy} />
    </section>
  );
}
