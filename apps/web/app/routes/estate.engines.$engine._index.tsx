import { useOutletContext } from "react-router";
import { EngineOverview } from "~/components/engines/engine-overview";
import type { EngineLayoutData } from "~/lib/engine-layout";

// The engine's Overview tab: its facts, a glance at the other tabs and what its adapter reports.
export function meta() {
  return [{ title: "Context engine overview - infra-plane" }];
}

export default function EngineOverviewRoute() {
  const { detail } = useOutletContext<EngineLayoutData>();
  return <EngineOverview detail={detail} />;
}
