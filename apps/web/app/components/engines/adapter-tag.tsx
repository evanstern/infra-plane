// The adapter tag and the personal tag (additions proposal 5a.3): small neutral outline labels.
// A tag is a label, not a state: no icon, no hue.
import { cn } from "@infra-plane/ui/lib/utils";

const TAG = "mono rounded border px-1.5 py-0.5 text-xs leading-none text-muted-foreground";

export function AdapterTag({ adapter, className }: { adapter: string; className?: string }) {
  return (
    <span data-slot="adapter-tag" className={cn(TAG, className)}>
      {adapter}
    </span>
  );
}

export function PersonalTag({ className }: { className?: string }) {
  return (
    <span data-slot="personal-tag" className={cn(TAG, "font-sans", className)}>
      personal
    </span>
  );
}
