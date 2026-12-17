// The plans an incident links, read one by one with the client the chat block and the Inbox pane
// use (`getPlan`). A plan that is applying is read again every 2 s until it settles. A plan that
// cannot be read is reported, not hidden: the Plans tab still lists it by its id with its link.
import { useCallback, useEffect, useRef, useState } from "react";
import { getPlan, type PlanDetail } from "~/lib/api";

export interface LinkedPlans {
  /** The plans read so far, by id. */
  details: Readonly<Record<string, PlanDetail>>;
  /** Ids whose last read failed. */
  failed: ReadonlySet<string>;
  /** Read one plan again (after a decision or a run). */
  reload: (planId: string) => Promise<void>;
}

const POLL_MS = 2000;

export function useLinkedPlans(planIds: readonly string[]): LinkedPlans {
  const [details, setDetails] = useState<Record<string, PlanDetail>>({});
  const [failed, setFailed] = useState<ReadonlySet<string>>(new Set());
  const seen = useRef(new Set<string>());

  const reload = useCallback(async (planId: string) => {
    try {
      const d = await getPlan(planId);
      setDetails((cur) => ({ ...cur, [planId]: d }));
      setFailed((cur) => {
        if (!cur.has(planId)) return cur;
        const next = new Set(cur);
        next.delete(planId);
        return next;
      });
    } catch {
      setFailed((cur) => new Set(cur).add(planId));
    }
  }, []);

  const key = planIds.join("\n");
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` is the ids; each is read once
  useEffect(() => {
    for (const id of planIds) {
      if (seen.current.has(id)) continue;
      seen.current.add(id);
      void reload(id);
    }
  }, [key, reload]);

  const applying = Object.values(details)
    .filter((d) => d.status === "applying")
    .map((d) => d.id)
    .join("\n");
  useEffect(() => {
    if (applying === "") return;
    const ids = applying.split("\n");
    const timer = setInterval(() => {
      for (const id of ids) void reload(id);
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [applying, reload]);

  return { details, failed, reload };
}
