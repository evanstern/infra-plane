import { Eye, Pencil, Play, SquareCheck, SquareDashedMousePointer } from "lucide-react";
import { cn } from "../../lib/utils";

/** What a tool or a suggestion's turn does (ADR-0022 item 10). `read` has no visible mark. */
export type Effect = "read" | "ui" | "record" | "change" | "run";

/** The mark's words and its spoken form, as the confirmed design draws them. */
export const EFFECT_MARKS: Record<Effect, { note: string; spoken: string }> = {
  read: { note: "", spoken: "read" },
  ui: { note: "this view", spoken: "acts on this view, writes nothing" },
  record: { note: "asks first", spoken: "writes a record after you confirm" },
  change: { note: "makes a plan", spoken: "makes a plan" },
  run: { note: "starts a run", spoken: "starts an agent run" },
};

const ICONS = {
  read: Eye,
  ui: SquareDashedMousePointer,
  record: SquareCheck,
  change: Pencil,
  run: Play,
} as const;

/**
 * An effect mark (additions §4.9): a small text tag with an icon beside a suggestion or a tool
 * row. `read` has no visible mark, only a visually hidden word. All marks are neutral
 * (`--bg-chip` on `--fg-muted`): they are told apart by their words and icons, never by a state
 * hue, and "makes a plan" is not amber.
 */
export function EffectMark({ effect, className }: { effect: Effect; className?: string }) {
  const mark = EFFECT_MARKS[effect];
  if (!mark.note) return <span className="sr-only">{mark.spoken}</span>;
  const Icon = ICONS[effect];
  return (
    <span
      data-slot="effect-mark"
      data-effect={effect}
      title={mark.spoken}
      className={cn(
        "inline-flex h-5 flex-none items-center gap-1 rounded-full bg-bg-chip pr-[7px] pl-[5px] text-[11px] font-medium whitespace-nowrap text-fg-muted",
        className,
      )}
    >
      <Icon aria-hidden="true" className="size-3 text-ic-neutral" />
      {mark.note}
      <span className="sr-only">: {mark.spoken}</span>
    </span>
  );
}
