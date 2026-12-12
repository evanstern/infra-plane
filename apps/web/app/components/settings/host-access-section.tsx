// Settings → Host access (spec 064 D7): how infra-plane logs in to each host. One row per host,
// with each value's source (the hosts file or the app), the status at use, and the actions that
// edit the app's record. Keys are shown by NAME only. Under the demo or without hygiene the
// section is read-only, with a note.
import type { HostAccessList, HostAccessTestResult, HostAccessView } from "@infra-plane/contracts";
import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { Button } from "@infra-plane/ui/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@infra-plane/ui/components/ui/card";
import { Dialog, DialogContent } from "@infra-plane/ui/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@infra-plane/ui/components/ui/table";
import { formatTime } from "@infra-plane/ui/lib/format";
import { useCallback, useEffect, useState } from "react";
import {
  disableHostAccess,
  enableHostAccess,
  getHostAccess,
  resetHostAccess,
  testHostAccess,
} from "~/lib/api";
import { overrideNames, parseHostStatus } from "~/lib/host-access";
import { HostAccessForm } from "./host-access-form";

const SourceMark = ({ source }: { source: "file" | "app" | null }) =>
  source === null ? null : (
    <span className="ml-1 inline-block rounded border px-1 text-xs whitespace-nowrap text-muted-foreground">
      {source}
    </span>
  );

/** The status word as a badge from the existing state table; no new tokens. */
function HostStatus({ status }: { status: string }) {
  const { kind, name } = parseHostStatus(status);
  switch (kind) {
    case "key-not-available":
      return <StatusBadge family="Check" state="down" detail={`key not available: ${name}`} />;
    case "host-key-unknown":
      return <StatusBadge family="Verification" state="unverified" detail="host key unknown" />;
    case "disabled":
      return <StatusBadge family="Coverage" state="not-applicable" detail="disabled" />;
    default:
      return <StatusBadge family="Check" state="up" aria-label="ok" />;
  }
}

type Editing = { host: HostAccessView | null } | null;

