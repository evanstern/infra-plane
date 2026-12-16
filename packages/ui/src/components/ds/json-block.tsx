import { formatJson } from "../../lib/format-json";
import { cn } from "../../lib/utils";

/**
 * A JSON value as a formatted block (`formatJson`), set as text. Every JSON view in the app is
 * this component, so the indent and the font are the same on every screen.
 */
export function JsonBlock({
  value,
  label,
  className,
}: {
  value: unknown;
  /** The accessible name of the block. */
  label: string;
  className?: string;
}) {
  return (
    <section data-slot="json-block" aria-label={label} className={className}>
      <pre
        // The value is data, set as text; tabIndex lets the keyboard scroll a long one.
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region must take focus
        tabIndex={0}
        className={cn(
          "mono m-0 max-h-80 overflow-auto rounded-md border border-border bg-bg-sunken p-2 text-sm whitespace-pre-wrap [overflow-wrap:anywhere] outline-none focus-visible:ring-2 focus-visible:ring-ring",
        )}
      >
        {formatJson(value)}
      </pre>
    </section>
  );
}
