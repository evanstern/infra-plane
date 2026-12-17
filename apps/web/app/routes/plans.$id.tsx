import {
  type HostCommandRunView,
  isHostCommandPlanAction,
  planLogLineFrameSchema,
  planLogTruncatedFrameSchema,
} from "@infra-plane/contracts";
import { type LogLine, LogStream } from "@infra-plane/ui/components/ds/log-stream";
import { ACTION_TEXT, PlanCard, patchOutcomeOf } from "@infra-plane/ui/components/ds/plan-card";
import { Button } from "@infra-plane/ui/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@infra-plane/ui/components/ui/card";
import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { MakeEvalCaseButton } from "~/components/evals/make-eval-case";
import { useRebootPlan } from "~/components/health/patch-links";
import { SignInCard } from "~/components/sign-in-card";
import { useCsrf } from "~/components/vm-actions";
import {
  ApiError,
  applyPlan,
  decidePlan,
  gateRefusalText,
  getPlan,
  getPlanOutput,
  isSignedOut,
  loadSignedIn,
  type PlanDetail,
  type SignedOut,
} from "~/lib/api";
import { incidentIdFromParam, incidentPagePath } from "~/lib/incidents";
import { planView } from "~/lib/views";
import type { Route } from "./+types/plans.$id";

export const handle = { view: planView, assist: "plans.plan" as const };

export function meta(_: Route.MetaArgs) {
  return [{ title: "Plan - infra-plane" }];
}

export async function clientLoader({ params }: Route.ClientLoaderArgs) {
  return loadSignedIn(() => getPlan(params.id));
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return (
    <section>
      <h1 className="text-2xl font-semibold">Plan</h1>
      <p className="mt-2 text-sm text-muted-foreground">Loading...</p>
    </section>
  );
}

export default function PlanPage({ loaderData }: Route.ComponentProps) {
  if (isSignedOut(loaderData)) return <SignInCard />;
  return <PlanView loaderData={loaderData} />;
}

