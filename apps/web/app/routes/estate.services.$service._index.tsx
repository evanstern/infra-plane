import type { CoverageCell } from "@infra-plane/contracts";
import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { TimelineRow } from "@infra-plane/ui/components/ds/timeline-row";
import { Button } from "@infra-plane/ui/components/ui/button";
import { formatTime } from "@infra-plane/ui/lib/format";
import { useState } from "react";
import { Link, useOutletContext, useRevalidator } from "react-router";
import { StatusNoteControl } from "~/components/household/status-note-control";
import { ServiceForm } from "~/components/service-form";
import { checkPill } from "~/lib/health";
import { stackAddress } from "~/lib/runtime";
import type { ServiceLayoutData } from "~/lib/service-layout";
import { COLUMN_LABELS, placementText, serviceAddress } from "~/lib/services";

// The service's Overview tab (SPEC 7.2): purpose, placement, backup row, checks, coverage,
// documents and recent changes; "Edit facts" opens the form in place.
export function meta() {
  return [{ title: "Service overview - infra-plane" }];
}

const FAMILY_NAMES: Readonly<Record<string, string>> = {
  coverage: "Coverage",
  check: "Check",
  "backup-flag": "Backup flag",
  verification: "Verification",
  "restore-proof": "Restore proof",
};

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="space-y-2 rounded-md border p-4">
      <h2 className="text-base font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function CoverageList({ cells }: { cells: CoverageCell[] }) {
  return (
    <ul className="divide-y text-sm">
      {cells.map((cell) => (
        <li key={cell.column} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5">
          <Link
            to={cell.href}
            className="w-32 shrink-0 text-[var(--fg-accent)] underline-offset-2 hover:underline"
          >
            {COLUMN_LABELS[cell.column]}
          </Link>
          {cell.family === "count" ? (
            <span className="text-fg-muted tabular-nums">{cell.label}</span>
          ) : (
            <StatusBadge family={FAMILY_NAMES[cell.family] ?? cell.family} state={cell.state} />
          )}
          {cell.reason ? <span className="text-muted-foreground">{cell.reason}</span> : null}
        </li>
      ))}
    </ul>
  );
}

export default function ServiceOverview() {
  const { name, entry, stack, placementMissing, row, health, backupKey, recent } =
    useOutletContext<ServiceLayoutData>();
  const [editing, setEditing] = useState(false);
  const revalidator = useRevalidator();
  if (!entry) return null;
  const base = serviceAddress(name);

  if (editing) {
    return (
      <ServiceForm
        initial={entry}
        onCancel={() => setEditing(false)}
        onSaved={async () => {
          setEditing(false);
          await revalidator.revalidate();
        }}
      />
    );
  }

  const placement = entry.placement;
  const parsed = placement && "stack" in placement ? placement.stack : null;
  return (
    <div className="space-y-4">
      {placementMissing ? (
        <p
          role="alert"
          className="rounded-md border border-destructive p-3 text-sm text-destructive"
        >
          Placement not found: no runtime host reports {parsed ?? "the placement"}. Its image and
          log-cap columns have no evidence until it does.
        </p>
      ) : null}

      <div className="flex justify-end">
        <Button type="button" variant="outline" size="sm" onClick={() => setEditing(true)}>
          Edit facts
        </Button>
      </div>

      <section aria-label="Purpose" className="space-y-2 rounded-md border p-4">
        <h2 className="text-base font-semibold">Purpose</h2>
        <p className="text-sm">{entry.purpose || "No purpose has been written yet."}</p>
        {entry.notes ? <p className="text-sm text-muted-foreground">{entry.notes}</p> : null}
        {entry.household?.show ? (
          <p className="text-sm text-muted-foreground">
            Shown on the{" "}
            <Link
              to="/status"
              className="text-[var(--fg-accent)] underline-offset-2 hover:underline"
            >
              household status page
            </Link>{" "}
            as {entry.household.name ?? entry.displayName ?? entry.name}.
          </p>
        ) : null}
        <p className="text-xs text-muted-foreground">
          Catalog entry, version {entry.version}, saved {formatTime(entry.updatedAt)}
          {entry.updatedBy ? ` by ${entry.updatedBy}` : ""}.
        </p>
      </section>

      <StatusNoteControl service={name} />

      <Section title="Where it runs">
        <p className="text-sm">
          {stack ? (
            <Link
              to={stackAddress(stack.host.name, stack.detail.name)}
              className="mono text-[var(--fg-accent)] underline-offset-2 hover:underline"
            >
              {placementText(entry.placement)}
            </Link>
          ) : (
            <span className="mono">{placementText(entry.placement)}</span>
          )}
        </p>
      </Section>

      <Section title="Backups">
        <p className="text-sm">
          {entry.backup?.expected === "none" ? (
            <>Backups are not needed: {entry.backup.reason}</>
          ) : backupKey ? (
            <>
              Backed up as{" "}
              <Link
                to={`${base}/backups`}
                className="mono text-[var(--fg-accent)] underline-offset-2 hover:underline"
              >
                {backupKey}
              </Link>
              .
            </>
          ) : entry.backup === null ? (
            <>No backup is declared and none is known for this service.</>
          ) : (
            <>The backup subject {entry.backup.subject} is not known to the backup service.</>
          )}
        </p>
      </Section>

      {health ? (
        <Section title="Checks">
          <ul className="space-y-1 text-sm">
            {health.checks.slice(0, 5).map((c) => (
              <li key={c.id} className="flex items-center gap-2">
                <StatusBadge {...checkPill(c.state)} />
                <span>{c.name}</span>
              </li>
            ))}
          </ul>
          <Link
            to={`${base}/health`}
            className="text-sm text-[var(--fg-accent)] underline-offset-2 hover:underline"
          >
            Health tab
          </Link>
        </Section>
      ) : null}

      {row ? (
        <Section title="Coverage">
          <CoverageList cells={row.cells} />
        </Section>
      ) : null}

      {entry.docs.length > 0 ? (
        <Section title="Documents">
          <ul aria-label="Documents" className="space-y-1 text-sm">
            {entry.docs.map((d) => (
              <li key={`${d.title}:${d.ref}`}>
                {/^https?:\/\//.test(d.ref) ? (
                  <a
                    href={d.ref}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="text-[var(--fg-accent)] underline-offset-2 hover:underline"
                  >
                    {d.title}
                  </a>
                ) : (
                  <span>{d.title}</span>
                )}
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      <Section title="Recent changes">
        {recent.length === 0 ? (
          <p className="text-sm text-muted-foreground">No changes recorded.</p>
        ) : (
          <ol aria-label="Recent changes">
            {recent.map((event) => (
              <TimelineRow key={event.id} event={event} showEntity={false} />
            ))}
          </ol>
        )}
        <Link
          to={`${base}/changes`}
          className="text-sm text-[var(--fg-accent)] underline-offset-2 hover:underline"
        >
          All changes
        </Link>
      </Section>
    </div>
  );
}
