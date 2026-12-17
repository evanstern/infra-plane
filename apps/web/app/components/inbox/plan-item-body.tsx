// The plan block in the evidence pane of a plan item (spec 149, decision TASK-158 Q2). The pane
// reads the plan the item names (`<kind>:<planId>`), draws the shared block with its buttons and
// keeps `current` fresh: a decision or a run reads the plan again, and a run polls every 2 s until
// it settles, as chat does. The Inbox list is refreshed after each change, so an item that has
// become another (pending, then approved and not run) or has left shows the change at once. If
// the plan cannot be read, the pane falls back to the link to the plan page.
import { PlanBlock } from "@infra-plane/ui/components/ds/plan-block";
import { buttonVariants } from "@infra-plane/ui/components/ui/button";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { useCsrf } from "~/components/vm-actions";
import {
  ApiError,
  applyPlan,
  decidePlan,
  gateRefusalText,
  getPlan,
  type InboxItem,
  type PlanDetail,
} from "~/lib/api";
import { fullFromDetail, PLAN_MOVED, planNow } from "~/lib/qa-plans";
import { useNowMs } from "~/lib/use-now";
import { useInboxOutlet } from "./outlet-context";

/** The item kinds whose pane is the plan block. The id is `<kind>:<planId>`. */
export const PLAN_ITEM_KINDS: readonly string[] = ["plan.pending", "plan.approved-not-run"];
export const isPlanItemKind = (kind: string): boolean => PLAN_ITEM_KINDS.includes(kind);

const message = (e: unknown): string => (e instanceof Error ? e.message : "Unexpected error");

export function PlanItemBody({ item }: { item: InboxItem }) {
  const planId = item.id.slice(item.kind.length + 1);
  const csrf = useCsrf();
  const nowMs = useNowMs();
  const outlet = useInboxOutlet();
  // The layout hands its refresh through the outlet; keep the latest without re-running effects.
  const refreshList = useRef(outlet.refresh);
  refreshList.current = outlet.refresh;

  const [detail, setDetail] = useState<PlanDetail | null>(null);
  const [unreadable, setUnreadable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  // A run asked for from here: read again every 2 s until it settles (the apply call returns
  // only when the run ends).
  const [running, setRunning] = useState(false);

  const read = useCallback(async () => {
    try {
      setDetail(await getPlan(planId));
      setUnreadable(false);
    } catch (e) {
      setError(message(e));
      setUnreadable(true);
    }
  }, [planId]);

  useEffect(() => {
    void read();
  }, [read]);

  const polling = running || detail?.status === "applying";
  useEffect(() => {
    if (!polling) return;
    const timer = setInterval(() => void read(), 2000);
    return () => clearInterval(timer);
  }, [polling, read]);

  /** Read the plan again and the list with it: the item may now be another kind, or gone. */
  const settle = useCallback(async () => {
    await read();
    await refreshList.current().catch(() => undefined);
  }, [read]);

  const stale = (e: unknown) =>
    e instanceof ApiError && (e.code === "stale-version" || e.status === 409);

  async function decide(decision: "approve" | "reject", version: number) {
    setBusy(true);
    setError(null);
    try {
      await decidePlan(planId, decision, version, csrf);
    } catch (e) {
      if (stale(e)) {
        await settle();
        setError(PLAN_MOVED);
      } else {
        setError(message(e));
      }
      setBusy(false);
      return false;
    }
    await settle();
    setBusy(false);
    return true;
  }

  async function apply() {
    setRunning(true);
    try {
      await applyPlan(planId, csrf);
    } catch (e) {
      setRefusal(gateRefusalText(e));
    } finally {
      setRunning(false);
      await settle();
    }
  }

  async function approveAndRun(version: number) {
    setRefusal(null);
    if (await decide("approve", version)) {
      setBusy(true);
      await apply();
      setBusy(false);
    }
  }

  async function run() {
    setBusy(true);
    setRefusal(null);
    await apply();
    setBusy(false);
  }

  if (unreadable && !detail) {
    return (
      <div className="grid gap-2">
        <p role="alert" className="text-sm text-destructive">
          The plan could not be read here. {error}
        </p>
        <div>
          <Link to={item.action.href} className={buttonVariants({ variant: "default" })}>
            Open the plan page
          </Link>
        </div>
      </div>
    );
  }
  if (!detail) return <p className="text-sm text-muted-foreground">Loading the plan...</p>;

  const full = fullFromDetail(detail.brief?.title ?? item.entity.name, item.action.href, detail);
  return (
    <div data-slot="inbox-plan-block">
      <PlanBlock
        plan={detail.warnings ? { ...full, warnings: detail.warnings } : full}
        current={planNow(detail)}
        nowMs={nowMs}
        busy={busy}
        error={error}
        onApprove={(v) => void decide("approve", v)}
        onApproveAndRun={(v) => void approveAndRun(v)}
        onRun={() => void run()}
        runRefusal={refusal}
        onReject={() => void decide("reject", detail.version)}
      />
    </div>
  );
}