function PlanView({
  loaderData,
}: {
  loaderData: Exclude<Route.ComponentProps["loaderData"], SignedOut>;
}) {
  const csrf = useCsrf();
  const [plan, setPlan] = useState<PlanDetail>(loaderData);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Why the apply half of an Approve and run was refused; the approval stands (ADR-0130).
  const [runRefusal, setRunRefusal] = useState<string | null>(null);
  const [applyRequested, setApplyRequested] = useState(false);
  const [nowMs, setNowMs] = useState(0);
  const [lines, setLines] = useState<LogLine[]>([]);
  const [truncatedAfter, setTruncatedAfter] = useState<number[]>([]);
  const planId = loaderData.id;
  // A plan opened from an incident page arrives with `?incident=<id>` (spec 066 D7): a link back.
  const [searchParams] = useSearchParams();
  const fromIncident = incidentIdFromParam(searchParams.get("incident"));
  const reboot = useRebootPlan(loaderData.vmid);

  useEffect(() => {
    setPlan(loaderData);
  }, [loaderData]);

  const reload = useCallback(async () => {
    try {
      setPlan(await getPlan(planId));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unexpected error");
    }
  }, [planId]);

  useEffect(() => {
    setNowMs(Date.now());
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  // A host command's output sits on its own record: read it once the command has settled.
  const [hostRun, setHostRun] = useState<HostCommandRunView | null>(null);
  const hostSettled = isHostCommandPlanAction(plan.action) && plan.status === "applied";
  useEffect(() => {
    if (!hostSettled) return;
    let current = true;
    getPlanOutput(planId)
      .then((v) => current && setHostRun(v.run))
      .catch(() => current && setHostRun(null));
    return () => {
      current = false;
    };
  }, [hostSettled, planId]);

  const patched = patchOutcomeOf(plan);
  const title = plan.brief?.title ?? `Plan: ${ACTION_TEXT[plan.action] ?? plan.action}`;
  const hasLog = applyRequested || plan.status === "applying" || plan.status === "applied";

  // Live task log. The stream replays from line 0, so a reopened page shows the whole log.
  useEffect(() => {
    if (!hasLog) return;
    setLines([]);
    setTruncatedAfter([]);
    const source = new EventSource(`/api/plans/${encodeURIComponent(planId)}/log`);
    // A frame that is not JSON, or does not match its contract, is skipped.
    const frame = <T,>(
      schema: { safeParse(v: unknown): { success: true; data: T } | { success: false } },
      event: Event,
    ): T | null => {
      try {
        const parsed = schema.safeParse(JSON.parse((event as MessageEvent<string>).data));
        return parsed.success ? parsed.data : null;
      } catch {
        return null;
      }
    };
    source.addEventListener("line", (event) => {
      const line = frame(planLogLineFrameSchema, event);
      if (line) setLines((prev) => [...prev, line]);
    });
    source.addEventListener("truncated", (event) => {
      const parsed = frame(planLogTruncatedFrameSchema, event);
      if (parsed) {
        const { after } = parsed;
        setTruncatedAfter((prev) => (prev.includes(after) ? prev : [...prev, after]));
      }
    });
    // The end frame carries nothing the page shows: it ends the stream however it parses.
    source.addEventListener("end", () => {
      source.close();
      void reload();
    });
    source.addEventListener("error", () => {
      // Closing stops the browser's automatic reconnect, which would replay the whole log.
      source.close();
    });
    return () => source.close();
  }, [hasLog, planId, reload]);

  // While applying, poll the plan so step statuses and the outcome appear.
  useEffect(() => {
    if (plan.status !== "applying") return;
    const id = setInterval(() => void reload(), 2000);
    return () => clearInterval(id);
  }, [plan.status, reload]);

  async function decide(
    decision: "approve" | "reject",
    version: number,
    overrideWarnings?: string[],
    thenRun = false,
  ) {
    setBusy(true);
    setError(null);
    setNotice(null);
    setRunRefusal(null);
    try {
      await decidePlan(
        planId,
        decision,
        version,
        csrf,
        undefined,
        overrideWarnings,
        // The plan page is where a tainted plan is reviewed; pressing Approve here is that review.
        plan.taint !== undefined,
      );
      if (thenRun) {
        // The second of the two gate calls. A refusal leaves the plan approved, with the band.
        await apply(true);
        return;
      }
      await reload();
    } catch (e) {
      if (e instanceof ApiError && (e.code === "stale-version" || e.status === 409)) {
        await reload();
        setNotice(
          "This plan changed while you were reviewing it. Review it again before deciding.",
        );
      } else if (e instanceof ApiError && e.code === "authz.denied") {
        // ADR-0100 D8: say why the decision is unavailable, with the server's reason.
        setNotice(`You cannot ${decision} this plan. ${e.detail ?? e.message}`);
      } else {
        setError(e instanceof Error ? e.message : "Unexpected error");
      }
    } finally {
      setBusy(false);
    }
  }

  async function apply(afterApprove = false) {
    setBusy(true);
    setError(null);
    setNotice(null);
    setRunRefusal(null);
    setApplyRequested(true);
    try {
      await applyPlan(planId, csrf);
    } catch (e) {
      if (afterApprove) {
        // Approve and run: the approval stands, and the band says why nothing ran.
        setApplyRequested(false);
        setRunRefusal(gateRefusalText(e));
      } else if (e instanceof ApiError && (e.code === "drift" || e.code === "invalid")) {
        setApplyRequested(false);
        setNotice(
          plan.target.kind === "stack"
            ? "The stack changed after this plan was made (a new declared revision, or a running image differs), so the plan is invalidated. Plan the deploy again."
            : "The VM changed after this plan was made, so the plan is invalidated. Plan the change again.",
        );
      } else {
        setError(e instanceof Error ? e.message : "Unexpected error");
      }
    } finally {
      await reload();
      setBusy(false);
    }
  }

  return (
    <section className="space-y-6">
      <nav aria-label="Breadcrumb" className="text-sm text-fg-muted">
        <Link to="/plans" className="underline-offset-2 hover:underline">
          Plans
        </Link>
        <span aria-hidden="true"> / </span>
        <span>{title}</span>
      </nav>
      <h1 className="text-2xl font-semibold">{title}</h1>

      {fromIncident ? (
        <p className="text-sm">
          Opened from{" "}
          <Link
            to={incidentPagePath(fromIncident)}
            className="text-fg-accent underline-offset-2 hover:underline"
          >
            its incident
          </Link>
          .
        </p>
      ) : null}

      {notice ? (
        <p role="status" className="rounded-md border p-3 text-sm">
          {notice}
        </p>
      ) : null}
      {error ? (
        <p
          role="alert"
          className="rounded-md border border-destructive p-3 text-sm text-destructive"
        >
          {error}
        </p>
      ) : null}

      {plan.status === "pending" && plan.soleApprover === true ? (
        <p role="status" data-slot="sole-approver" className="rounded-md border p-3 text-sm">
          You are the only approver for this plan; your approval is recorded as a self-approval.
        </p>
      ) : null}
      {plan.approval?.selfApproved === true ? (
        <p role="status" data-slot="self-approved" className="rounded-md border p-3 text-sm">
          Approved by the person who proposed it, as a self-approval: no other approver existed.
        </p>
      ) : null}

      <PlanCard
        plan={plan}
        nowMs={nowMs}
        busy={busy}
        onApprove={(version, overrides) => void decide("approve", version, overrides)}
        onApproveAndRun={(version, overrides) => void decide("approve", version, overrides, true)}
        onRun={() => void apply()}
        runRefusal={runRefusal}
        stepLogs={lines}
        hostRun={hostRun}
        onReject={() => void decide("reject", plan.version)}
      />

      {plan.status === "rejected" ? (
        <div data-slot="plan-eval-case" className="flex items-center gap-2">
          <MakeEvalCaseButton from={{ from: "plan", planId: plan.id }} />
          <span className="text-sm text-muted-foreground">
            Turns this rejected plan into a draft task case, so a run fails if the assistant
            proposes it again.
          </span>
        </div>
      ) : null}

      {hasLog ? (
        <div className="space-y-2">
          <LogStream
            lines={lines}
            running={plan.status === "applying" || (applyRequested && plan.status !== "applied")}
          />
          {truncatedAfter.map((after) => (
            <p key={after} data-slot="log-truncated-note" className="text-sm text-fg-muted">
              Times stop after line {after}; later lines come straight from the hypervisor.
            </p>
          ))}
        </div>
      ) : null}

      {plan.action === "host.patch" && patched ? (
        <Card data-slot="patch-outcome">
          <CardHeader>
            <CardTitle>
              <h2>Patch result</h2>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <p>
              {patched.changedCount} {patched.changedCount === 1 ? "package" : "packages"} changed
              {patched.outcome === "failed" ? "; the package manager failed" : ""}.
            </p>
            {patched.rebootRequired ? (
              <>
                <p className="font-medium">
                  Reboot required{patched.rebootReason ? `: ${patched.rebootReason}` : ""}
                </p>
                <p className="text-fg-muted">
                  The patch does not restart the VM. A reboot is its own plan, approved on its own.
                </p>
                <Button type="button" disabled={reboot.busy} onClick={() => void reboot.plan()}>
                  Plan a reboot
                </Button>
                {reboot.error ? (
                  <p role="alert" className="text-destructive">
                    {reboot.error}
                  </p>
                ) : null}
              </>
            ) : (
              <p className="text-fg-muted">No reboot required.</p>
            )}
          </CardContent>
        </Card>
      ) : null}

      {plan.outcome ? (
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>Outcome</h2>
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm">
            <p>
              <span className="font-medium">{plan.outcome}</span>
              {plan.outcomeMessage ? `: ${plan.outcomeMessage}` : ""}
            </p>
          </CardContent>
        </Card>
      ) : null}
    </section>
  );
}
