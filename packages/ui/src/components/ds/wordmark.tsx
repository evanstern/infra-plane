import { cn } from "../../lib/utils";

/** The planes mark: two offset parallelograms, the control plane (blue) over the data plane (amber). */
export function WordmarkMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 28 24"
      aria-hidden="true"
      data-slot="wordmark-mark"
      className={cn("h-[1em] w-auto flex-none", className)}
    >
      <path d="M7 3 H25 L19 11 H1 Z" style={{ fill: "var(--brand-1)" }} />
      <path d="M10 13 H27 L21 21 H4 Z" style={{ fill: "var(--brand-2)" }} />
    </svg>
  );
}

/**
 * The wordmark (FR-010): the planes mark followed by "infra-plane" in Inter. Both follow the
 * theme through the brand tokens. Size it with a font size, for example `text-[15px]`.
 */
export function Wordmark({ className }: { className?: string }) {
  return (
    <span
      data-slot="wordmark"
      role="img"
      aria-label="infra-plane"
      className={cn(
        "inline-flex items-center gap-[0.3em] font-sans leading-none font-semibold tracking-[-0.025em] text-fg",
        className,
      )}
    >
      <WordmarkMark />
      <span aria-hidden="true">infra-plane</span>
    </span>
  );
}
