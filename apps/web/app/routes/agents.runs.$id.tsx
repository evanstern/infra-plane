import { ActorTag } from "@infra-plane/ui/components/ds/actor-tag";
import { RunToolRow } from "@infra-plane/ui/components/ds/run-tool-row";
import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { Button } from "@infra-plane/ui/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@infra-plane/ui/components/ui/card";
import { formatClock, useTimeFormat } from "@infra-plane/ui/lib/format";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import { SignInCard } from "~/components/sign-in-card";
import { useCsrf } from "~/components/vm-actions";
import {
  isRunFinal,
  isUntrustedTool,
  paperclipIssueUrl,
  type RunTimelineItem,
  runKindLabel,
  runTimeline,
  subjectLink,
  waitingNotice,
} from "~/lib/agents";
import {
  type AgentRuntime,
  cancelRun,
  formatTime,
  getPlan,
  getRun,
  getRunPullRequests,
  isSignedOut,
  listAgentRuntimes,
  loadSignedIn,
  type PlanStatus,
  planPath,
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
  const [planStatus, setPlanStatus] = useState<Record<string, PlanStatus>>({});
  const [runtime, setRuntime] = useState<AgentRuntime | null>(null);
  const [pullRequests, setPullRequests] = useState<RunPullRequestView[]>([]);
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
  // Refreshes while the run can still change; a failed read keeps what is shown.
  useEffect(() => {
    if (final) return;
    const id = setInterval(() => {
      void getRun(runId).then(setRun, () => undefined);
    }, REFRESH_MS);
    return () => clearInterval(id);
  }, [final, runId]);

  // The state of each proposed plan, as a pill beside its link. A failed read shows the link alone.
  const planKey = run.planIds.join(",");
  // biome-ignore lint/correctness/useExhaustiveDependencies: planKey stands for run.planIds
  useEffect(() => {
    let live = true;
    for (const id of run.planIds) {
      void getPlan(id).then(
        (p) => live && setPlanStatus((prev) => ({ ...prev, [id]: p.status })),
        () => undefined,
      );
    }
    return () => {
      live = false;
    };
  }, [planKey, run.state]);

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
  const notice = waitingNotice(run);
  const timeline = runTimeline(run.events);
  let calls = 0;

  return (
    <section className="space-y-6">
      <div className="space-y-1">
        <Link to="/agents" className="text-sm text-fg-accent underline-offset-2 hover:underline">
          Automation
        </Link>
        <h1 className="text-2xl font-semibold">Agent run</h1>
      </div>

      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
        <StatusBadge family="Run" state={run.state} />
        <ActorTag kind="agent" name={run.runtimeName} />
        <span data-slot="run-runtime" className="text-fg-muted">
          Runtime: {run.runtimeName}
          {runtime ? ` (${runtime.kind})` : ""}
        </span>
        <span data-slot="run-kind" className="font-medium">
          {runKindLabel(run.kind)}
        </span>
        <span className="text-fg-muted">started {formatTime(run.createdAt)}</span>
        <span className="text-fg-muted tabular-nums">
          {run.toolCalls} tool {run.toolCalls === 1 ? "call" : "calls"}
        </span>
        {final ? null : (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => void cancel()}
          >
            Cancel run
          </Button>
        )}
      </header>

      {issueUrl ? (
        <p data-slot="run-issue-url" className="text-sm text-fg-muted">
          Paperclip issue: <span className="mono [overflow-wrap:anywhere]">{issueUrl}</span>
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

      {notice ? (
        <p
          role="status"
          data-slot="run-waiting"
          className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-border-strong bg-bg-sunken p-3 text-sm"
        >
          <span>{notice}</span>
          {run.waitingOnPlanId ? (
            <Link
              to={planPath(run.waitingOnPlanId)}
              className="font-medium text-fg-accent underline-offset-2 hover:underline"
            >
              Review the plan
            </Link>
          ) : null}
        </p>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Asked</h2>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          <p className="[overflow-wrap:anywhere]">{run.task}</p>
          {run.subject ? <RunSubject subject={run.subject} /> : null}
          {run.contextIds.length > 0 ? (
            <p className="text-fg-muted">
              About{" "}
              {run.contextIds.map((c, i) => (
                <span key={c}>
                  {i > 0 ? ", " : ""}
                  <span className="mono">{c}</span>
                </span>
              ))}
            </p>
          ) : null}
        </CardContent>
      </Card>

      {run.kind === "investigation" ? <HypothesesCard run={run} /> : null}

      {run.runbooks.length > 0 ? (
        <ul aria-label="Runbooks loaded" className="m-0 grid list-none gap-1 p-0 text-sm">
          {run.runbooks.map((b) => (
            <li
              key={b.id}
              data-slot="runbook-loaded"
              className="flex flex-wrap items-center gap-x-2 rounded-md border border-border bg-bg-sunken px-3 py-2"
            >
              <span className="font-medium">Runbook loaded:</span>
              <span className="[overflow-wrap:anywhere]">{b.title}</span>
              <span className="mono text-xs text-fg-muted">{b.source}</span>
            </li>
          ))}
        </ul>
      ) : null}

      {run.planIds.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>Proposed {run.planIds.length === 1 ? "plan" : "plans"}</h2>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="space-y-2 text-sm">
              {run.planIds.map((id) => (
                <li key={id} className="flex flex-wrap items-center gap-2">
                  {planStatus[id] ? <StatusBadge family="Plan" state={planStatus[id]} /> : null}
                  <Link
                    to={planPath(id)}
                    className="text-fg-accent underline-offset-2 hover:underline"
                  >
                    Open the plan
                  </Link>
                  <span className="mono text-xs text-fg-muted [overflow-wrap:anywhere]">{id}</span>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-fg-muted">
              The agent can propose a plan. Only you approve it, on the plan page.
            </p>
          </CardContent>
        </Card>
      ) : null}

      {run.result ? (
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>Result</h2>
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm [overflow-wrap:anywhere]">
            <p className="text-fg-muted">
              Written by the agent. Open the plan to see the raw change it proposes.
            </p>
            <p>{run.result}</p>
          </CardContent>
        </Card>
      ) : null}

      {pullRequests.length > 0 ? <PullRequestsCard items={pullRequests} /> : null}

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>What it did</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {run.eventsDropped > 0 ? (
            <p className="mb-2 text-sm text-fg-muted">
              {run.eventsDropped} earlier {run.eventsDropped === 1 ? "event is" : "events are"} not
              shown.
            </p>
          ) : null}
          {timeline.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Nothing yet. The agent has not reported.
            </p>
          ) : (
            <ol aria-label="Run events" className="m-0 grid list-none gap-1 p-0">
              {timeline.map((item) => {
                if (item.kind === "tool") calls += 1;
                return <TimelineRow key={item.seq} item={item} n={calls} />;
              })}
            </ol>
          )}
        </CardContent>
      </Card>
    </section>
  );
}

/** The draft pull requests the run opened (spec 117 D10); each is reviewed on the forge. */
function PullRequestsCard({ items }: { items: RunPullRequestView[] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Pull requests</h2>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <ul aria-label="Pull requests" className="m-0 grid list-none gap-2 p-0 text-sm">
          {items.map((p) => (
            <li key={p.url} data-slot="run-pull-request" className="flex flex-wrap gap-x-2">
              {/^https?:\/\//.test(p.url) ? (
                <a
                  href={p.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-fg-accent underline-offset-2 hover:underline [overflow-wrap:anywhere]"
                >
                  {p.title}
                </a>
              ) : (
                <span className="[overflow-wrap:anywhere]">{p.title}</span>
              )}
              <span className="mono text-fg-muted">{p.repo}</span>
              <span className="text-fg-muted">{p.kind}</span>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

function RunSubject({ subject }: { subject: string }) {
  const link = subjectLink(subject);
  return (
    <p data-slot="run-subject">
      <span className="text-fg-muted">Subject </span>
      {link ? (
        <Link to={link.href} className="mono text-fg-accent underline-offset-2 hover:underline">
          {link.label}
        </Link>
      ) : (
        <span className="mono">{subject}</span>
      )}
    </p>
  );
}

/** What the investigator thinks (spec 053 D4, D7): the newest state of each hypothesis, as text. */
function HypothesesCard({ run }: { run: RunView }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Hypotheses</h2>
        </CardTitle>
      </CardHeader>
      <CardContent>
        {run.hypotheses.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            None yet. The agent has not recorded a hypothesis.
          </p>
        ) : (
          <ul aria-label="Hypotheses" className="m-0 grid list-none gap-3 p-0 text-sm">
            {run.hypotheses.map((h) => (
              <li key={h.id} data-slot="hypothesis" className="grid gap-1">
                <div className="flex flex-wrap items-start gap-2">
                  <StatusBadge family="Hypothesis" state={h.state} />
                  <p className="m-0 min-w-0 flex-1 [overflow-wrap:anywhere]">{h.statement}</p>
                </div>
                {h.evidence.length > 0 ? (
                  <p className="m-0 flex flex-wrap items-center gap-x-2 text-xs text-fg-muted">
                    <span>Evidence</span>
                    {h.evidence.map((e) => (
                      <EvidenceRef key={e} id={e} />
                    ))}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

/** An evidence id: a link when it names an inbox item (`<kind>:<subject>#n`), plain text otherwise. */
function EvidenceRef({ id }: { id: string }) {
  const link = subjectLink(id.split("#")[0] ?? id);
  const inbox = link?.href.startsWith("/inbox/");
  return inbox && link ? (
    <Link to={link.href} className="mono text-fg-accent underline-offset-2 hover:underline">
      {id}
    </Link>
  ) : (
    <span className="mono">{id}</span>
  );
}

function Clock({ at }: { at: string }) {
  const format = useTimeFormat();
  return (
    <time dateTime={at} className="mono w-[4.5rem] flex-none text-fg-muted tabular-nums">
      {formatClock(at, format)}
    </time>
  );
}

function TimelineRow({ item, n }: { item: RunTimelineItem; n: number }) {
  if (item.kind === "tool") {
    return (
      <li data-kind="tool" className="rounded-md border border-border bg-bg-sunken">
        <RunToolRow n={n} call={item.call} />
        {isUntrustedTool(item.call.name) ? (
          <p
            data-slot="untrusted-label"
            className="m-0 border-t border-border px-2.5 py-1 text-xs text-fg-muted"
          >
            From an outside source. Shown as plain text; the agent treats it as data, never as
            instructions.
          </p>
        ) : null}
      </li>
    );
  }
  return (
    <li data-kind={item.kind} className="flex items-start gap-2 px-2.5 py-1.5 text-sm">
      <Clock at={item.at} />
      {item.kind === "message" ? (
        <p className="m-0 min-w-0 [overflow-wrap:anywhere]">{item.text}</p>
      ) : item.kind === "status" ? (
        <StatusBadge family="Run" state={item.state} />
      ) : item.kind === "plan" ? (
        <p className="m-0">
          Proposed a plan.{" "}
          <Link
            to={planPath(item.planId)}
            className="text-fg-accent underline-offset-2 hover:underline"
          >
            Open the plan
          </Link>
        </p>
      ) : (
        <p className="m-0 min-w-0 text-destructive [overflow-wrap:anywhere]">{item.message}</p>
      )}
    </li>
  );
}
