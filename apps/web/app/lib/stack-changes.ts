// The Stack Changes tab's loader body (spec 044, spec 056): the stack's timeline and its three-way
// drift view. It lives here, not in the route module (route-chunk splitting, spec 043 D15). A drift
// read that fails leaves the section out; the timeline is the tab.
import { getStackDrift, type StackDrift } from "~/lib/api";
import { parseStackKey } from "~/lib/runtime";
import { loadTimeline, type TimelineLoad } from "~/lib/timeline-load";

export type StackChangesLoad = TimelineLoad & { drift: StackDrift | null };

export async function loadStackChanges(
  search: string,
  stackKey: string,
): Promise<StackChangesLoad> {
  const parsed = parseStackKey(stackKey);
  const [timeline, drift] = await Promise.all([
    loadTimeline(search, `stack:${stackKey}`),
    parsed ? getStackDrift(parsed.host, parsed.stack).catch(() => null) : Promise.resolve(null),
  ]);
  return { ...timeline, drift };
}
