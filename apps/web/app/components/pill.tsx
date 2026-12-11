import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import type { PillSpec } from "~/lib/runtime";

/** A pill from a spec of lib/runtime.ts: an existing state family with the runtime's word as detail. */
export function Pill({ spec }: { spec: PillSpec }) {
  return <StatusBadge family={spec.family} state={spec.state} detail={spec.detail} />;
}
