// The Guard row of Settings > Answer quality (spec 173 D9, SC5): off, or on with its chain and the
// newest eval run; Details shows what each stage does when the guard cannot answer and the three
// rates of each adapter with their intervals.
import { Button } from "@infra-plane/ui/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@infra-plane/ui/components/ui/table";
import { useCallback, useEffect, useState } from "react";
import { formatTime } from "~/lib/api";
import {
  type GuardStatus,
  getGuardStatus,
  guardFailLines,
  guardRowState,
  rateWithInterval,
  runGuardEval,
} from "~/lib/guard";
import { DetailList, RowDialog, SettingsRow, SettingsRows } from "./settings-row";

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : "Unexpected error");

export function GuardRow({ csrf }: { csrf: string | null }) {
  const [status, setStatus] = useState<GuardStatus | null>(null);
  const [unreadable, setUnreadable] = useState(false);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setStatus(await getGuardStatus());
    } catch {
      setUnreadable(true);
    }
  }, []);
  useEffect(() => {
    void refresh();
  }, [refresh]);

  if (unreadable || status === null) return null;

  async function onRun() {
    setBusy(true);
    setError(null);
    try {
      await runGuardEval(csrf);
      await refresh();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  const report = status.latestEval;
  return (
    <>
      <SettingsRows label="Guard">
        <SettingsRow
          name="Guard"
          state={guardRowState(status)}
          attrs={{ "data-slot": "guard-row", "data-guard": status.enabled ? "on" : "off" }}
          actions={
            status.enabled ? (
              <>
                <Button
                  type="button"
                  size="sm"
                  disabled={busy}
                  aria-label="Run the guard eval"
                  onClick={() => void onRun()}
                >
                  Run
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-label="Details of the guard"
                  onClick={() => setOpen(true)}
                >
                  Details
                </Button>
              </>
            ) : null
          }
        />
      </SettingsRows>
      {error ? (
        <p
          role="alert"
          className="rounded-md border border-destructive p-3 text-sm text-destructive"
        >
          {error}
        </p>
      ) : null}
      <RowDialog open={open} onClose={() => setOpen(false)} title="Details of the guard" wide>
        <div className="space-y-6">
          <DetailList
            items={[["Chain", status.chain.join(", then ")], ...guardFailLines(status)]}
          />
          {report ? (
            <div data-slot="guard-eval" className="space-y-2">
              <p className="text-sm text-fg-muted">
                Run {formatTime(report.at)}: {report.malicious} hostile and {report.benign} benign
                samples. Each rate shows its 95% interval.
              </p>
              <Table aria-label="Guard eval">
                <TableHeader>
                  <TableRow>
                    <TableHead>Adapter</TableHead>
                    <TableHead>Caught of hostile</TableHead>
                    <TableHead>Flagged of benign</TableHead>
                    <TableHead>Blocked of hostile</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {report.rows.map((r) => (
                    <TableRow key={r.adapter} data-slot="guard-eval-row">
                      <TableCell className="mono">{r.adapter}</TableCell>
                      <TableCell className="tabular-nums">
                        {rateWithInterval(r.catchRate, r.catchLow, r.catchHigh)}
                      </TableCell>
                      <TableCell className="tabular-nums">
                        {rateWithInterval(r.falseFlagRate, r.falseFlagLow, r.falseFlagHigh)}
                      </TableCell>
                      <TableCell className="tabular-nums">
                        {rateWithInterval(r.blockRate, r.blockLow, r.blockHigh)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : (
            <p className="text-sm text-fg-muted">
              No eval run yet. Choose Run to score the guard on the corpus.
            </p>
          )}
        </div>
      </RowDialog>
    </>
  );
}
