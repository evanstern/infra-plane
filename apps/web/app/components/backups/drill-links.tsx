// The two links phase 2 defined (spec 049 D7), handled the way the snapshot and power actions are:
// create the plan through the plan API, then land on its page. Nothing runs until it is approved.
import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { useCsrf } from "~/components/vm-actions";
import {
  createDrillCleanupPlan,
  createDrillPlan,
  createServiceDrillPlan,
  planPath,
} from "~/lib/api";

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : "Unexpected error");

/**
 * Plans a `drill.run` for a VM (a vmid) or a service (`service:<name>`, spec 082): on a click, or
 * once on arrival with `?plan=drill.run`.
 */
export function useDrillPlan(target: number | string, arrive: boolean) {
  const csrf = useCsrf();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);

  async function plan() {
    setBusy(true);
    setError(null);
    try {
      const created =
        typeof target === "number"
          ? await createDrillPlan(target, csrf)
          : await createServiceDrillPlan(target, csrf);
      await navigate(planPath(created.id));
    } catch (e) {
      setError(messageOf(e));
      setBusy(false);
    }
  }

  const wanted = arrive && params.get("plan") === "drill.run";
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs once per arrival, guarded by a ref
  useEffect(() => {
    if (!wanted || started.current) return;
    started.current = true;
    void plan();
  }, [wanted]);

  return { busy, error, plan };
}

/** `/plans?new=drill.cleanup&targetId=<id>`: plans the clean-up once and lands on the plan. */
export function useDrillCleanupLink() {
  const csrf = useCsrf();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);
  const targetId = params.get("new") === "drill.cleanup" ? params.get("targetId") : null;

  // biome-ignore lint/correctness/useExhaustiveDependencies: runs once per arrival, guarded by a ref
  useEffect(() => {
    if (!targetId || started.current) return;
    started.current = true;
    createDrillCleanupPlan(targetId, csrf).then(
      (created) => navigate(planPath(created.id), { replace: true }),
      (e) => setError(messageOf(e)),
    );
  }, [targetId]);

  return { error };
}
