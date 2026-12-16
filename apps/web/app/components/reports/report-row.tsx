import { cn } from "@infra-plane/ui/lib/utils";
import type { ComponentType, ReactNode } from "react";
import { Link } from "react-router";

/**
 * One row of a report (spec 159): an icon for the kind when there is one, the subject, the words of
 * what is wrong (Needs you only), and a short trailing line. The whole row is a link when the subject
 * has a page, else plain text. Every report but Backups builds its rows from this.
 */
export function ReportRow({
  href,
  subject,
  icon: Icon,
  iconLabel,
  name,
  note,
  why,
  trailing,
  flagged,
  id,
  stale,
  action,
}: {
  href: string | null;
  /** The subject's key, for tests and the e2e walks. */
  subject: string;
  icon?: ComponentType<{ className?: string; role?: string; "aria-label"?: string }>;
  iconLabel?: string;
  name: ReactNode;
  /** A muted word after the name, such as "(not in inventory)" or the host. */
  note?: ReactNode;
  /** What is wrong, in words. Shown in the danger colour under the name. */
  why?: string;
  /** The right-hand side: when, how much. */
  trailing?: ReactNode;
  flagged?: boolean;
  /** An element id, so a link can open the row (the Inbox opens a health check this way). */
  id?: string;
  stale?: boolean;
  /** A control that sits beside the row's link, not inside it (a button inside a link is not valid). */
  action?: ReactNode;
}) {
  const className = cn(
    "flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2",
    href && "hover:bg-muted/50 focus-visible:bg-muted/50",
    stale && "bg-bg-sunken text-fg-muted",
  );
  const body = (
    <>
      {Icon ? (
        <Icon role="img" aria-label={iconLabel} className="size-4 shrink-0 text-muted-foreground" />
      ) : null}
      <span className="min-w-0 flex-1 basis-48">
        <span className="font-medium">{name}</span>
        {note ? <span className="ml-1 text-sm text-fg-muted">{note}</span> : null}
        {why ? (
          <span data-slot="report-why" className="block text-sm text-destructive">
            {why}
          </span>
        ) : null}
      </span>
      {trailing ? <span className="text-sm text-muted-foreground">{trailing}</span> : null}
    </>
  );
  const common = {
    "data-slot": "report-row",
    "data-subject": subject,
    "data-flagged": flagged ? "true" : undefined,
    className,
  } as const;
  return (
    <li id={id} className="flex items-center">
      {href ? (
        <Link to={href} {...common}>
          {body}
        </Link>
      ) : (
        <div {...common}>{body}</div>
      )}
      {action ? <span className="shrink-0 pr-3">{action}</span> : null}
    </li>
  );
}
