import { ActorTag, toActorTag } from "@infra-plane/ui/components/ds/actor-tag";
import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { Button } from "@infra-plane/ui/components/ui/button";
import { Input } from "@infra-plane/ui/components/ui/input";
import { Label } from "@infra-plane/ui/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@infra-plane/ui/components/ui/table";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { useDrillCleanupLink } from "~/components/backups/drill-links";
import { SignInCard } from "~/components/sign-in-card";
import {
  formatTime,
  isSignedOut,
  listPlans,
  loadSignedIn,
  PLAN_STATUSES,
  type Plan,
  planPath,
  type SignedOut,
} from "~/lib/api";
import { plansView } from "~/lib/views";
import type { Route } from "./+types/plans";

// Workload targets (spec 044) carry workloadName; mount targets (spec 060) carry a name like a VM;
// stack targets (spec 058) carry the stack name.
const planTargetName = (
  target: { name: string } | { workloadName: string } | { stack: string },
): string =>
  "workloadName" in target ? target.workloadName : "stack" in target ? target.stack : target.name;

/**
 * A workload plan shows its host and stack, a mount plan its share, a VM plan its VMID. A host not
 * on a VM has none.
 */
const planTargetPlace = (
  target:
    | { vmid: number | null }
    | { host: string; stack: string }
    | { share: string }
    | { targetId: string },
  vmid: number | null,
): string =>
  "stack" in target
    ? `${target.host} / ${target.stack}`
    : "share" in target
      ? target.share
      : "targetId" in target
        ? `drill target ${target.targetId}`
        : String(vmid);

export const handle = { view: plansView };

export function meta(_: Route.MetaArgs) {
  return [{ title: "Plans - infra-plane" }];
}

export async function clientLoader() {
  return loadSignedIn(() => listPlans({}));
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return (
    <section>
      <h1 className="text-2xl font-semibold">Plans</h1>
      <p className="mt-2 text-sm text-muted-foreground">Loading...</p>
    </section>
  );
}

export default function PlansPage({ loaderData }: Route.ComponentProps) {
  if (isSignedOut(loaderData)) return <SignInCard />;
  return <PlansView loaderData={loaderData} />;
}

function PlansView({
  loaderData,
}: {
  loaderData: Exclude<Route.ComponentProps["loaderData"], SignedOut>;
}) {
  const [status, setStatus] = useState("");
  const [vmid, setVmid] = useState("");
  const [applied, setApplied] = useState({ status: "", vmid: "" });
  const [plans, setPlans] = useState<Plan[]>(loaderData.plans);
  const [cursor, setCursor] = useState<string | null>(loaderData.nextCursor);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const cleanup = useDrillCleanupLink();

  useEffect(() => {
    setPlans(loaderData.plans);
    setCursor(loaderData.nextCursor);
  }, [loaderData]);

  async function run(filter: { status: string; vmid: string }, from: string | null) {
    setBusy(true);
    setError(null);
    try {
      const page = await listPlans({ ...filter, cursor: from });
      setPlans((prev) => (from ? [...prev, ...page.plans] : page.plans));
      setCursor(page.nextCursor);
      setApplied(filter);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unexpected error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-semibold">Plans</h1>
      {cleanup.error ? (
        <p
          role="alert"
          className="rounded-md border border-destructive p-3 text-sm text-destructive"
        >
          {cleanup.error}
        </p>
      ) : null}
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          void run({ status, vmid }, null);
        }}
      >
        <div className="space-y-1.5">
          <Label htmlFor="plan-status">Status</Label>
          <select
            id="plan-status"
            className="h-9 rounded-md border border-input bg-transparent px-3 text-sm"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
          >
            <option value="">All</option>
            {PLAN_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="plan-vm">VM</Label>
          <Input
            id="plan-vm"
            inputMode="numeric"
            pattern="[0-9]*"
            placeholder="VMID"
            className="w-28"
            value={vmid}
            onChange={(e) => setVmid(e.target.value)}
          />
        </div>
        <Button type="submit" disabled={busy}>
          Filter
        </Button>
      </form>

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}

      {plans.length === 0 ? (
        <p className="text-sm text-muted-foreground">No plans match.</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Created</TableHead>
              <TableHead>Action</TableHead>
              <TableHead>VM</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Requested by</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {plans.map((p) => (
              <TableRow key={p.id}>
                <TableCell>{formatTime(p.createdAt)}</TableCell>
                <TableCell className="mono">{p.action}</TableCell>
                <TableCell>
                  {planTargetName(p.target)}{" "}
                  <span className="mono">({planTargetPlace(p.target, p.vmid)})</span>
                </TableCell>
                <TableCell>
                  <StatusBadge family="Plan" state={p.status} />
                </TableCell>
                <TableCell>
                  <ActorTag {...toActorTag(p.requestedBy)} />
                </TableCell>
                <TableCell className="text-right">
                  <Link
                    to={planPath(p.id)}
                    className="text-sm underline"
                    aria-label={`Open plan ${p.action} ${planTargetName(p.target)}`}
                  >
                    Open
                  </Link>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {cursor ? (
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          onClick={() => void run(applied, cursor)}
        >
          Load more
        </Button>
      ) : null}
    </section>
  );
}
