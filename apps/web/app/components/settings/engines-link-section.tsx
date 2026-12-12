// Settings > Sources is retired (spec 082 D8): the context engines are in the Estate. This section
// is one line with a link, and shows only when at least one engine is configured, as the old list
// did. No URL appears here; the engine's own page is where a value is shown.
import { Card, CardContent, CardHeader, CardTitle } from "@infra-plane/ui/components/ui/card";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { getEngines } from "~/lib/api";

export function EnginesLinkSection() {
  const [configured, setConfigured] = useState(false);
  useEffect(() => {
    let cancelled = false;
    getEngines().then(
      (list) => {
        if (!cancelled) setConfigured(list.engines.length > 0);
      },
      () => {},
    );
    return () => {
      cancelled = true;
    };
  }, []);

  if (!configured) return null;
  return (
    <Card data-slot="engines-link">
      <CardHeader>
        <CardTitle>
          <h2>Context engines</h2>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <p className="text-sm">
          Context engines are now in the Estate.{" "}
          <Link to="/estate/engines" className="underline underline-offset-2">
            Open the context engines
          </Link>
        </p>
      </CardContent>
    </Card>
  );
}
