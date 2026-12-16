// Settings > Sources is retired (spec 082 D8): the context engines are in the Estate. This section
// is one line with a link. The row says how many engines are configured; no URL appears here, the
// engine's own page is where a value is shown.
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { getEngines } from "~/lib/api";
import { COULD_NOT_BE_READ, enginesState } from "~/lib/settings-states";
import { useReportSettingsSection } from "./settings-shell";

export function EnginesLinkSection() {
  const [list, setList] = useState<{ engines: readonly unknown[]; adapters: number } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    getEngines().then(
      (l) => {
        if (!cancelled) setList(l);
      },
      () => {
        if (!cancelled) setFailed(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  useReportSettingsSection(
    list ? enginesState(list.engines, list.adapters) : failed ? COULD_NOT_BE_READ : null,
  );
  return (
    <div data-slot="engines-link">
      <p className="text-sm">
        Context engines are now in the Estate.{" "}
        <Link to="/estate/engines" className="underline underline-offset-2">
          Open the context engines
        </Link>
      </p>
    </div>
  );
}
