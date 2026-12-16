// Settings → Skipped disks (spec 081 D2, D5). The disks left out of a VM backup: one row per
// entry, with its source (the skip file or the app), the state in Proxmox, and the command that
// sets the mark. The mark is set in Proxmox, as root; this page never sets it. Under a read-only
// store the section lists the entries and offers no edit.
import type { BackupSkipList, BackupSkipView } from "@infra-plane/contracts";
import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { Button } from "@infra-plane/ui/components/ui/button";
import { Input } from "@infra-plane/ui/components/ui/input";
import { useCallback, useEffect, useState } from "react";
import { getBackupSkip, putBackupSkip, removeBackupSkip } from "~/lib/api";
import { COULD_NOT_BE_READ, skippedDisksState } from "~/lib/settings-states";
import { RowDialog, SettingsRow, SettingsRows } from "./settings-row";
import { useReportSettingsSection } from "./settings-shell";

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
  const toggle = (e: BackupSkipView) =>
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
    );
  const removeOrReset = (e: BackupSkipView) =>
    void run(`${e.vmid}:${e.disk}`, () =>
      e.origin === "app"
        ? removeBackupSkip(e.vmid, e.disk, e.version, csrf)
        : putBackupSkip(e.vmid, e.disk, {}, e.version, csrf),
    );

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Disks left out of a VM backup, such as a disk passed through from the host. A backup plan is
        refused until Proxmox marks each listed disk with <span className="mono">backup=0</span>.
        Run the command shown as root on the Proxmox host; this page never runs it.
      </p>
      {list.readOnly ? (
        <p role="note" className="text-sm">
          The skipped disks are read-only here: no record store is set up.
        </p>
      ) : null}
      {failure && draft?.editing == null ? (
        <p role="alert" className="text-sm text-destructive">
          {failure}
        </p>
      ) : null}
      {list.entries.length > 0 ? (
        <SettingsRows label="Skipped disks">
          {list.entries.map((e) => (
            <SettingsRow
              key={e.id}
              name={`VM ${e.vmid} ${e.disk}`}
              mono
              state={e.reason ?? "No reason given."}
              actions={
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  aria-label={`${writable ? "Edit" : "Details"} ${e.vmid} ${e.disk}`}
                  onClick={() =>
                    setDraft({
                      vmid: String(e.vmid),
                      disk: e.disk,
                      reason: e.reason ?? "",
                      editing: e,
                    })
                  }
                >
                  {writable ? "Edit" : "Details"}
                </Button>
              }
            />
          ))}
        </SettingsRows>
      ) : (
        <p className="text-sm text-muted-foreground">No disk is on the skip list.</p>
      )}

      {writable && draft === null ? (
        <Button type="button" onClick={() => setDraft(EMPTY)}>
          Add skipped disk
        </Button>
      ) : null}
      {writable && draft !== null && draft.editing === null ? (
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
      <RowDialog
        open={draft !== null && draft.editing !== null}
        onClose={() => setDraft(null)}
        title={
          draft?.editing
            ? `${writable ? "Edit" : "Details of"} VM ${draft.editing.vmid} ${draft.editing.disk}`
            : "Skipped disk"
        }
      >
        {draft?.editing ? (
          <>
            <div className="space-y-1 text-sm">
              <p className="flex items-center gap-2">
                <span className="text-muted-foreground">State</span>
                <SkipState entry={draft.editing} />
              </p>
              <p className="text-xs text-muted-foreground">{draft.editing.note}</p>
              <p>
                <span className="text-muted-foreground">Source</span>
                <SourceMark source={draft.editing.reasonSource} />
              </p>
              {draft.editing.command ? (
                <pre
                  data-slot="skip-command"
                  className="mono mt-1 overflow-x-auto rounded-md bg-muted p-2 text-xs whitespace-pre-wrap break-all"
                >
                  {draft.editing.command}
                </pre>
              ) : null}
            </div>
            {failure ? (
              <p role="alert" className="text-sm text-destructive">
                {failure}
              </p>
            ) : null}
            {writable ? (
              <>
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
                <div className="flex flex-wrap gap-2 border-t pt-3">
                  {draft.editing.origin === "file" ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={busy}
                      onClick={() => toggle(draft.editing as BackupSkipView)}
                    >
                      {draft.editing.enabled ? "Disable" : "Enable"}
                    </Button>
                  ) : null}
                  {draft.editing.version !== null ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={busy}
                      onClick={() => removeOrReset(draft.editing as BackupSkipView)}
                    >
                      {draft.editing.origin === "app" ? "Remove" : "Reset"}
                    </Button>
                  ) : null}
                </div>
              </>
            ) : null}
          </>
        ) : null}
      </RowDialog>
    </div>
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
  useReportSettingsSection(
    list ? skippedDisksState(list.entries) : failed ? COULD_NOT_BE_READ : null,
  );
  if (list === null) {
    return failed ? (
      <div>
        <p className="text-sm text-muted-foreground">The skipped disks could not be loaded.</p>
      </div>
    ) : null;
  }
  return <BackupSkipCard list={list} csrf={csrf} onChanged={load} />;
}
