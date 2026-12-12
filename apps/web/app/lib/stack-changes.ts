// The Stack Changes tab's loader body (spec 044, 056, 058): the stack's timeline, its three-way
// drift view and its deploys. It lives here, not in the route module (route-chunk splitting, spec 043 D15). A drift
// read that fails leaves the section out; the timeline is the tab.
import { getStackDrift, type StackDrift } from "~/lib/api";
import { type DeploysResponse, loadDeploysOrNull } from "~/lib/deploys";
import { type ConfigCheckView, loadConfigCheckOrNull } from "~/lib/drift-checks";
import { parseStackKey } from "~/lib/runtime";
import { loadTimeline, type TimelineLoad } from "~/lib/timeline-load";

export type StackChangesLoad = TimelineLoad & {
  drift: StackDrift | null;
  /** The stack's deploys (spec 058); null when the read failed. */
  deploys: DeploysResponse | null;
  /** The latest scheduled check's config result for the stack (spec 073); null when none. */
  config?: ConfigCheckView | null;
};

export async function loadStackChanges(
  search: string,
  stackKey: string,
): Promise<StackChangesLoad> {
  const parsed = parseStackKey(stackKey);
  const [timeline, drift, deploys, config] = await Promise.all([
    loadTimeline(search, `stack:${stackKey}`),
    parsed ? getStackDrift(parsed.host, parsed.stack).catch(() => null) : Promise.resolve(null),
    parsed ? loadDeploysOrNull(parsed.host, parsed.stack) : Promise.resolve(null),
    parsed ? loadConfigCheckOrNull(parsed.host, parsed.stack) : Promise.resolve(null),
  ]);
  return { ...timeline, drift, deploys, config };
}
