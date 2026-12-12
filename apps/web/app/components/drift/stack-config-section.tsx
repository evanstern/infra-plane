import { formatTime } from "@infra-plane/ui/lib/format";
import { ConfigDiff, ConfigPill } from "~/components/drift/drift-check-sections";
import type { ConfigCheckView } from "~/lib/drift-checks";

/**
 * The Changes tab's "Config check" section (spec 073 US2): the latest scheduled check's result from
 * the stack's deploy runner in check mode, with its diff when it found one. The diff was redacted
 * and size-capped when the check stored it.
 */
export function StackConfigSection({ check }: { check: ConfigCheckView }) {
  return (
    <section aria-label="Config check" className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-lg font-semibold">Config check</h2>
        <ConfigPill config={check.config} />
        <span className="text-sm text-muted-foreground">
          checked {formatTime(check.finishedAt)}
        </span>
      </div>
      <ConfigDiff config={check.config} label="Latest config diff" />
    </section>
  );
}
