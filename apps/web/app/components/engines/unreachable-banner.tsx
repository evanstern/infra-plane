// The unreachable banner (spec 085 D3): the facts of the streak and two controls. "Test the
// connection" runs one search with a fixed query through Try a search's API, so it is audited and
// recorded as an engine call like any other.
import type { EngineDetail, EngineSearchResult } from "@infra-plane/contracts";
import { Button } from "@infra-plane/ui/components/ui/button";
import { Card, CardContent } from "@infra-plane/ui/components/ui/card";
import { formatTime } from "@infra-plane/ui/lib/format";
import { useState } from "react";
import { Link } from "react-router";
import { useCsrf } from "~/components/vm-actions";
import { trySearchEngine } from "~/lib/api";
import {
  CONNECTION_TEST_QUERY,
  lastAnsweredText,
  tryFailureText,
  unreachableFactsText,
} from "~/lib/engines";
import { inboxItemPath } from "~/lib/inbox";

export function UnreachableBanner({ detail, nowMs }: { detail: EngineDetail; nowMs?: number }) {
  const csrf = useCsrf();
  const u = detail.unreachable;
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<{ result: EngineSearchResult; at: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (detail.engine.state !== "unreachable" || u === null) return null;

  async function test() {
    setBusy(true);
    setError(null);
    try {
      const result = await trySearchEngine(detail.engine.name, CONNECTION_TEST_QUERY, csrf);
      setOutcome({ result, at: new Date().toISOString() });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unexpected error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card data-slot="unreachable-banner" role="region" aria-label="This engine is not answering">
      <CardContent className="space-y-2 pt-4 text-sm">
        <p className="font-medium">{detail.engine.name} is not answering.</p>
        <p>{unreachableFactsText(u)}</p>
        <p>{lastAnsweredText(u.lastAnsweredAt, nowMs ?? Date.now())}</p>
        <p className="text-muted-foreground">
          Answers go on without it and say so on their Sources line.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" onClick={test} disabled={busy}>
            {busy ? "Testing..." : "Test the connection"}
          </Button>
          <Link
            to={inboxItemPath(`engine.unreachable:${detail.engine.name}`)}
            className="underline"
          >
            Open the Inbox item
          </Link>
        </div>
        {outcome ? (
          <p data-slot="connection-test" role="status">
            {outcome.result.outcome === "ok"
              ? `Test at ${formatTime(outcome.at)}: it answered in ${outcome.result.ms} ms. The engine reads reachable after the next page load.`
              : `Test at ${formatTime(outcome.at)}: ${tryFailureText(outcome.result.outcome, outcome.result.ms, outcome.result.error)}`}
          </p>
        ) : null}
        {error ? <p role="alert">{error}</p> : null}
      </CardContent>
    </Card>
  );
}
