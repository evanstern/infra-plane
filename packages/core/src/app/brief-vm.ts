// The brief of the VM family's plans (spec 140): start, shutdown, reboot, snapshot create,
// rollback and delete, and backup. Pure: the gate hands in what it read while planning.
import type { BackupEstimateView, PlanBrief, PlanBriefFact } from "@infra-plane/contracts";
import { brief, wordsBackup, wordsSize, wordsTime } from "./brief-words.js";

export interface VmBriefInput {
  readonly action: string;
  readonly vmName: string;
  readonly vmid: number;
  /** Power state when planned. */
  readonly status: string;
  readonly params: Readonly<Record<string, unknown>>;
  readonly timeZone: string;
  /** Rollback: the snapshot as the hypervisor lists it. */
  readonly snapshot?: { readonly takenAt: Date; readonly includesMemory: boolean } | null;
  /** Backup: the newest successful backup of the VM, when there is one. */
  readonly lastBackup?: { readonly at: Date; readonly sizeBytes: number | null } | null;
  readonly estimate?: BackupEstimateView;
}

const idDetail = (i: VmBriefInput): string => `VM ${i.vmid}`;

const timeoutFact = (i: VmBriefInput): PlanBriefFact => {
  const t = i.params.timeoutSec;
  return {
    label: "Waits",
    value: typeof t === "number" ? `Up to ${t} s for the guest` : "The default wait for the guest",
  };
};

export const vmBrief = (i: VmBriefInput): PlanBrief => {
  const vm = i.vmName;
  const power: PlanBriefFact = { label: "Now", value: `${vm} is ${i.status}`, detail: idDetail(i) };
  switch (i.action) {
    case "vm.start":
      return brief(`Start ${vm}`, `Powers on ${vm}.`, [
        { label: "VM", value: vm, detail: idDetail(i) },
        power,
        { label: "Touches", value: `Only ${vm}` },
        { label: "Afterwards", value: `${vm} is running` },
      ]);
    case "vm.shutdown":
      return brief(
        `Shut down ${vm}`,
        `Asks the guest of ${vm} to shut down and waits for it to stop.`,
        [
          { label: "VM", value: vm, detail: idDetail(i) },
          power,
          timeoutFact(i),
          { label: "If the guest ignores it", value: `The task fails and ${vm} keeps running` },
        ],
      );
    case "vm.reboot":
      return brief(`Restart ${vm}`, `Asks the guest of ${vm} to restart.`, [
        { label: "VM", value: vm, detail: idDetail(i) },
        power,
        timeoutFact(i),
        { label: "Afterwards", value: `${vm} is running again` },
      ]);
    case "snapshot.create": {
      const name = String(i.params.name ?? "");
      const memory = i.params.includeMemory === true;
      return brief(`Take a snapshot of ${vm}`, `Takes a snapshot of ${vm} named ${name}.`, [
        { label: "VM", value: vm, detail: idDetail(i) },
        { label: "Snapshot", value: name },
        {
          label: "Holds",
          value: memory ? "Disks and memory state" : "Disks only",
        },
        { label: "Touches", value: `Nothing on ${vm}; it keeps running` },
      ]);
    }
    case "snapshot.rollback": {
      const name = String(i.params.name ?? "");
      const s = i.snapshot;
      return brief(
        `Roll ${vm} back to ${name}`,
        `Returns ${vm} to its snapshot ${name}; what it holds now is lost except for a safety snapshot.`,
        [
          { label: "VM", value: vm, detail: idDetail(i) },
          {
            label: "Snapshot",
            value: s ? `${name}, taken ${wordsTime(s.takenAt, i.timeZone)}` : name,
          },
          power,
          {
            label: "Afterwards",
            value: s?.includesMemory
              ? `${vm} resumes running`
              : `${vm} is stopped; start it afterwards`,
          },
          { label: "Lost", value: `Everything on ${vm} since the snapshot` },
        ],
      );
    }
    case "snapshot.delete": {
      const names = Array.isArray(i.params.names) ? (i.params.names as string[]) : [];
      return brief(
        `Delete ${names.length === 1 ? "a snapshot" : `${names.length} snapshots`} of ${vm}`,
        `Deletes ${names.length === 1 ? `the snapshot ${names[0]}` : `${names.length} snapshots`} of ${vm}; a deleted snapshot cannot be restored.`,
        [
          { label: "VM", value: vm, detail: idDetail(i) },
          {
            label: names.length === 1 ? "Snapshot" : "Snapshots",
            value: names.length === 1 ? (names[0] as string) : `${names.length} snapshots`,
            ...(names.length > 1 ? { detail: names.join(", ") } : {}),
          },
          { label: "Lost", value: "What the snapshots hold; it cannot be restored" },
          { label: "Touches", value: `Nothing on ${vm} itself` },
        ],
      );
    }
    case "vm.backup": {
      const storage = String(i.params.storage ?? "");
      const compress = String(i.params.compress ?? "zstd");
      const last = i.lastBackup;
      return brief(`Back up ${vm}`, `Backs up ${vm} to ${storage} while it keeps running.`, [
        { label: "VM", value: vm, detail: idDetail(i) },
        { label: "Saved to", value: storage },
        {
          label: "Size",
          value: i.estimate
            ? `About ${wordsSize(i.estimate.bytes)}`
            : "Not known before it runs",
          detail: i.estimate
            ? i.estimate.basis === "last-backup"
              ? "From the newest backup"
              : "From the sizes of the disks it includes"
            : `Compressed with ${compress}`,
        },
        {
          label: "Newest so far",
          value: last ? wordsBackup(last.at, last.sizeBytes, i.timeZone) : "There is no backup yet",
        },
        { label: "Touches", value: `Nothing on ${vm}; it keeps running` },
      ]);
    }
    default:
      return brief(`Change ${vm}`, `Changes ${vm}.`, [
        { label: "VM", value: vm, detail: idDetail(i) },
        power,
        { label: "Touches", value: `Only ${vm}` },
      ]);
  }
};
