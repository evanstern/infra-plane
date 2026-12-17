import type { PlanPage } from "@infra-plane/contracts";
import { ActorTag, toActorTag } from "@infra-plane/ui/components/ds/actor-tag";
import { SectionTabs } from "@infra-plane/ui/components/ds/section-tabs";
import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { Button } from "@infra-plane/ui/components/ui/button";
import { Input } from "@infra-plane/ui/components/ui/input";
import { Label } from "@infra-plane/ui/components/ui/label";
import { formatAgo } from "@infra-plane/ui/lib/format";
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { useDrillCleanupLink } from "~/components/backups/drill-links";
import { SignInCard } from "~/components/sign-in-card";
import {
  formatTime,
  isSignedOut,
  listPlans,
  loadSignedIn,
  type Plan,
  planPath,
  type SignedOut,
} from "~/lib/api";
import { PLAN_TABS, type PlanTabId, tabForStatus, tabHolds } from "~/lib/plans-tabs";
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

/** Pages read after the first, so the Needs you count is of the whole list (500 plans at most). */
const MAX_PAGES = 10;

async function listAll(vmid: string, first: PlanPage | null): Promise<PlanPage> {
  let page = first ?? (await listPlans({ vmid }));
  const plans = [...page.plans];
  for (let i = 0; page.nextCursor && i < MAX_PAGES; i++) {
    page = await listPlans({ vmid, cursor: page.nextCursor });
    plans.push(...page.plans);
  }
  return { plans, nextCursor: page.nextCursor };
}

/** The plan's headline: its brief's title, else today's action and target. */
function PlanRow({ p, now }: { p: Plan; now: number }) {
  const fact = p.brief?.facts[0];
  const title = p.brief?.title ?? `${p.action} ${planTargetName(p.target)}`;
  const second = fact
    ? `${fact.label}: ${fact.value}`
    : `${planTargetName(p.target)} (${planTargetPlace(p.target, p.vmid)})`;
  return (
    <li>
      <Link
        to={planPath(p.id)}
        className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md px-3 py-2.5 hover:bg-muted"
      >
        <span className="shrink-0 sm:w-28">
          <StatusBadge family="Plan" state={p.status} />
        </span>
        <span className="min-w-0 flex-1 basis-56">
          <span className="block truncate font-medium">{title}</span>
          <span className="block truncate text-sm text-muted-foreground">{second}</span>
        </span>
        <span className="flex items-center gap-3 text-sm text-muted-foreground">
          <ActorTag {...toActorTag(p.requestedBy)} />
          <time dateTime={p.createdAt} title={formatTime(p.createdAt)}>
            {formatAgo(p.createdAt, now)}
          </time>
        </span>
      </Link>
    </li>
  );
}

function PlansView({
  loaderData,
}: {
  loaderData: Exclude<Route.ComponentProps["loaderData"], SignedOut>;
}) {
  const [search, setSearch] = useSearchParams();
  const [vmid, setVmid] = useState("");
  const [plans, setPlans] = useState<Plan[]>(loaderData.plans);
  const [truncated, setTruncated] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const cleanup = useDrillCleanupLink();
  const now = Date.now();

  useEffect(() => {
    let live = true;
    setPlans(loaderData.plans);
    listAll("", loaderData)
      .then((all) => {
        if (!live) return;
        setPlans(all.plans);
        setTruncated(all.nextCursor !== null);
      })
      .catch((e) => live && setError(e instanceof Error ? e.message : "Unexpected error"));
    return () => {
      live = false;
    };
  }, [loaderData]);

  async function filter() {
    setBusy(true);
    setError(null);
    try {
      const all = await listAll(vmid, null);
      setPlans(all.plans);
      setTruncated(all.nextCursor !== null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unexpected error");
    } finally {
      setBusy(false);
    }
  }

  const needsCount = plans.filter((p) => tabHolds("needs", p.status)).length;
  const asked = tabForStatus(search.get("status") ?? "");
  // The list opens on what needs you; with nothing there it opens on All.
  const selected: PlanTabId = asked ?? (needsCount > 0 ? "needs" : "all");

  const tabs = PLAN_TABS.map((t) => {
    const rows = plans.filter((p) => tabHolds(t.id, p.status));
    return {
      id: t.id,
      label: t.label,
      // A tab count means "needs you" (SectionTabs): only that tab carries one, and only when
      // something is waiting.
      ...(t.id === "needs" && rows.length > 0 ? { count: rows.length } : {}),
      content: (
        <>
          {t.id === "all" && needsCount === 0 && rows.length > 0 ? (
            <p className="text-sm text-muted-foreground">Nothing needs you.</p>
          ) : null}
          {rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t.id === "needs" ? "Nothing needs you." : "No plans here."}
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {rows.map((p) => (
                <PlanRow key={p.id} p={p} now={now} />
              ))}
            </ul>
          )}
        </>
      ),
    };
  });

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
          void filter();
        }}
      >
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

      <SectionTabs
        tabs={tabs}
        label="Plans by state"
        value={selected}
        onValueChange={(id) =>
          setSearch(
            (prev) => {
              const next = new URLSearchParams(prev);
              next.set("status", id);
              return next;
            },
            { replace: true },
          )
        }
      />
      {truncated ? (
        <p className="text-sm text-muted-foreground">
          Showing the newest {plans.length} plans. Filter by VM to narrow the list.
        </p>
      ) : null}
    </section>
  );
}
