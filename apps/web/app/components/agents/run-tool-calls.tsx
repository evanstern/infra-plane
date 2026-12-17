import { RunToolLine } from "@infra-plane/ui/components/ds/run-tool-row";
import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { formatClock, useTimeFormat } from "@infra-plane/ui/lib/format";
import { Link } from "react-router";
import { isUntrustedTool, type RunTimelineItem } from "~/lib/agents";
import { planPath } from "~/lib/api";

function Clock({ at }: { at: string }) {
  const format = useTimeFormat();
  return (
    <time dateTime={at} className="mono w-[4.5rem] flex-none text-fg-muted tabular-nums">
      {formatClock(at, format)}
    </time>
  );
}

/** "What it did" (spec 155): each tool call one line in words, opening in place; the other events stay. */
export function RunToolCalls({
  timeline,
  dropped,
}: {
  timeline: readonly RunTimelineItem[];
  dropped: number;
}) {
  let calls = 0;
  return (
    <div className="space-y-2">
      {dropped > 0 ? (
        <p className="m-0 text-sm text-fg-muted">
          {dropped} earlier {dropped === 1 ? "event is" : "events are"} not shown.
        </p>
      ) : null}
      {timeline.length === 0 ? (
        <p className="m-0 text-sm text-muted-foreground">
          Nothing yet. The agent has not reported.
        </p>
      ) : (
        <ol aria-label="Run events" className="m-0 grid list-none gap-1.5 p-0">
          {timeline.map((item) => {
            if (item.kind === "tool") {
              calls += 1;
              return (
                <li key={item.seq} data-kind="tool">
                  <RunToolLine n={calls} call={item.call}>
                    {isUntrustedTool(item.call.name) ? (
                      <p data-slot="untrusted-label" className="m-0 text-xs text-fg-muted">
                        From an outside source. Shown as plain text; the agent treats it as data,
                        never as instructions.
                      </p>
                    ) : null}
                  </RunToolLine>
                </li>
              );
            }
            return (
              <li
                key={item.seq}
                data-kind={item.kind}
                className="flex items-start gap-2 px-2.5 py-1 text-sm"
              >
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
                  <p className="m-0 min-w-0 text-destructive [overflow-wrap:anywhere]">
                    {item.message}
                  </p>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
