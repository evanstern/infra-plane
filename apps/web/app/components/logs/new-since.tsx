// "New since yesterday" (spec 061, US3): patterns that appeared in the last 24 hours and patterns
// that rose tenfold, each with its count, first seen, an example line and a link that queries it.

import { useEffect, useState } from "react";
import { Link } from "react-router";
import { ApiError, formatTime, getNewSince, type PatternReport } from "~/lib/api";
import { patternQueryHref } from "~/lib/logs";

export function NewSinceView({ entity }: { entity?: string }) {
  const [report, setReport] = useState<PatternReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setReport(null);
    setError(null);
    getNewSince({ hours: 24, ...(entity ? { entity } : {}) }).then(
      (r) => {
        if (!cancelled) setReport(r);
      },
      (e: unknown) => {
        if (!cancelled)
          setError(e instanceof ApiError ? (e.detail ?? e.message) : "Unexpected error");
      },
    );
    return () => {
      cancelled = true;
    };
  }, [entity]);

  if (error)
    return (
      <p role="alert" className="rounded-md border border-destructive p-3 text-sm text-destructive">
        {error}
      </p>
    );
  if (!report) return <p className="text-sm text-muted-foreground">Loading...</p>;
  return (
    <section aria-label="New since yesterday" className="space-y-3">
      <p className="text-sm text-muted-foreground">
        Patterns in the last {report.hours} hours that did not occur in the {report.hours} before,
        and patterns that rose tenfold or more. Examined {report.scanned.toLocaleString("en-US")}{" "}
        lines.
        {report.sampled
          ? " Sampled: the scan limit cut a window short, so older lines are left out."
          : ""}
      </p>
      {report.patterns.length === 0 ? (
        <p className="text-sm">Nothing new.</p>
      ) : (
        <ul className="space-y-3">
          {report.patterns.map((p) => (
            <li
              key={`${p.change}:${p.entity ?? ""}:${p.template}`}
              className="rounded-md border p-3"
            >
              <p className="text-sm font-medium">
                <span className="mr-2">
                  {p.change === "new" ? "New" : `Rising x${p.factor ?? "?"}`}
                </span>
                <span className="mono">{p.template}</span>
              </p>
              <p className="text-sm text-muted-foreground">
                {p.count} line{p.count === 1 ? "" : "s"} now, {p.previousCount} before. First seen{" "}
                {formatTime(p.firstSeen)}
                {p.entity ? ` on ${p.entity}` : ""}.
              </p>
              <p className="mono mt-1 break-all text-xs">{p.example}</p>
              <Link className="mt-1 inline-block text-sm underline" to={patternQueryHref(p)}>
                Query this pattern
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
