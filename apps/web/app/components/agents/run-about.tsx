import { ActorTag } from "@infra-plane/ui/components/ds/actor-tag";
import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { Link } from "react-router";
import { runKindLabel, startedByText, subjectLink } from "~/lib/agents";
import {
  type AgentRuntime,
  formatTime,
  type PlanDetail,
  planPath,
  type RunPullRequestView,
  type RunView,
} from "~/lib/api";
import { RunFacts } from "./run-facts";

const muted = "text-fg-muted";
const link = "text-fg-accent underline-offset-2 hover:underline";

/** An evidence id: a link when it names an inbox item (`<kind>:<subject>#n`), plain text otherwise. */
function EvidenceRef({ id }: { id: string }) {
  const l = subjectLink(id.split("#")[0] ?? id);
  const inbox = l?.href.startsWith("/inbox/");
  return inbox && l ? (
    <Link to={l.href} className={`mono ${link}`}>
      {id}
    </Link>
  ) : (
    <span className="mono">{id}</span>
  );
}

/** "What it thinks" (spec 053 D4, D7; spec 155): the newest state of each hypothesis. */
export function RunHypotheses({ run }: { run: RunView }) {
  if (run.hypotheses.length === 0) {
    return (
      <p className="m-0 text-sm text-muted-foreground">
        None yet. The agent has not recorded a hypothesis.
      </p>
    );
  }
  return (
    <ul aria-label="Hypotheses" className="m-0 grid list-none gap-3 p-0 text-sm">
      {run.hypotheses.map((h) => (
        <li key={h.id} data-slot="hypothesis" className="grid gap-1">
          <div className="flex flex-wrap items-start gap-2">
            <StatusBadge family="Hypothesis" state={h.state} />
            <p className="m-0 min-w-0 flex-1 font-medium [overflow-wrap:anywhere]">{h.statement}</p>
          </div>
          {h.evidence.length > 0 ? (
            <p className="m-0 flex flex-wrap items-center gap-x-2 text-xs text-fg-muted">
              <span>Why</span>
              {h.evidence.map((e) => (
                <EvidenceRef key={e} id={e} />
              ))}
            </p>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

/** "About this run" (spec 155): everything the old cards held that the brief does not carry. */
export function RunAbout({
  run,
  runtime,
  plans,
  pullRequests,
  issueUrl,
}: {
  run: RunView;
  runtime: AgentRuntime | null;
  plans: Record<string, PlanDetail>;
  pullRequests: readonly RunPullRequestView[];
  issueUrl: string | null;
}) {
  const subject = run.subject ? subjectLink(run.subject) : null;
  const facts: { label: string; value: React.ReactNode }[] = [
    {
      label: "Agent",
      value: (
        <>
          <ActorTag kind="agent" name={run.runtimeName} />{" "}
          <span data-slot="run-runtime" className={muted}>
            · runtime of kind {runtime ? runtime.kind : "unknown"}
          </span>
        </>
      ),
    },
    {
      label: "Kind",
      value: <span data-slot="run-kind">{runKindLabel(run.kind)}</span>,
    },
    {
      label: "Asked by",
      value: (
        <>
          <span className="capitalize">{startedByText(run.startedBy).replace("by ", "")}</span>{" "}
          <span className={muted}>· {formatTime(run.createdAt)}</span>
        </>
      ),
    },
  ];
  if (run.subject) {
    facts.push({
      label: "Subject",
      value: (
        <span data-slot="run-subject">
          {subject ? (
            <Link to={subject.href} className={`mono ${link}`}>
              {subject.label}
            </Link>
          ) : (
            <span className="mono">{run.subject}</span>
          )}
        </span>
      ),
    });
  }
  if (run.contextIds.length > 0) {
    facts.push({
      label: "About",
      value: run.contextIds.map((c, i) => (
        <span key={c}>
          {i > 0 ? ", " : ""}
          <span className="mono">{c}</span>
        </span>
      )),
    });
  }
  if (run.runbooks.length > 0) {
    facts.push({
      label: "Runbook loaded",
      value: (
        <ul aria-label="Runbooks loaded" className="m-0 grid list-none gap-1 p-0">
          {run.runbooks.map((b) => (
            <li key={b.id} data-slot="runbook-loaded">
              <span className="font-medium">Runbook loaded:</span> {b.title}{" "}
              <span className="mono text-xs text-fg-muted">{b.source}</span>
            </li>
          ))}
        </ul>
      ),
    });
  }
  facts.push({
    label: "What its key allows",
    value:
      "Read inventory, checks, metrics and logs. Propose plans. It cannot approve or run them.",
  });
  if (run.planIds.length > 0) {
    facts.push({
      label: "Plans",
      value: (
        <ul className="m-0 grid list-none gap-1 p-0">
          {run.planIds.map((id) => (
            <li key={id} className="flex flex-wrap items-center gap-2">
              {plans[id] ? <StatusBadge family="Plan" state={plans[id].status} /> : null}
              <Link to={planPath(id)} className={link}>
                Open the plan
              </Link>
              <span className="mono text-xs text-fg-muted [overflow-wrap:anywhere]">{id}</span>
            </li>
          ))}
        </ul>
      ),
    });
  }
  if (pullRequests.length > 0) {
    facts.push({
      label: "Pull requests",
      value: (
        <ul aria-label="Pull requests" className="m-0 grid list-none gap-1 p-0">
          {pullRequests.map((p) => (
            <li key={p.url} data-slot="run-pull-request" className="flex flex-wrap gap-x-2">
              {/^https?:\/\//.test(p.url) ? (
                <a href={p.url} target="_blank" rel="noopener noreferrer" className={link}>
                  {p.title}
                </a>
              ) : (
                <span>{p.title}</span>
              )}
              <span className="mono text-fg-muted">{p.repo}</span>
              <span className="text-fg-muted">{p.kind}</span>
            </li>
          ))}
        </ul>
      ),
    });
  }
  if (issueUrl) {
    facts.push({
      label: "Paperclip issue",
      value: (
        <span data-slot="run-issue-url" className="mono">
          {issueUrl}
        </span>
      ),
    });
  }
  facts.push({ label: "Run id", value: <span className="mono">{run.id}</span> });
  return (
    <div data-slot="run-about">
      <RunFacts facts={facts} slot="run-about-facts" />
    </div>
  );
}
