import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { formatAgo } from "@infra-plane/ui/lib/format";
import { Link } from "react-router";
import type { InboxQuiet } from "~/lib/api";

/**
 * The Quiet panel (SPEC 6.6), shown when nothing is selected: what was checked and is not in the
 * inbox, which sources report and how long ago they last did, and the ranking rule in one
 * sentence. What is fine must not be invisible.
 */
export function QuietPanel({ quiet, nowMs }: { quiet: InboxQuiet; nowMs: number }) {
  return (
    <section aria-labelledby="quiet-h" className="grid max-w-[1000px] gap-4 pb-10">
      <h2 id="quiet-h" className="text-base font-semibold">
        Quiet: checked and not in the inbox
      </h2>

      <ul className="grid gap-2">
        {quiet.lines.map((line) => (
          <li
            key={`${line.pill.family}:${line.pill.state}:${line.href}`}
            className="flex flex-wrap items-center gap-3 text-sm"
          >
            <StatusBadge family={line.pill.family} state={line.pill.state} count={line.count} />
            <Link to={line.href} className="text-fg-accent underline-offset-2 hover:underline">
              {line.text}
            </Link>
          </li>
        ))}
      </ul>

      <div className="grid gap-2">
        <h3 className="text-sm font-semibold">Sources reporting</h3>
        <p className="text-sm text-fg-muted">
          {`${quiet.reporting.up} of ${quiet.reporting.total} sources reporting`}
        </p>
        <ul aria-label="Sources reporting" className="grid gap-2">
          {quiet.sources.map((source) => (
            <li
              key={`${source.kind}:${source.name}`}
              className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm"
            >
              <StatusBadge family="Check" state={source.check} />
              <span className="mono">{source.name}</span>
              <span className="text-xs text-fg-muted">
                {source.lastReadAt
                  ? `last read ${formatAgo(source.lastReadAt, nowMs)}`
                  : "no report yet"}
                {source.reason ? `: ${source.reason}` : ""}
              </span>
            </li>
          ))}
        </ul>
      </div>

      <p className="text-sm text-fg-muted">{quiet.rule}</p>
    </section>
  );
}
