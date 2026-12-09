import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "~/components/ui/card";
import { Label } from "~/components/ui/label";
import { useCsrf } from "~/components/vm-actions";
import {
  ApiError,
  actorLabel,
  applyPlan,
  decidePlan,
  formatTime,
  getPlan,
  type PlanDetail,
  type PlanStatus,
} from "~/lib/api";
import type { Route } from "./+types/plans.$id";

export function meta(_: Route.MetaArgs) {
  return [{ title: "Plan - infra-plane" }];
}

export async function clientLoader({ params }: Route.ClientLoaderArgs): Promise<PlanDetail> {
  return getPlan(params.id);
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

export function statusVariant(
  status: PlanStatus,
): "default" | "secondary" | "destructive" | "outline" {
  if (status === "pending" || status === "approved" || status === "applying") return "default";
  if (status === "applied") return "secondary";
  if (status === "rejected" || status === "expired" || status === "invalid") return "destructive";
  return "outline";
}

const ACTION_TEXT: Record<string, string> = {
  "vm.start": "Start the VM",
  "vm.shutdown": "Shut the VM down gracefully",
  "vm.reboot": "Reboot the VM",
  "snapshot.create": "Take a snapshot of the VM",
  "snapshot.rollback": "Roll the VM back to a snapshot",
};

function expectedResult(plan: PlanDetail): string {
  if (plan.expectedResult) return plan.expectedResult;
  const snap = typeof plan.params.name === "string" ? plan.params.name : "";
  switch (plan.action) {
    case "vm.start":
      return "The VM is running.";
    case "vm.shutdown":
      return "The VM is stopped. A VM that ignores the shutdown request fails the plan; no forced stop follows.";
    case "vm.reboot":
      return "The VM restarts and is running again.";
    case "snapshot.create":
      return `A snapshot named ${snap} exists on the VM.`;
    case "snapshot.rollback":
      return `The VM is at the state of snapshot ${snap}. A safety snapshot of the current state exists.`;
    default:
      return "";
  }
}

function formatRemaining(ms: number): string {
  if (ms <= 0) return "expired";
  const total = Math.floor(ms / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}m ${String(s).padStart(2, "0")}s`;
}

interface LogLine {
  step: number;
  n: number;
  text: string;
}

export default function PlanPage({ loaderData }: Route.ComponentProps) {
  const csrf = useCsrf();
  const [plan, setPlan] = useState<PlanDetail>(loaderData);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [applyRequested, setApplyRequested] = useState(false);
  const [nowMs, setNowMs] = useState(0);
  const [lines, setLines] = useState<LogLine[]>([]);
  const logRef = useRef<HTMLPreElement | null>(null);
  const planId = loaderData.id;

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

  const live = plan.status === "pending" || plan.status === "approved";
  const hasLog = applyRequested || plan.status === "applying" || plan.status === "applied";

  // Live task log. The stream replays from line 0, so a reopened page shows the whole log.
  useEffect(() => {
    if (!hasLog) return;
    setLines([]);
    const source = new EventSource(`/api/plans/${encodeURIComponent(planId)}/log`);
    source.addEventListener("line", (event) => {
      const line = JSON.parse((event as MessageEvent<string>).data) as LogLine;
      setLines((prev) => [...prev, line]);
    });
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

  useEffect(() => {
    const el = logRef.current;
    if (el && lines.length > 0) el.scrollTop = el.scrollHeight;
  }, [lines]);

  // While applying, poll the plan so step statuses and the outcome appear.
  useEffect(() => {
    if (plan.status !== "applying") return;
    const id = setInterval(() => void reload(), 2000);
    return () => clearInterval(id);
  }, [plan.status, reload]);

  async function decide(decision: "approve" | "reject") {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await decidePlan(planId, decision, plan.version, csrf);
      await reload();
    } catch (e) {
      if (e instanceof ApiError && (e.code === "stale_version" || e.status === 409)) {
        await reload();
        setNotice(
          "This plan changed while you were reviewing it. Review it again before deciding.",
        );
        setConfirmed(false);
      } else {
        setError(e instanceof Error ? e.message : "Unexpected error");
      }
    } finally {
      setBusy(false);
    }
  }

  async function apply() {
    setBusy(true);
    setError(null);
    setNotice(null);
    setApplyRequested(true);
    try {
      await applyPlan(planId, csrf);
    } catch (e) {
      if (e instanceof ApiError && (e.code === "drift" || e.code === "invalid")) {
        setApplyRequested(false);
        setNotice(
          "The VM changed after this plan was made, so the plan is invalidated. Plan the change again.",
        );
      } else {
        setError(e instanceof Error ? e.message : "Unexpected error");
      }
    } finally {
      await reload();
      setBusy(false);
    }
  }

  const remaining = Date.parse(plan.expiresAt) - nowMs;
  const snapName = typeof plan.params.name === "string" ? plan.params.name : "";
  const approveBlocked = plan.destructive && !confirmed;

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold">Plan: {ACTION_TEXT[plan.action] ?? plan.action}</h1>
        <Badge variant={statusVariant(plan.status)} aria-label={`Plan status: ${plan.status}`}>
          {plan.status}
        </Badge>
        {plan.outcome ? <Badge variant="outline">outcome: {plan.outcome}</Badge> : null}
      </div>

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

      {plan.destructive ? (
        <div
          role="alert"
          className="rounded-md border-2 border-destructive bg-destructive/10 p-4 text-sm"
        >
          <h2 className="text-base font-semibold text-destructive">Destructive action</h2>
          <p className="mt-1 font-medium">
            Rolling back to {snapName} replaces the VM's current state. Everything since that
            snapshot is lost, except the safety snapshot taken first (step 1).
          </p>
          <p className="mt-2 font-medium">Expected result: {expectedResult(plan)}</p>
          <p className="mt-2 font-mono text-xs">
            Raw action: {plan.action} on {plan.target.name} (VMID {plan.target.vmid}, node{" "}
            {plan.target.node}) params {JSON.stringify(plan.params)}
          </p>
        </div>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Target</h2>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-1 text-sm">
          <p>
            <span className="font-medium">{plan.target.name}</span>{" "}
            <Link to={`/vms/${plan.target.vmid}`} className="font-mono underline">
              VMID {plan.target.vmid}
            </Link>{" "}
            on node {plan.target.node}
          </p>
          <p>Action: {plan.action}</p>
          <p className="rounded-md bg-muted p-2 font-medium">
            Expected result: {expectedResult(plan)}
          </p>
          <p>
            Requested by {actorLabel(plan.requestedBy)} at {formatTime(plan.createdAt)}
          </p>
          {live ? (
            <p>
              Expires {formatTime(plan.expiresAt)}{" "}
              <span className="font-medium">
                ({nowMs > 0 ? formatRemaining(remaining) : "..."} left)
              </span>
            </p>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>State at plan time</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-sm">
            <dt className="text-muted-foreground">State</dt>
            <dd>{plan.fingerprint.status}</dd>
            <dt className="text-muted-foreground">Name</dt>
            <dd>{plan.fingerprint.name}</dd>
            <dt className="text-muted-foreground">Node</dt>
            <dd>{plan.fingerprint.node}</dd>
            <dt className="text-muted-foreground">Lock</dt>
            <dd>{plan.fingerprint.lock ?? "none"}</dd>
            {plan.fingerprint.snapshotPresent !== null ? (
              <>
                <dt className="text-muted-foreground">Snapshot present</dt>
                <dd>{plan.fingerprint.snapshotPresent ? "yes" : "no"}</dd>
              </>
            ) : null}
          </dl>
          <p className="mt-2 text-xs text-muted-foreground">
            Apply is refused if the VM no longer matches this state.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Steps</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <ol className="space-y-2 text-sm">
            {plan.steps.map((step) => (
              <li key={step.index} className="flex flex-wrap items-center gap-2">
                <span className="font-medium">Step {step.index + 1}:</span>
                <span className="font-mono">{step.kind}</span>
                {Object.keys(step.params).length > 0 ? (
                  <span className="font-mono text-xs text-muted-foreground">
                    {JSON.stringify(step.params)}
                  </span>
                ) : null}
                <Badge variant="outline">{step.status}</Badge>
                {step.message ? (
                  <span className="text-muted-foreground">{step.message}</span>
                ) : null}
              </li>
            ))}
          </ol>
        </CardContent>
      </Card>

      {plan.status === "pending" ? (
        <div className="space-y-3">
          {plan.destructive ? (
            <div className="flex items-center gap-2">
              <input
                id="confirm-destructive"
                type="checkbox"
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
              />
              <Label htmlFor="confirm-destructive">
                I understand the VM's current state will be lost.
              </Label>
            </div>
          ) : null}
          <div className="flex gap-2">
            <Button
              type="button"
              disabled={busy || approveBlocked}
              onClick={() => void decide("approve")}
            >
              Approve
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => void decide("reject")}
            >
              Reject
            </Button>
          </div>
        </div>
      ) : null}

      {plan.status === "approved" ? (
        <Button type="button" disabled={busy} onClick={() => void apply()}>
          Apply
        </Button>
      ) : null}

      {hasLog ? (
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>Task log</h2>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <pre
              ref={logRef}
              aria-label="Task log"
              role="log"
              className="max-h-80 overflow-auto rounded-md bg-muted p-3 font-mono text-xs"
            >
              {lines.length === 0
                ? "Waiting for output..."
                : lines.map((l) => `[step ${l.step + 1}] ${l.text}`).join("\n")}
            </pre>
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

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Trail</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="space-y-1 text-sm">
            {plan.approval ? (
              <li>
                {formatTime(plan.approval.decidedAt)}: {plan.approval.decision}d by{" "}
                {plan.approval.operator.displayName} (plan version {plan.approval.planVersion})
              </li>
            ) : null}
            {plan.trail.map((entry) => (
              <li key={entry.id}>
                {formatTime(entry.at)}: {entry.tool} by {actorLabel(entry.actor)} via{" "}
                {entry.surface}: {entry.outcome}
                {entry.reason ? ` (${entry.reason})` : ""}
              </li>
            ))}
            {!plan.approval && plan.trail.length === 0 ? (
              <li className="text-muted-foreground">No entries yet.</li>
            ) : null}
          </ul>
        </CardContent>
      </Card>
    </section>
  );
}
