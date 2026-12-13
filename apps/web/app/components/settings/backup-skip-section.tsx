// Settings → Skipped disks (spec 081 D2, D5). The disks left out of a VM backup: one row per
// entry, with its source (the skip file or the app), the state in Proxmox, and the command that
// sets the mark. The mark is set in Proxmox, as root; this page never sets it. Under a read-only
// store the section lists the entries and offers no edit.
import type { BackupSkipList, BackupSkipView } from "@infra-plane/contracts";
import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { Button } from "@infra-plane/ui/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@infra-plane/ui/components/ui/card";
import { Input } from "@infra-plane/ui/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@infra-plane/ui/components/ui/table";
import { useCallback, useEffect, useState } from "react";
import { getBackupSkip, putBackupSkip, removeBackupSkip } from "~/lib/api";

const SourceMark = ({ source }: { source: "file" | "app" | null }) =>
  source === null ? null : (
    <span className="ml-1 inline-block rounded border px-1 text-xs whitespace-nowrap text-muted-foreground">
      {source}
    </span>
  );

function SkipState({ entry }: { entry: BackupSkipView }) {
  if (!entry.enabled)
    return <StatusBadge family="Coverage" state="not-applicable" detail="disabled" />;
  switch (entry.state) {
    case "marked":
      return <StatusBadge family="Check" state="up" detail="marked in Proxmox" />;
    case "unmarked":
      return <StatusBadge family="Check" state="down" detail="not marked in Proxmox" />;
    case "not-found":
      return <StatusBadge family="Coverage" state="not-applicable" detail="not found" />;
    default:
      return <StatusBadge family="Verification" state="unverified" detail="unknown" />;
  }
}

type Draft = { vmid: string; disk: string; reason: string; editing: BackupSkipView | null };
const EMPTY: Draft = { vmid: "", disk: "", reason: "", editing: null };

