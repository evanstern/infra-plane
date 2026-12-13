// Settings > Audit export (spec 123, ADR-0111): where the audit log is pushed as OpenTelemetry
// GenAI spans, the cursor, the last push and the last error. Actions edit the app's record; the
// audit log itself is never changed. Headers show by the name of their secret reference with set
// or missing, never a value.
import type { AuditExportView } from "@infra-plane/contracts";
import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { Button } from "@infra-plane/ui/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@infra-plane/ui/components/ui/card";
import { Dialog, DialogContent } from "@infra-plane/ui/components/ui/dialog";
import { useCallback, useEffect, useState } from "react";
import { getAuditExport, putAuditExport, resetAuditExport } from "~/lib/api";
import { overrideNames, whenText } from "~/lib/audit-export";
import { AuditExportForm } from "./audit-export-form";

const ORIGIN_TEXT = { none: "not set up", file: "audit export file", app: "app" } as const;

function Status({ view }: { view: AuditExportView }) {
  switch (view.status) {
    case "ok":
      return <StatusBadge family="Check" state="up" aria-label="ok" />;
    case "error":
      return <StatusBadge family="Check" state="down" detail="last push failed" />;
    case "idle":
      return <StatusBadge family="Coverage" state="not-applicable" detail="waiting for rows" />;
    default:
      return <StatusBadge family="Coverage" state="not-applicable" detail="off" />;
  }
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[12rem_1fr] gap-2 border-b py-1.5 text-sm last:border-b-0">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  );
}

export function AuditExportCard({
  view,
  csrf,
  onChanged,
}: {
  view: AuditExportView;
  csrf: string | null;
  onChanged: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setFailure(null);
    try {
      await action();
      onChanged();
    } catch (e) {
      setFailure(e instanceof Error ? e.message : "error");
    } finally {
      setBusy(false);
    }
  }

  const { state } = view;
  return (
    <Card data-testid="audit-export">
      <CardHeader>
        <CardTitle>
          <h2>Audit export</h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">
          The audit log can be sent to a tracing backend as OpenTelemetry GenAI spans (conventions{" "}
          {view.semconvVersion}). The audit log stays the record of truth; each span names the
          number and hash of its audit row.{" "}
          {view.content === "args"
            ? "Tool arguments are exported with the spans (IP_AUDIT_EXPORT_CONTENT=args)."
            : "Tool arguments, prompts and answers are not exported."}
        </p>
        {failure ? (
          <p role="alert" className="text-sm text-destructive">
            {failure}
          </p>
        ) : null}
        <dl>
          <Row label="Push">
            <Status view={view} />
          </Row>
          <Row label="Origin">{ORIGIN_TEXT[view.origin]}</Row>
          <Row label="Adapter">{view.adapter ?? "none"}</Row>
          <Row label="Endpoint">
            <span className="mono">{view.endpoint ?? "none"}</span>
          </Row>
          <Row label="Headers">
            {view.headers.length === 0 ? (
              "none"
            ) : (
              <ul>
                {view.headers.map((h) => (
                  <li key={h.name}>
                    <span className="mono">{h.name}</span> from{" "}
                    <span className="mono">{h.reference}</span>{" "}
                    {h.set ? (
                      <span className="text-xs text-muted-foreground">set</span>
                    ) : (
                      <span className="text-xs text-destructive">missing</span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Row>
          <Row label="Schedule">
            every {view.intervalSec} s, settle window {view.settleSec} s, {view.batchRows} rows per
            request
          </Row>
          <Row label="Cursor">
            {state.cursorSeq === null || state.cursorSeq < 0
              ? "none yet"
              : `entry #${state.cursorSeq}`}
          </Row>
          <Row label="Exported rows">{state.exportedRows}</Row>
          <Row label="Last push">{whenText(state.lastPushAt)}</Row>
          <Row label="Last error">
            {state.lastError === null ? (
              "none"
            ) : (
              <span className="text-destructive">
                {state.lastError} ({whenText(state.lastErrorAt)})
              </span>
            )}
          </Row>
          {view.problems.length > 0 ? (
            <Row label="Problems">
              <ul className="list-disc pl-4">
                {view.problems.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </Row>
          ) : null}
        </dl>
        <p className="text-xs text-muted-foreground">
          A download is at most {view.downloadMaxRows} rows. The Audit page has an "Export spans"
          action for its current filters.
        </p>

        {editing ? (
          <AuditExportForm
            view={view}
            csrf={csrf}
            onSaved={() => {
              setEditing(false);
              onChanged();
            }}
            onCancel={() => setEditing(false)}
            onReload={() => {
              setEditing(false);
              onChanged();
            }}
          />
        ) : (
          <div className="flex flex-wrap gap-2">
            <Button type="button" disabled={busy} onClick={() => setEditing(true)}>
              {view.origin === "none" ? "Set up audit export" : "Edit"}
            </Button>
            {view.origin !== "none" ? (
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() =>
                  void run(() =>
                    putAuditExport(
                      { ...view.overrides, enabled: !view.enabled },
                      view.recordVersion,
                      csrf,
                    ),
                  )
                }
              >
                {view.enabled ? "Turn push off" : "Turn push on"}
              </Button>
            ) : null}
            {view.recordVersion !== null ? (
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => setResetting(true)}
              >
                Reset to file values
              </Button>
            ) : null}
          </div>
        )}

        <Dialog open={resetting} onOpenChange={(o) => (o ? undefined : setResetting(false))}>
          <DialogContent
            title="Reset audit export settings"
            description="Drop the app's settings for the audit export"
            className="top-[20vh] max-w-md"
          >
            <div className="grid gap-4 p-4">
              <h2 className="text-lg font-semibold">Reset audit export settings?</h2>
              <p className="text-sm">
                The app drops {overrideNames(view.overrides).join(", ") || "its settings"}. The
                audit export file's settings stand, or the push is off when there is no file. The
                cursor is kept.
              </p>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setResetting(false)}>
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  onClick={() => {
                    setResetting(false);
                    void run(() => resetAuditExport(view.recordVersion, csrf));
                  }}
                >
                  Reset settings
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      </CardContent>
    </Card>
  );
}

/** Loads the settings and shows them; a failed load is said, not hidden. */
export function AuditExportSection({ csrf }: { csrf: string | null }) {
  const [view, setView] = useState<AuditExportView | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(() => {
    getAuditExport().then(
      (v) => {
        setView(v);
        setFailed(false);
      },
      () => setFailed(true),
    );
  }, []);
  useEffect(load, [load]);
  if (view === null) {
    return failed ? (
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Audit export</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">Audit export could not be loaded.</p>
        </CardContent>
      </Card>
    ) : null;
  }
  return <AuditExportCard view={view} csrf={csrf} onChanged={load} />;
}
