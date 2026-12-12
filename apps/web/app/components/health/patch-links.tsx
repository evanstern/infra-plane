// Planning a patch (spec 063 D6), handled the way the drill links are (components/backups/
// drill-links.tsx): create the plan through the plan API, then land on its page. Nothing runs
// until an operator approves it there. The inbox's secondary action arrives as
// `?plan=host.patch&scope=security` and plans once, guarded by a ref.
import type { HostPatchScope } from "@infra-plane/contracts";
import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { useCsrf } from "~/components/vm-actions";
import { createHostPatchPlan, createRebootPlan, planPath } from "~/lib/api";

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : "Unexpected error");

/** The scope an arrival link asks for, or null when it is not a patch link. */
export function arrivalScope(params: URLSearchParams): HostPatchScope | null {
  if (params.get("plan") !== "host.patch") return null;
  const scope = params.get("scope");
  return scope === "security" || scope === "all" ? scope : null;
}

/**
 * Plans a `host.patch` for a VM: on a click, or once on arrival when `arrive` says the link's
 * scope may be planned (the caller checks that the VM can be patched and has such updates).
 */
export function useHostPatchPlan(vmid: number | null, arrive: boolean) {
  const csrf = useCsrf();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);

  async function plan(scope: HostPatchScope) {
    if (vmid === null) return;
    setBusy(true);
    setError(null);
    try {
      const created = await createHostPatchPlan(vmid, scope, csrf);
      await navigate(planPath(created.id));
    } catch (e) {
      setError(messageOf(e));
      setBusy(false);
    }
  }

  const wanted = arrive ? arrivalScope(params) : null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs once per arrival, guarded by a ref
  useEffect(() => {
    if (!wanted || started.current) return;
    started.current = true;
    void plan(wanted);
  }, [wanted]);

  return { busy, error, plan };
}

/** Plans a `vm.reboot` for the VM a finished patch plan names, then lands on the new plan. */
export function useRebootPlan(vmid: number | null) {
  const csrf = useCsrf();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function plan() {
    if (vmid === null) return;
    setBusy(true);
    setError(null);
    try {
      const created = await createRebootPlan(vmid, csrf);
      await navigate(planPath(created.id));
    } catch (e) {
      setError(messageOf(e));
      setBusy(false);
    }
  }

  return { busy, error, plan };
}
