// The evidence body of drift.detected (spec 056, D13): the stack's per-unit declared, on-host and
// running images. The item names the stack (`drift.detected:<host>/<stack>`); the units come from
// the stack's drift read.
import { useEffect, useState } from "react";
import { ConfigDiff } from "~/components/drift/drift-check-sections";
import { UnitsTable } from "~/components/drift/drift-sections";
import { getStackDrift, type InboxItem, type StackDrift } from "~/lib/api";
import { type ConfigCheckView, loadConfigCheckOrNull } from "~/lib/drift-checks";
import { parseStackKey } from "~/lib/runtime";

type Loaded = { drift: StackDrift | null } | null;

/** The stack's config diff rides along when the item's evidence has a config row (spec 073). */
const hasConfigEvidence = (item: InboxItem): boolean =>
  item.evidence.some((e) => e.kind === "config");

export function DriftBody({ item }: { item: InboxItem }) {
  const key = item.id.slice(item.kind.length + 1);
  const [loaded, setLoaded] = useState<Loaded>(null);
  const [failed, setFailed] = useState(false);
  const [config, setConfig] = useState<ConfigCheckView | null>(null);
  const wantsConfig = hasConfigEvidence(item);
  useEffect(() => {
    const parsed = parseStackKey(key);
    if (!parsed) {
      setLoaded({ drift: null });
      return;
    }
    let cancelled = false;
    getStackDrift(parsed.host, parsed.stack).then(
      (drift) => {
        if (!cancelled) setLoaded({ drift });
      },
      () => {
        if (!cancelled) setFailed(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [key]);
  useEffect(() => {
    const parsed = parseStackKey(key);
    if (!wantsConfig || !parsed) return;
    let cancelled = false;
    void loadConfigCheckOrNull(parsed.host, parsed.stack).then((c) => {
      if (!cancelled) setConfig(c);
    });
    return () => {
      cancelled = true;
    };
  }, [key, wantsConfig]);

  if (failed) {
    return <p className="text-sm text-muted-foreground">The stack's units could not be read.</p>;
  }
  if (loaded === null) return <p className="text-sm text-muted-foreground">Loading...</p>;
  if (loaded.drift === null) {
    return (
      <p className="text-sm text-muted-foreground">
        The stack is no longer in the drift report, so it has no units to show.
      </p>
    );
  }
  return (
    <section className="space-y-1">
      <h3 className="text-sm font-semibold">Declared vs running</h3>
      <UnitsTable
        units={loaded.drift.units}
        onHost={loaded.drift.onHost !== null}
        label="Declared vs running"
      />
      {config ? (
        <>
          <h3 className="pt-2 text-sm font-semibold">Config check</h3>
          <ConfigDiff config={config.config} label="Config check" />
        </>
      ) : null}
    </section>
  );
}
