// Settings > Weekly retrospective (spec 177): the retrospective runs on its schedule; this is the
// "Run now" for a look right away. The result is a link to the review page, or why it did not run.
import { Button } from "@infra-plane/ui/components/ui/button";
import { useState } from "react";
import { Link } from "react-router";
import { gateRefusalText, runRetroNow } from "~/lib/api";
import { useReportSettingsSection } from "./settings-shell";

type Result =
  | { kind: "run"; id: string; proposals: number }
  | { kind: "stopped"; id: string }
  | { kind: "busy" }
  | { kind: "off" }
  | { kind: "error"; message: string };

export function RetrospectiveSection({ csrf }: { csrf: string | null }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  useReportSettingsSection({
    state: "Reads the audit log weekly and proposes what to keep.",
    attention: false,
  });

  async function runNow() {
    setBusy(true);
    setResult(null);
    try {
      const out = await runRetroNow(csrf);
      if (out.state === "disabled") setResult({ kind: "off" });
      else if (out.state === "busy") setResult({ kind: "busy" });
      else if (out.run) {
        setResult(
          out.state === "stopped"
            ? { kind: "stopped", id: out.run.id }
            : { kind: "run", id: out.run.id, proposals: out.run.proposals.length },
        );
      }
    } catch (e) {
      setResult({ kind: "error", message: gateRefusalText(e) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        The weekly retrospective reads the audit log for patterns worth keeping and files its
        proposals in the Inbox. Nothing is accepted until you do.
      </p>
      <Button type="button" disabled={busy} onClick={() => void runNow()}>
        Run now
      </Button>
      {result?.kind === "run" ? (
        <p role="status" className="text-sm">
          Done: {result.proposals} {result.proposals === 1 ? "proposal" : "proposals"}.{" "}
          <Link
            to={`/retrospective/${encodeURIComponent(result.id)}`}
            className="text-fg-accent underline-offset-2 hover:underline"
          >
            Open the review
          </Link>
        </p>
      ) : null}
      {result?.kind === "stopped" ? (
        <p role="status" className="text-sm">
          The run stopped: the audit log did not verify.{" "}
          <Link
            to={`/retrospective/${encodeURIComponent(result.id)}`}
            className="text-fg-accent underline-offset-2 hover:underline"
          >
            See why
          </Link>
        </p>
      ) : null}
      {result?.kind === "busy" ? (
        <p role="status" className="text-sm">
          A run is already in progress.
        </p>
      ) : null}
      {result?.kind === "off" ? (
        <p role="status" className="text-sm">
          The retrospective is off; enable a miner with IP_RETRO_MINERS.
        </p>
      ) : null}
      {result?.kind === "error" ? (
        <p role="alert" className="text-sm text-destructive">
          {result.message}
        </p>
      ) : null}
    </div>
  );
}
