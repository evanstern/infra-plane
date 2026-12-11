import type { DiffPayload } from "@infra-plane/contracts";
import { useState } from "react";
import { DiffView } from "./diff-view";

/** Lines shown before the fold: about one screen of a narrow panel. */
export const DIFF_FOLD_LINES = 24;

/** `- status: running` to `status: running`: the gutter already carries the sign. */
const body = (text: string): string => text.replace(/^[-+] /, "");

/**
 * The server's field diff of two stored results in the Diff view (spec 041, additions §4.4).
 * Past a screen the lines fold, with a button to unfold; the frame's "Open full size" and cap
 * line stay where they are.
 */
export function DiffBlock({ payload }: { payload: DiffPayload }) {
  const [open, setOpen] = useState(false);
  const total = payload.lines.length;
  const folded = !open && total > DIFF_FOLD_LINES;
  const lines = folded ? payload.lines.slice(0, DIFF_FOLD_LINES) : payload.lines;
  const hunks =
    total === 0
      ? []
      : [
          {
            header: `${payload.unchanged} unchanged`,
            lines: lines.map((l) => ({
              kind: l.sign === "+" ? ("added" as const) : ("removed" as const),
              text: body(l.text),
            })),
          },
        ];
  return (
    <div data-slot="diff-block" className="grid min-w-0 gap-2 p-2">
      <DiffView
        file={`${payload.left.label} → ${payload.right.label}`}
        hunks={hunks}
        className="min-w-0"
      />
      {total > DIFF_FOLD_LINES ? (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
          className="justify-self-start text-sm text-fg-accent underline-offset-2 hover:underline"
        >
          {open ? "Fold" : `Show all ${total} lines`}
        </button>
      ) : null}
    </div>
  );
}
