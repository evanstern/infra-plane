import { Label } from "@infra-plane/ui/components/ui/label";

/**
 * The "Personal sources" switch of the composers (spec 071 D4). Off unless the operator turns it
 * on; the parent owns the choice and sends it with the next question. Shown only when a personal
 * source is configured.
 */
export function PersonalSourcesToggle({
  id,
  names,
  checked,
  onChange,
}: {
  /** Prefix of the element ids, so the Ask screen and the panel never share one. */
  id: string;
  names: readonly string[];
  checked: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <div data-slot="personal-sources" className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
      <input
        id={`${id}-personal`}
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        aria-describedby={`${id}-personal-hint`}
      />
      <Label htmlFor={`${id}-personal`} className="text-sm font-medium">
        Personal sources
      </Label>
      <span id={`${id}-personal-hint`} className="text-xs text-muted-foreground">
        {checked
          ? `Searching ${names.join(", ")} for the next question.`
          : `Off: ${names.join(", ")} not searched.`}
      </span>
    </div>
  );
}
