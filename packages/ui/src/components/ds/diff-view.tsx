import { cn } from "../../lib/utils";

export type DiffLineKind = "context" | "added" | "removed";

export interface DiffLine {
  kind: DiffLineKind;
  text: string;
}

export interface DiffHunk {
  header: string;
  lines: readonly DiffLine[];
}

const GUTTER: Record<DiffLineKind, string> = {
  context: " ",
  added: "+",
  removed: "−",
};

/**
 * A change shown as a file name line and hunks of lines (spec 031). Added and removed lines
 * differ by mark, strike-through and a word a screen reader announces, never by red or amber:
 * a removed line sits on the neutral pale fill with struck text, an added line on the ok pale
 * fill. The caller parses its source into hunks. Long lines scroll sideways inside the view.
 */
export function DiffView({
  file,
  hunks,
  className,
}: {
  file: string;
  hunks: readonly DiffHunk[];
  className?: string;
}) {
  return (
    <figure
      data-slot="diff-view"
      className={cn(
        "m-0 overflow-hidden rounded-md border border-[var(--border)] bg-[var(--bg-panel)] font-mono text-[12px] leading-5",
        className,
      )}
    >
      <figcaption className="border-b border-[var(--border)] bg-[var(--bg-panel)] px-3 py-1.5 text-[var(--fg-muted)]">
        {file}
      </figcaption>
      {hunks.length === 0 ? (
        <p className="m-0 px-3 py-2 text-[var(--fg-muted)]">No changes</p>
      ) : (
        <div className="relative overflow-x-auto">
          <div className="min-w-max">
            {hunks.map((hunk, h) => (
              // The change is static once rendered: hunks have no id, and order is their identity.
              // biome-ignore lint/suspicious/noArrayIndexKey: hunks and lines are positional
              <div key={h} data-slot="diff-hunk">
                <div className="bg-[var(--bg-sunken)] px-3 py-0.5 text-[var(--fg-muted)]">
                  {hunk.header}
                </div>
                {hunk.lines.map((line, i) => (
                  <div
                    // biome-ignore lint/suspicious/noArrayIndexKey: hunks and lines are positional
                    key={i}
                    data-kind={line.kind}
                    className={cn(
                      "flex whitespace-pre",
                      line.kind === "added" && "bg-[var(--pill-ok-bg)] text-[var(--fg)]",
                      line.kind === "removed" &&
                        "bg-[var(--pill-neutral-bg)] text-[var(--pill-neutral-fg)]",
                      line.kind === "context" && "text-[var(--fg)]",
                    )}
                  >
                    <span
                      data-slot="diff-gutter"
                      aria-hidden="true"
                      className="w-6 shrink-0 select-none text-center text-[var(--fg)]"
                    >
                      {GUTTER[line.kind]}
                    </span>
                    <span
                      data-slot="diff-text"
                      className={cn("pr-3", line.kind === "removed" && "line-through")}
                    >
                      {line.kind === "added" && <span className="sr-only">added: </span>}
                      {line.kind === "removed" && <span className="sr-only">removed: </span>}
                      {line.text}
                    </span>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      )}
    </figure>
  );
}
