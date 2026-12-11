/**
 * A count beside a label as plain text ("Inbox 8"): the number in the muted ink with tabular
 * numerals, no bubble, no hue (spec 031). The accessible name comes from a visually hidden phrase, the
 * label plus what is counted from the caller's `describe`, so a screen reader hears "Inbox, 8 items need you". Zero is shown.
 * Safe inside a link: the link takes its name from this element.
 */
export function CountText({
  label,
  count,
  describe,
  className,
}: {
  label: string;
  count: number;
  /** What the number counts, as a phrase: `(n) => `${n} items need you``. */
  describe: (n: number) => string;
  className?: string;
}) {
  return (
    <span data-slot="count-text" className={className}>
      <span data-slot="count-visible" aria-hidden="true">
        {label} <span className="text-[var(--fg-muted)] tabular-nums">{count}</span>
      </span>
      <span className="sr-only">{`${label}, ${describe(count)}`}</span>
    </span>
  );
}