export function BackupSkipCard({
  list,
  csrf,
  onChanged,
}: {
  list: BackupSkipList;
  csrf: string | null;
  onChanged: () => void;
}) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const writable = !list.readOnly;

  async function run(label: string, action: () => Promise<unknown>) {
    setBusy(true);
    setFailure(null);
    try {
      await action();
      onChanged();
      setDraft(null);
    } catch (e) {
      setFailure(`${label}: ${e instanceof Error ? e.message : "error"}`);
    } finally {
      setBusy(false);
    }
  }

  const reasonOf = (e: BackupSkipView) => e.overrides.reason;

  return (
    <Card data-testid="backup-skip">
      <CardHeader>
        <CardTitle>
          <h2>Skipped disks</h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">
          Disks left out of a VM backup, such as a disk passed through from the host. A backup plan
          is refused until Proxmox marks each listed disk with{" "}
          <span className="mono">backup=0</span>. Run the command shown as root on the Proxmox host;
          this page never runs it.
        </p>
        {list.readOnly ? (
          <p role="note" className="text-sm">
            The skipped disks are read-only here: no record store is set up.
          </p>
        ) : null}
        {failure ? (
          <p role="alert" className="text-sm text-destructive">
            {failure}
          </p>
        ) : null}
        {list.entries.length > 0 ? (
          <div className="relative overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>VM</TableHead>
                  <TableHead>Disk</TableHead>
                  <TableHead>Reason</TableHead>
                  <TableHead>State</TableHead>
                  <TableHead>
                    <span className="sr-only">Actions</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {list.entries.map((e) => (
                  <TableRow key={e.id}>
                    <TableCell className="mono">{e.vmid}</TableCell>
                    <TableCell className="mono">{e.disk}</TableCell>
                    <TableCell className="whitespace-normal">
                      {e.reason ?? "-"}
                      <SourceMark source={e.reasonSource} />
                    </TableCell>
                    <TableCell className="whitespace-normal">
                      <SkipState entry={e} />
                      <p className="mt-1 text-xs text-muted-foreground">{e.note}</p>
                      {e.command ? (
                        <pre
                          data-slot="skip-command"
                          className="mono mt-1 overflow-x-auto rounded-md bg-muted p-2 text-xs whitespace-pre-wrap break-all"
                        >
                          {e.command}
                        </pre>
                      ) : null}
                    </TableCell>
                    <TableCell>
                      {writable ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={busy}
                            onClick={() =>
                              setDraft({
                                vmid: String(e.vmid),
                                disk: e.disk,
                                reason: e.reason ?? "",
                                editing: e,
                              })
                            }
                          >
                            Edit reason
                          </Button>
                          {e.origin === "file" ? (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={busy}
                              onClick={() =>
                                void run(`${e.vmid}:${e.disk}`, () =>
                                  putBackupSkip(
                                    e.vmid,
                                    e.disk,
                                    {
                                      ...(reasonOf(e) ? { reason: reasonOf(e) as string } : {}),
                                      ...(e.enabled ? { disabled: true } : {}),
                                    },
                                    e.version,
                                    csrf,
                                  ),
                                )
                              }
                            >
                              {e.enabled ? "Disable" : "Enable"}
                            </Button>
                          ) : null}
                          {e.version !== null ? (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={busy}
                              onClick={() =>
                                void run(`${e.vmid}:${e.disk}`, () =>
                                  e.origin === "app"
                                    ? removeBackupSkip(e.vmid, e.disk, e.version, csrf)
                                    : putBackupSkip(e.vmid, e.disk, {}, e.version, csrf),
                                )
                              }
                            >
                              {e.origin === "app" ? "Remove" : "Reset"}
                            </Button>
                          ) : null}
                        </div>
                      ) : null}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">No disk is on the skip list.</p>
        )}

        {writable && draft === null ? (
          <Button type="button" onClick={() => setDraft(EMPTY)}>
            Add skipped disk
          </Button>
        ) : null}
        {writable && draft !== null ? (
          <form
            className="grid max-w-xl gap-3"
            onSubmit={(ev) => {
              ev.preventDefault();
              const vmid = Number(draft.vmid);
              const editing = draft.editing;
              void run(`${draft.vmid}:${draft.disk}`, () =>
                putBackupSkip(
                  vmid,
                  draft.disk.trim(),
                  {
                    reason: draft.reason.trim(),
                    ...(editing?.overrides.disabled ? { disabled: true } : {}),
                  },
                  editing?.version ?? null,
                  csrf,
                ),
              );
            }}
          >
            <div className="grid gap-1 text-sm">
              <label htmlFor="skip-vmid">VMID</label>
              <Input
                id="skip-vmid"
                value={draft.vmid}
                disabled={draft.editing !== null}
                inputMode="numeric"
                onChange={(ev) => setDraft({ ...draft, vmid: ev.target.value })}
              />
            </div>
            <div className="grid gap-1 text-sm">
              <label htmlFor="skip-disk">Disk (for example scsi1)</label>
              <Input
                id="skip-disk"
                value={draft.disk}
                disabled={draft.editing !== null}
                onChange={(ev) => setDraft({ ...draft, disk: ev.target.value })}
              />
            </div>
            <div className="grid gap-1 text-sm">
              <label htmlFor="skip-reason">Reason</label>
              <Input
                id="skip-reason"
                value={draft.reason}
                maxLength={200}
                onChange={(ev) => setDraft({ ...draft, reason: ev.target.value })}
              />
            </div>
            <div className="flex gap-2">
              <Button
                type="submit"
                disabled={
                  busy ||
                  draft.reason.trim() === "" ||
                  !/^[1-9][0-9]{2,8}$/.test(draft.vmid) ||
                  draft.disk.trim() === ""
                }
              >
                Save
              </Button>
              <Button type="button" variant="outline" onClick={() => setDraft(null)}>
                Cancel
              </Button>
            </div>
          </form>
        ) : null}
      </CardContent>
    </Card>
  );
}

/** Loads the list and shows it; a failed load is said, not hidden. */
export function BackupSkipSection({ csrf }: { csrf: string | null }) {
  const [list, setList] = useState<BackupSkipList | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(() => {
    getBackupSkip().then(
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
            <h2>Skipped disks</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">The skipped disks could not be loaded.</p>
        </CardContent>
      </Card>
    ) : null;
  }
  return <BackupSkipCard list={list} csrf={csrf} onChanged={load} />;
}
