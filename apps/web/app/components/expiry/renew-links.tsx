// "Renew" for a certificate a renewal entry covers (spec 111), handled the way the drill and patch
// links are: create the `cert.renew` plan through the plan API, then land on its page. Nothing runs
// until an operator approves it there. The Inbox's Renew action arrives as
// `?plan=cert.renew&item=<id>` and plans once, guarded by a ref.
import { Button } from "@infra-plane/ui/components/ui/button";
import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { useCsrf } from "~/components/vm-actions";
import { createCertRenewPlan, planPath } from "~/lib/api";

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : "Unexpected error");

/** Plans a renewal for one expiry item, on a click or (with `arrive`) once on arrival. */
export function useCertRenewPlan(itemId: string | null, arrive: boolean) {
  const csrf = useCsrf();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);

  async function plan(item: string) {
    setBusy(true);
    setError(null);
    try {
      const created = await createCertRenewPlan(item, csrf);
      await navigate(planPath(created.id));
    } catch (e) {
      setError(messageOf(e));
      setBusy(false);
    }
  }

  const wanted = arrive && params.get("plan") === "cert.renew" ? params.get("item") : null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs once per arrival, guarded by a ref
  useEffect(() => {
    if (!wanted || started.current) return;
    started.current = true;
    void plan(wanted);
  }, [wanted]);

  return { busy, error, plan: () => (itemId ? plan(itemId) : Promise.resolve()) };
}

/** The row's "Renew" button: plans the renewal and opens the plan. */
export function RenewButton({ itemId, subject }: { itemId: string; subject: string }) {
  const { busy, error, plan } = useCertRenewPlan(itemId, false);
  return (
    <span className="inline-flex flex-col gap-1">
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={busy}
        aria-label={`Renew ${subject}`}
        onClick={() => void plan()}
      >
        {busy ? "Planning..." : "Renew"}
      </Button>
      {error ? (
        <span role="alert" className="text-xs text-destructive">
          {error}
        </span>
      ) : null}
    </span>
  );
}

/** Mounted on the Expiry report: plans the renewal an Inbox link asked for, and shows a failure. */
export function RenewArrival() {
  const { busy, error } = useCertRenewPlan(null, true);
  const [params] = useSearchParams();
  if (params.get("plan") !== "cert.renew") return null;
  return error ? (
    <p role="alert" className="rounded-md border border-destructive p-3 text-sm text-destructive">
      Could not plan the renewal: {error}
    </p>
  ) : busy ? (
    <p className="text-sm text-muted-foreground">Planning the renewal...</p>
  ) : null;
}