export function HostAccessCard({
  list,
  csrf,
  onChanged,
}: {
  list: HostAccessList;
  csrf: string | null;
  onChanged: () => void;
}) {
  const [editing, setEditing] = useState<Editing>(null);
  const [resetting, setResetting] = useState<HostAccessView | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [results, setResults] = useState<Record<string, HostAccessTestResult | string>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const writable = !list.readOnly;

  async function run(entity: string, action: () => Promise<unknown>) {
    setBusy(entity);
    setFailure(null);
    try {
      await action();
      onChanged();
    } catch (e) {
      setFailure(`${entity}: ${e instanceof Error ? e.message : "error"}`);
    } finally {
      setBusy(null);
    }
  }

  async function test(entity: string) {
    setBusy(entity);
    try {
      const r = await testHostAccess(entity, csrf);
      setResults((all) => ({ ...all, [entity]: r }));
    } catch (e) {
      setResults((all) => ({ ...all, [entity]: e instanceof Error ? e.message : "error" }));
    } finally {
      setBusy(null);
    }
  }

  const note =
    list.mode === "fake"
      ? "Host access is read-only in demo mode"
      : list.mode === "none"
        ? "Host hygiene is not configured"
        : null;

  return (
    <Card data-testid="host-access">
      <CardHeader>
        <CardTitle>
          <h2>Host access</h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">
          How infra-plane logs in to each host. A key is named by the environment variable that
          holds it; the key itself is never stored here.
        </p>
        {note ? (
          <p role="note" className="text-sm">
            {note}
          </p>
        ) : null}
        {failure ? (
          <p role="alert" className="text-sm text-destructive">
            {failure}
          </p>
        ) : null}
        {list.hosts.length > 0 ? (
          <div className="relative overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Entity</TableHead>
                  <TableHead>Address</TableHead>
                  <TableHead>Hygiene account</TableHead>
                  <TableHead>Patch account</TableHead>
                  <TableHead>Drill account</TableHead>
                  <TableHead>Runbook account</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>
                    <span className="sr-only">Actions</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {list.hosts.map((h) => {
                  const result = results[h.entity];
                  return (
                    <TableRow key={h.entity}>
                      <TableCell className="mono font-medium">{h.entity}</TableCell>
                      <TableCell className="mono whitespace-normal">
                        {h.address ? `${h.address}:${h.port}` : `-:${h.port}`}
                        <SourceMark source={h.sources.address} />
                      </TableCell>
                      <TableCell className="whitespace-normal">
                        <span>{h.hygiene.user ?? "-"}</span>
                        <SourceMark source={h.sources.hygieneUser} />
                        <br />
                        <span className="mono text-xs">{h.hygiene.keyRef?.name ?? "no key"}</span>
                        <SourceMark source={h.sources.hygieneKey} />
                      </TableCell>
                      <TableCell className="whitespace-normal">
                        {h.patch ? (
                          <>
                            <span>{h.patch.user ?? "-"}</span>
                            <SourceMark source={h.sources.patchUser} />
                            <br />
                            <span className="mono text-xs">{h.patch.keyRef?.name ?? "no key"}</span>
                            <SourceMark source={h.sources.patchKey} />
                          </>
                        ) : (
                          "no patching"
                        )}
                      </TableCell>
                      <TableCell className="whitespace-normal">
                        {h.drill ? (
                          <>
                            <span>{h.drill.user ?? "-"}</span>
                            <SourceMark source={h.sources.drillUser} />
                            <br />
                            <span className="mono text-xs">{h.drill.keyRef?.name ?? "no key"}</span>
                            <SourceMark source={h.sources.drillKey} />
                          </>
                        ) : (
                          "no archive drills"
                        )}
                      </TableCell>
                      <TableCell className="whitespace-normal">
                        {h.runbook ? (
                          <>
                            <span>{h.runbook.user ?? "-"}</span>
                            <SourceMark source={h.sources.runbookUser} />
                            <br />
                            <span className="mono text-xs">
                              {h.runbook.keyRef?.name ?? "no key"}
                            </span>
                            <SourceMark source={h.sources.runbookKey} />
                          </>
                        ) : (
                          "no host commands"
                        )}
                      </TableCell>
                      <TableCell>
                        <HostStatus status={h.status} />
                      </TableCell>
                      <TableCell>
                        {writable ? (
                          <div className="flex flex-wrap items-center gap-2">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={busy !== null}
                              onClick={() => setEditing({ host: h })}
                            >
                              Edit
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={busy !== null}
                              onClick={() => void test(h.entity)}
                            >
                              Test connection
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={busy !== null}
                              onClick={() =>
                                void run(h.entity, () =>
                                  h.enabled
                                    ? disableHostAccess(h.entity, h.version, csrf)
                                    : enableHostAccess(h.entity, h.version, csrf),
                                )
                              }
                            >
                              {h.enabled ? "Disable" : "Enable"}
                            </Button>
                            {h.version !== null ? (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={busy !== null}
                                onClick={() => setResetting(h)}
                              >
                                Reset
                              </Button>
                            ) : null}
                          </div>
                        ) : null}
                        {result !== undefined ? (
                          <p role="status" className="mt-1 text-xs">
                            {typeof result === "string"
                              ? `Test failed: ${result}`
                              : `${result.result}${result.detail ? ` (${result.detail})` : ""}, ${formatTime(result.at)}`}
                          </p>
                        ) : null}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        ) : list.mode === "ssh" ? (
          <p className="text-sm text-muted-foreground">No host is set up yet.</p>
        ) : null}

        {writable && editing === null ? (
          <Button type="button" onClick={() => setEditing({ host: null })}>
            Add host
          </Button>
        ) : null}
        {writable && editing !== null ? (
          <HostAccessForm
            key={editing.host?.entity ?? "new"}
            initial={editing.host}
            csrf={csrf}
            onSaved={() => {
              setEditing(null);
              onChanged();
            }}
            onCancel={() => setEditing(null)}
            onReload={() => {
              setEditing(null);
              onChanged();
            }}
          />
        ) : null}

        <Dialog
          open={resetting !== null}
          onOpenChange={(o) => (o ? undefined : setResetting(null))}
        >
          <DialogContent
            title="Reset host access"
            description="Drop the app's settings for this host"
            className="top-[20vh] max-w-md"
          >
            {resetting ? (
              <div className="grid gap-4 p-4">
                <h2 className="text-lg font-semibold">
                  {resetting.origin === "app" ? "Remove" : "Reset"} {resetting.entity}?
                </h2>
                <p className="text-sm">
                  {resetting.origin === "app"
                    ? `${resetting.entity} exists only in the app, so it is removed: collection and patching stop for it.`
                    : `${resetting.entity} goes back to its values in the hosts file. The app drops ${
                        overrideNames(resetting.overrides).join(", ") || "its settings"
                      }.`}
                </p>
                <div className="flex justify-end gap-2">
                  <Button type="button" variant="outline" onClick={() => setResetting(null)}>
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    variant="destructive"
                    onClick={() => {
                      const h = resetting;
                      setResetting(null);
                      void run(h.entity, () => resetHostAccess(h.entity, h.version, csrf));
                    }}
                  >
                    {resetting.origin === "app" ? "Remove host" : "Reset to file values"}
                  </Button>
                </div>
              </div>
            ) : null}
          </DialogContent>
        </Dialog>
      </CardContent>
    </Card>
  );
}

/** Loads the list and shows it; a failed load is said, not hidden. */
export function HostAccessSection({ csrf }: { csrf: string | null }) {
  const [list, setList] = useState<HostAccessList | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(() => {
    getHostAccess().then(
      (l) => {
        setList(l);
        setFailed(false);
      },
      () => setFailed(true),
    );
  }, []);
  useEffect(load, [load]);
  if (list === null) {
    return failed ? (
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Host access</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">Host access could not be loaded.</p>
        </CardContent>
      </Card>
    ) : null;
  }
  return <HostAccessCard list={list} csrf={csrf} onChanged={load} />;
}
