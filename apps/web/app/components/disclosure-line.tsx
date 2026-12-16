import { cn } from "@infra-plane/ui/lib/utils";
import { ChevronDown } from "lucide-react";

/**
 * One line that opens in place (spec 161): a native `<details>`, so it works with the keyboard and
 * without script. `summary` is the line; `children` are what opens under it.
 */
export function DisclosureLine({
  summary,
  children,
  className,
  slot,
  defaultOpen,
}: {
  summary: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  slot?: string;
  defaultOpen?: boolean;
}) {
  return (
    <details
      data-slot={slot}
      open={defaultOpen}
      className={cn("group rounded-md border border-border", className)}
    >
      <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm marker:hidden [&::-webkit-details-marker]:hidden">
        {summary}
        <ChevronDown
          aria-hidden
          className="ml-auto size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
        />
      </summary>
      <div className="space-y-3 border-t border-border px-3 py-3 text-sm">{children}</div>
    </details>
  );
}
