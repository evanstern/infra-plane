// Settings > Memory (spec 179 D7): read only. Which adapter holds the notes, where, the last change
// and the counts. It never shows a credential; the remote is the URL with credentials removed.

import type { MemoryStatus } from "@infra-plane/contracts";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { gateRefusalText, getMemoryStatus } from "~/lib/api";
import { useReportSettingsSection } from "./settings-shell";

export function MemorySection() {
  const [status, setStatus] = useState<MemoryStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    getMemoryStatus().then(
      (s) => live && setStatus(s),
      (e) => live && setError(gateRefusalText(e)),
    );
    return () => {
      live = false;
    };
  }, []);

  useReportSettingsSection(
    error
      ? { state: "Could not load", attention: true }
      : status === null
        ? null
        : status.enabled
          ? {
              state: `${status.adapter ?? "memory"}, ${status.counts.pending} pending`,
              attention: false,
            }
          : { state: "Off", attention: false },
  );

  if (error) {
    return (
      <p role="alert" className="text-sm text-destructive">
        {error}
      </p>
    );
  }
  if (!status) return <p className="text-sm text-muted-foreground">Loading...</p>;
  if (!status.enabled) {
    return (
      <p className="text-sm text-muted-foreground">
        Memory is off. Set IP_MEMORY to turn it on; see the memory docs for the options.
      </p>
    );
  }
  return (
    <div className="space-y-2 text-sm">
      <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
        <dt className="font-semibold">Adapter</dt>
        <dd className="m-0">{status.adapter}</dd>
        {status.location ? (
          <>
            <dt className="font-semibold">Directory</dt>
            <dd className="m-0 mono">{status.location}</dd>
          </>
        ) : null}
        {status.remote ? (
          <>
            <dt className="font-semibold">Remote</dt>
            <dd className="m-0 mono">
              {status.remote} ({status.push ? "push on" : "push off"})
            </dd>
          </>
        ) : null}
        <dt className="font-semibold">Last change</dt>
        <dd className="m-0">
          {status.lastCommit
            ? `${status.lastCommit.subject} (${status.lastCommit.at.slice(0, 10)})`
            : "none yet"}
        </dd>
        <dt className="font-semibold">Notes</dt>
        <dd className="m-0">
          {status.counts.pending} pending, {status.counts.accepted} accepted,{" "}
          {status.counts.expired} expired
        </dd>
        <dt className="font-semibold">Expiry</dt>
        <dd className="m-0">{status.ttlDays} days after acceptance</dd>
      </dl>
      <Link to="/memory" className="text-fg-accent underline-offset-2 hover:underline">
        Open memory
      </Link>
    </div>
  );
}
