import { SectionTabs } from "@infra-plane/ui/components/ds/section-tabs";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import { RunAbout, RunHypotheses } from "~/components/agents/run-about";
import { RunBrief } from "~/components/agents/run-brief";
import { RunPlanSection } from "~/components/agents/run-plan-section";
import { RunToolCalls } from "~/components/agents/run-tool-calls";
import { SignInCard } from "~/components/sign-in-card";
import { useCsrf } from "~/components/vm-actions";
import { isRunFinal, paperclipIssueUrl, runTimeline, toolCallsText } from "~/lib/agents";
import {
  type AgentRuntime,
  cancelRun,
  getPlan,
  getRun,
  getRunPullRequests,
  isSignedOut,
  listAgentRuntimes,
  loadSignedIn,
  type PlanDetail,
  type RunPullRequestView,
  type RunView,
  type SignedOut,
} from "~/lib/api";
import type { Route } from "./+types/agents.runs.$id";

export function meta(_: Route.MetaArgs) {
  return [{ title: "Agent run - infra-plane" }];
}

export async function clientLoader({ params }: Route.ClientLoaderArgs) {
  return loadSignedIn(() => getRun(params.id));
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return (
    <section>
      <h1 className="text-2xl font-semibold">Agent run</h1>
      <p className="mt-2 text-sm text-muted-foreground">Loading...</p>
    </section>
  );
}

export default function RunPage({ loaderData }: Route.ComponentProps) {
  if (isSignedOut(loaderData)) return <SignInCard />;
  return <RunPageView loaderData={loaderData} />;
}

const REFRESH_MS = 2000;

function RunPageView({
  loaderData,
}: {
  loaderData: Exclude<Route.ComponentProps["loaderData"], SignedOut>;
}) {
  const csrf = useCsrf();
  const [run, setRun] = useState<RunView>(loaderData);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [plans, setPlans] = useState<Record<string, PlanDetail>>({});
  const [runtime, setRuntime] = useState<AgentRuntime | null>(null);
  const [pullRequests, setPullRequests] = useState<RunPullRequestView[]>([]);
  const [tab, setTab] = useState("did");
  const runId = loaderData.id;
  const runtimeId = loaderData.runtimeId;

  // The runtime's kind and address (spec 079 D6); a failed read leaves the name alone.
  useEffect(() => {
    let live = true;
    void listAgentRuntimes().then(
      (l) => live && setRuntime(l.runtimes.find((r) => r.id === runtimeId) ?? null),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [runtimeId]);

  useEffect(() => {
    setRun(loaderData);
  }, [loaderData]);

  // The fix pull requests this run opened (spec 117 D10); read again as the run changes. A failed
  // read keeps what is shown.
  // biome-ignore lint/correctness/useExhaustiveDependencies: run.updatedAt stands for "the run changed"
  useEffect(() => {
    let live = true;
    void getRunPullRequests(runId).then(
      (l) => live && setPullRequests(l),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [runId, run.updatedAt]);

  const final = isRunFinal(run.state);
  const refreshRun = useCallback(() => {
    void getRun(runId).then(setRun, () => undefined);
  }, [runId]);
  // Refreshes while the run can still change; a failed read keeps what is shown.
  useEffect(() => {
    if (final) return;
    const id = setInterval(refreshRun, REFRESH_MS);
    return () => clearInterval(id);
  }, [final, refreshRun]);

  // Each proposed plan as the server has it now: the plan block, the Changed fact and the Plans line
  // read it. A failed read leaves the plan as a link.
  const readPlan = useCallback(async (id: string) => {
    try {
      const d = await getPlan(id);
      setPlans((prev) => ({ ...prev, [id]: d }));
    } catch {
      // The link to the plan page stays.
    }
  }, []);
  const planKey = run.planIds.join(",");
  // biome-ignore lint/correctness/useExhaustiveDependencies: planKey stands for run.planIds
  useEffect(() => {
    for (const id of run.planIds) void readPlan(id);
  }, [planKey, run.state, readPlan]);

  const cancel = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      setRun(await cancelRun(runId, csrf));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unexpected error");
    } finally {
      setBusy(false);
    }
  }, [runId, csrf]);

  const issueUrl = paperclipIssueUrl(runtime, run.externalRef);
  const timeline = runTimeline(run.events);
  // The plans the run waits on: the one it is held on, and any proposed plan still pending.
  const waitingPlans = final
    ? []
    : [
        ...new Set([
          ...(run.waitingOnPlanId ? [run.waitingOnPlanId] : []),
          ...run.planIds.filter((id) => plans[id]?.status === "pending"),
        ]),
      ];
  const cancelAction = final ? null : { busy, onCancel: () => void cancel() };
  const investigation = run.kind === "investigation";

  return (
    <section className="space-y-6">
      <nav aria-label="Breadcrumb" className="text-sm text-fg-muted">
        <Link to="/agents" className="text-fg-accent underline-offset-2 hover:underline">
          Automation
        </Link>{" "}
        › <span aria-current="page">Run</span>
      </nav>

      <RunBrief run={run} plans={plans} cancel={waitingPlans.length > 0 ? null : cancelAction} />

      {error ? (
        <p
          role="alert"
          className="rounded-md border border-destructive p-3 text-sm text-destructive"
        >
          {error}
        </p>
      ) : null}

      {waitingPlans.length > 0 ? (
        <RunPlanSection
          planIds={waitingPlans}
          plans={plans}
          reload={readPlan}
          onChanged={refreshRun}
          cancel={cancelAction}
        />
      ) : null}

      <SectionTabs
        label="Run sections"
        value={tab}
        onValueChange={setTab}
        tabs={[
          {
            id: "did",
            label: "What it did",
            count: run.toolCalls,
            countLabel: toolCallsText(run.toolCalls),
            content: <RunToolCalls timeline={timeline} dropped={run.eventsDropped} />,
          },
          ...(investigation
            ? [
                {
                  id: "thinks",
                  label: "What it thinks",
                  count: run.hypotheses.length,
                  countLabel: `${run.hypotheses.length} ${run.hypotheses.length === 1 ? "hypothesis" : "hypotheses"}`,
                  content: <RunHypotheses run={run} />,
                },
              ]
            : []),
          {
            id: "about",
            label: "About this run",
            content: (
              <RunAbout
                run={run}
                runtime={runtime}
                plans={plans}
                pullRequests={pullRequests}
                issueUrl={issueUrl}
              />
            ),
          },
        ]}
      />
    </section>
  );
}
