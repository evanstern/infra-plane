// The evidence body of deploy.failed (spec 058, FR-007): the failed deploy's revision pair, the
// runner, and the runner's last events in order, and the revision a rollback would return to. The
// item id carries the stack (`deploy.failed:<host>/<stack>`); the record comes from the stack's
// deploy read. Events are redacted by the server before they are stored: no value to show.
import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { getDeploys, type InboxItem } from "~/lib/api";
import type { DeploysResponse } from "~/lib/deploys";
import { currentDeploy, kindWord, shortRevision } from "~/lib/deploys";
import { parseStackKey, stackAddress } from "~/lib/runtime";

export function DeployFailedBody({ item }: { item: InboxItem }) {
  const key = item.id.slice(item.kind.length + 1);
  const [loaded, setLoaded] = useState<DeploysResponse | null | "none">(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const parsed = parseStackKey(key);
    if (!parsed) {
      setLoaded("none");
      return;
    }
    let cancelled = false;
    getDeploys(parsed.host, parsed.stack).then(
      (d) => {
        if (!cancelled) setLoaded(d);
      },
      () => {
        if (!cancelled) setFailed(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [key]);

  if (failed) {
    return <p className="text-sm text-muted-foreground">The stack's deploys could not be read.</p>;
  }
  if (loaded === null) return <p className="text-sm text-muted-foreground">Loading...</p>;
  const latest = loaded === "none" ? undefined : loaded.deploys[0];
  const parsed = parseStackKey(key);
  if (loaded === "none" || !latest || !parsed) {
    return (
      <p className="text-sm text-muted-foreground">
        No deploy of the stack is recorded any more, so there is nothing more to show.
      </p>
    );
  }
  const current = currentDeploy(loaded.deploys);
  return (
    <section data-slot="deploy-failed-body" className="space-y-2">
      <h3 className="text-sm font-semibold">The {kindWord(latest)}</h3>
      <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-muted-foreground">Revision</dt>
        <dd className="mono">
          {latest.previousRevision ? `${shortRevision(latest.previousRevision)} → ` : ""}
          {shortRevision(latest.revision)}
        </dd>
        <dt className="text-muted-foreground">Runner</dt>
        <dd className="mono">{latest.runnerId}</dd>
        <dt className="text-muted-foreground">Outcome</dt>
        <dd>
          <StatusBadge family="Step" state={latest.outcome} />
        </dd>
        <dt className="text-muted-foreground">Events</dt>
        <dd>{latest.eventCount}</dd>
      </dl>
      {latest.lastEvents.length > 0 ? (
        <ol
          aria-label="Last runner events"
          className="m-0 list-none rounded-md bg-muted p-2 font-mono text-sm"
        >
          {latest.lastEvents.map((e) => (
            <li key={e.seq} data-kind={e.kind} className="break-all whitespace-pre-wrap">
              <span className="text-muted-foreground">{e.kind}</span> {e.text}
            </li>
          ))}
        </ol>
      ) : null}
      <p className="text-sm text-muted-foreground">
        {current
          ? `The last revision that deployed successfully is ${shortRevision(current.revision)}. `
          : "No earlier deploy succeeded, so there is nothing to roll back to. "}
        <Link to={`${stackAddress(parsed.host, parsed.stack)}/changes`} className="underline">
          Open the deploy history
        </Link>
      </p>
    </section>
  );
}
