import { lazy, Suspense } from "react";
import { useOutletContext } from "react-router";
import { vmTabView } from "~/lib/views";
import type { VmLayoutData } from "~/lib/vm-layout";
import type { Route } from "./+types/estate.vms.$vmid.console";

export const handle = { view: vmTabView("console") };

export function meta({ params }: Route.MetaArgs) {
  return [{ title: `VM ${params.vmid} console - infra-plane` }];
}

// The console runs in the browser only: the page is rendered on the server without it.
const Console = lazy(() =>
  import("~/components/vm-console").then((m) => ({ default: m.VmConsole })),
);

export default function VmConsoleView() {
  const { vm } = useOutletContext<VmLayoutData>();
  return (
    <Suspense fallback={<p className="text-sm text-muted-foreground">Loading...</p>}>
      <Console vm={vm} />
    </Suspense>
  );
}
