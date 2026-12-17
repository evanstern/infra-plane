import type {
  HostCommandRunView,
  PlanDetailView as PlanDetail,
  PlanRawChange,
} from "@infra-plane/contracts";
import { ChevronRight, TriangleAlert } from "lucide-react";
import { useId, useState } from "react";
import { Link } from "react-router";
import { drillCheckRowsOf } from "../../lib/drill-checks";
import { formatClock, formatDuration, formatTime, useTimeFormat } from "../../lib/format";
import { stepLabelOf } from "../../lib/step-labels";
import { cn } from "../../lib/utils";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../ui/table";
import { ActorTag, toActorTag } from "./actor-tag";
import { AuditRow } from "./audit-row";
import { BlastRadiusList } from "./blast-radius-list";
import { JsonBlock } from "./json-block";
import type { LogLine } from "./log-stream";
import { ApprovedBand, PlanActions } from "./plan-actions";
import { PlanPreviews, SandboxCheckSummary } from "./plan-previews";
import { PlanProgress } from "./plan-progress";
import { SectionTabs } from "./section-tabs";
import { StatusBadge } from "./status-badge";
import { HostCommandOutput, StepLogOutput } from "./step-output";

export const ACTION_TEXT: Record<string, string> = {
  "vm.start": "Start the VM",
  "vm.shutdown": "Shut the VM down gracefully",
  "vm.reboot": "Reboot the VM",
  "snapshot.create": "Take a snapshot of the VM",
  "snapshot.rollback": "Roll the VM back to a snapshot",
  "snapshot.delete": "Delete snapshots of the VM",
  "vm.backup": "Back up the VM to a backup storage",
  "host.patch": "Install pending package updates on the VM",
  "host.command": "Run a shell command on the host",
  "cert.renew": "Renew the certificate by running its declared commands on the host",
  "network.scan": "Scan a subnet for devices, sending probes onto the network",
  "device.adopt": "Write a catalog entry for a discovered device and mark it adopted",
  "device.ignore": "Hide a discovered device until its fingerprint changes",
  "stack.deploy": "Deploy the stack",
  "stack.rollback": "Roll the stack back to an earlier revision",
};

export function formatRemaining(ms: number): string {
  if (ms <= 0) return "expired";
  const total = Math.floor(ms / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}m ${String(s).padStart(2, "0")}s`;
}

/** The approve button's label: it names what the plan does, so a delete never reads as a rollback. */
export function approveLabelOf(plan: PlanDetail): string {
  if (!plan.destructive) return "Approve";
  if (plan.action === "snapshot.rollback") return "Approve rollback";
  if (plan.action === "snapshot.delete") return "Approve delete";
  return "Approve";
}

export function expectedResult(plan: PlanDetail): string {
  if (plan.expectedResult) return plan.expectedResult;
  const snap = typeof plan.params.name === "string" ? plan.params.name : "";
  switch (plan.action) {
    case "vm.start":
      return "The VM is running.";
    case "vm.shutdown":
      return "The VM is stopped. A VM that ignores the shutdown request fails the plan; no forced stop follows.";
    case "vm.reboot":
      return "The VM restarts and is running again.";
    case "snapshot.create":
      return `A snapshot named ${snap} exists on the VM.`;
    case "snapshot.rollback":
      return `The VM is at the state of snapshot ${snap}. A safety snapshot of the current state exists.`;
    case "snapshot.delete":
      return "The snapshots named in the plan are deleted. They cannot be restored.";
    case "vm.backup":
      return "A new backup of the VM exists on the backup storage. The VM keeps running.";
    case "storage.remount":
      return "The mount answers and reads ok after a lazy unmount and a mount. Processes holding files on it lose them.";
    default:
      return "";
  }
}

/** What a destructive plan costs, in words the approve guard and the loss list share. */
export function lossOf(plan: PlanDetail): { summary: string; items: string[] } {
  const snap = typeof plan.params.name === "string" ? plan.params.name : "";
  if (plan.action === "snapshot.rollback") {
    return {
      summary: `all changes since snapshot ${snap}`,
      items: [
        `The VM's current state is replaced by snapshot ${snap}.`,
        "Everything since that snapshot is lost, except the safety snapshot taken first (step 1).",
      ],
    };
  }
  if (plan.action === "snapshot.delete") {
    const names = Array.isArray(plan.params.names) ? plan.params.names.map(String) : [];
    return {
      summary: names.length === 1 ? `snapshot ${names[0]}` : `${names.length} snapshots`,
      items: [
        `${names.join(", ")} will be deleted from the VM.`,
        "A deleted snapshot cannot be restored, and nothing can be rolled back to it.",
      ],
    };
  }
  return {
    summary: "its current state",
    items: ["The VM's current state may be lost, except any safety snapshot taken first."],
  };
}

// ---- host.patch (spec 063 D6) ----

/** At most this many packages are listed on the card; "and N more" covers the rest. */
export const PATCH_LIST_LIMIT = 200;

interface PatchPackage {
  name: string;
  version: string;
}

/** What step 0 of a `host.patch` plan holds: the pending packages in scope. */
export interface PatchPending {
  scope: string;
  count: number;
  truncated: boolean;
  packages: PatchPackage[];
}

/** What the plan page needs of a finished patch: the changed packages and the reboot flag. */
export interface PatchOutcomeView {
  outcome: "succeeded" | "failed";
  changedCount: number;
  changed: { name: string; from: string | null; to: string }[];
  rebootRequired: boolean;
  rebootReason: string | null;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** The pending set of a `host.patch` plan, from step 0's parameters; null for any other plan. */
export function patchPendingOf(plan: PlanDetail): PatchPending | null {
  if (plan.action !== "host.patch") return null;
  const p = plan.steps.find((s) => s.kind === "host.patch")?.params;
  if (!p || !Array.isArray(p.packages)) return null;
  const packages = p.packages.filter(
    (x): x is PatchPackage =>
      isRecord(x) && typeof x.name === "string" && typeof x.version === "string",
  );
  return {
    scope: typeof p.scope === "string" ? p.scope : String(plan.params.scope ?? ""),
    count: typeof p.count === "number" ? p.count : packages.length,
    truncated: p.truncated === true,
    packages,
  };
}

/** The recorded result of a `host.patch` plan (the patch step's message); null until it ran. */
export function patchOutcomeOf(plan: PlanDetail): PatchOutcomeView | null {
  if (plan.action !== "host.patch") return null;
  const message = plan.steps.find((s) => s.kind === "host.patch")?.message;
  if (!message) return null;
  let v: unknown;
  try {
    v = JSON.parse(message);
  } catch {
    return null;
  }
  if (!isRecord(v) || (v.outcome !== "succeeded" && v.outcome !== "failed")) return null;
  if (!Array.isArray(v.changed)) return null;
  const changed = v.changed.filter(
    (c): c is { name: string; from: string | null; to: string } =>
      isRecord(c) && typeof c.name === "string" && typeof c.to === "string",
  );
  const after = isRecord(v.after) ? v.after : null;
  return {
    outcome: v.outcome,
    changedCount: typeof v.changedCount === "number" ? v.changedCount : changed.length,
    changed,
    rebootRequired: v.rebootRequired === true || after?.rebootRequired === true,
    rebootReason: typeof after?.rebootReason === "string" ? after.rebootReason : null,
  };
}

/** The checks a `drill.run` plan will run, each with how it logs in and "advisory" (spec 067 D8). */
export function DrillChecks({ plan }: { plan: PlanDetail }) {
  const rows = drillCheckRowsOf(plan.steps);
  if (rows.length === 0) return null;
  return (
    <section data-slot="drill-checks" className="flex flex-col gap-1.5 text-sm">
      <h3 className="text-sm font-semibold text-fg-muted">Checks</h3>
      <ul aria-label="Drill checks" className="list-disc pl-[18px]">
        {rows.map((r, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: a fixed, ordered list
          <li key={`${r.kind}-${i}`}>
            <span className="font-medium">{r.kind}</span>{" "}
            <span className="font-mono">{r.summary}</span>
            {r.login ? <span className="text-fg-muted">, {r.login}</span> : null}
            {r.advisory ? <span className="text-fg-muted"> (advisory)</span> : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The scope and the package list of a `host.patch` plan, with the count and "and N more". */
export function PatchPackages({ plan }: { plan: PlanDetail }) {
  const pending = patchPendingOf(plan);
  if (!pending) return null;
  const outcome = patchOutcomeOf(plan);
  const from = new Map(outcome?.changed.map((c) => [c.name, c.from]) ?? []);
  const rows = pending.packages.slice(0, PATCH_LIST_LIMIT);
  const more = pending.count - rows.length;
  return (
    <section data-slot="patch-packages" className="flex flex-col gap-1.5 text-sm">
      <h3 className="text-sm font-semibold text-fg-muted">Packages</h3>
      <p>
        Scope: <span className="font-mono">{pending.scope}</span>
        {" · "}
        <span className="font-medium">
          {pending.count} {pending.count === 1 ? "package" : "packages"}
        </span>
      </p>
      {rows.length > 0 ? (
        <Table aria-label="Packages to update">
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>From</TableHead>
              <TableHead>To</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={`${r.name}:${r.version}`}>
                <TableCell className="font-mono">{r.name}</TableCell>
                <TableCell className="font-mono">{from.get(r.name) ?? "-"}</TableCell>
                <TableCell className="font-mono">{r.version}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : null}
      {more > 0 ? <p className="text-fg-muted">and {more} more</p> : null}
    </section>
  );
}

/** A step's parameters as shown in the step list: a patch step leaves its package list to the table. */
const stepParamsOf = (step: PlanDetail["steps"][number]): Record<string, unknown> => {
  if (step.kind !== "host.patch") return step.params;
  const { packages: _packages, ...rest } = step.params;
  return rest;
};

/** A step's message as shown: a patch step's result is JSON, so it shows a sentence instead. */
const stepMessageOf = (plan: PlanDetail, step: PlanDetail["steps"][number]): string | null => {
  if (step.kind !== "host.patch" || !step.message) return step.message;
  const o = patchOutcomeOf(plan);
  if (!o) return step.message;
  const n = `${o.changedCount} ${o.changedCount === 1 ? "package" : "packages"} changed`;
  return o.outcome === "failed" ? `the package manager failed; ${n}` : n;
};

/**
 * The summary line of a `vm.backup` plan (FR-021): the VM, the storage, the mode, the compression and what the
 * newest backup weighed. The size comes from the plan's expected result, which the gate writes.
 */
export function backupSummary(plan: PlanDetail): string {
  const storage =
    typeof plan.params.storage === "string" ? plan.params.storage : "the default storage";
  const mode = typeof plan.params.mode === "string" ? plan.params.mode : "snapshot";
  const compress = plan.params.compress;
  const compression =
    compress === "none"
      ? ", uncompressed"
      : typeof compress === "string"
        ? `, compressed with ${compress}`
        : "";
  return `Back up ${targetLabel(plan)} to ${storage}, ${mode} mode${compression}`;
}

// Workload targets (spec 044) have no node or required VMID; phase 5 gives them their own card.
// A drill clean-up's target (spec 049) is a throwaway target by its label.
// A stack target (spec 058) goes by its stack name.
const targetName = (plan: PlanDetail): string =>
  plan.target.kind === "workload"
    ? plan.target.workloadName
    : plan.target.kind === "stack"
      ? plan.target.stack
      : plan.target.name;

/** A revision id as the page shows it: a long commit id is cut to 12 characters. */
export const shortRevision = (rev: string): string => (rev.length > 12 ? rev.slice(0, 12) : rev);

const targetLabel = (plan: PlanDetail) =>
  plan.target.kind === "workload"
    ? `${plan.target.workloadName} (on ${plan.target.host})`
    : plan.target.kind === "stack"
      ? `${plan.target.stack} (on ${plan.target.host})`
      : plan.target.kind === "mount" || plan.target.kind === "ext" || plan.target.kind === "node"
        ? plan.target.name
        : plan.target.kind === "drill"
          ? `${plan.target.name} (drill target ${plan.target.targetId})`
          : `${plan.target.name} (VMID ${plan.target.vmid})`;

/**
 * The amber band of a destructive plan. The one place the hue is drawn, so the plan page and the
 * chat's compact block share it (token gate: amber only through this file).
 */
export function PlanBand({
  action,
  targetName,
  lossSummary,
  text,
  timer,
}: {
  action: string;
  targetName: string;
  lossSummary: string;
  /** Replaces the sentence the band builds from the three fields above. */
  text?: string;
  /** The countdown pill's text, for a plan that can still be approved. */
  timer?: string;
}) {
  return (
    <div
      role="alert"
      data-slot="plan-band"
      className="flex flex-wrap items-center gap-x-4 gap-y-1 bg-pill-warn-bg px-6 py-3 text-pill-warn-fg"
    >
      <TriangleAlert aria-hidden="true" className="size-5 shrink-0" />
      <h2 className="text-md font-bold tracking-widest uppercase">Destructive action</h2>
      <p className="font-medium">{text ?? `${action} on ${targetName}: loses ${lossSummary}`}</p>
      {timer ? (
        <span className="ml-auto rounded-full border border-pill-warn-fg px-2.5 py-0.5 font-mono font-medium whitespace-nowrap">
          {timer}
        </span>
      ) : null}
    </div>
  );
}

// ---- the raw change's parameters (spec 093 D3) ----

/** A value as one line of text: `null` is "none", a string stays plain, the rest is compact JSON. */
const scalarText = (v: unknown): string =>
  v === null
    ? "none"
    : typeof v === "string"
      ? v
      : typeof v === "number" || typeof v === "boolean"
        ? String(v)
        : (JSON.stringify(v) ?? "");

/** An array as comma-separated values. */
const listText = (v: unknown[]): string => v.map(scalarText).join(", ");

/** Arrays longer than this show one value per line. */
const INLINE_LIST_MAX = 3;

/** The value of a row: plain text, one value per line, or one level of sub-rows. */
type ParamValue =
  | { kind: "text"; text: string }
  | { kind: "lines"; items: string[] }
  | { kind: "rows"; rows: ParamRow[] };
interface ParamRow {
  key: string;
  value: ParamValue;
}

const paramValueOf = (v: unknown, nestable: boolean): ParamValue => {
  if (Array.isArray(v)) {
    return v.length > INLINE_LIST_MAX && nestable
      ? { kind: "lines", items: v.map(scalarText) }
      : { kind: "text", text: listText(v) };
  }
  if (isRecord(v) && nestable) {
    return { kind: "rows", rows: paramRowsOf(v, false) };
  }
  return { kind: "text", text: scalarText(v) };
};

/** Parameters as rows in key order. `nestable` is true at the top level only: one level of sub-rows. */
function paramRowsOf(params: Record<string, unknown>, nestable = true): ParamRow[] {
  return Object.entries(params).map(([key, v]) => ({ key, value: paramValueOf(v, nestable) }));
}

/** Parameters as `key: value` text lines; a nested object is its key, then its keys indented. */
export function rawParamLines(params: Record<string, unknown>, indent = ""): string[] {
  const out: string[] = [];
  for (const { key, value } of paramRowsOf(params)) {
    if (value.kind === "text") out.push(`${indent}${key}: ${value.text}`);
    else if (value.kind === "lines") out.push(`${indent}${key}: ${value.items.join(", ")}`);
    else {
      out.push(`${indent}${key}:`);
      for (const r of value.rows) {
        out.push(`${indent}  ${r.key}: ${r.value.kind === "text" ? r.value.text : ""}`);
      }
    }
  }
  return out;
}

const dlClass = "m-0 grid grid-cols-[max-content_1fr] gap-x-3 gap-y-0.5";

function ParamValueView({ value }: { value: ParamValue }) {
  if (value.kind === "text") return <>{value.text}</>;
  if (value.kind === "lines") {
    return (
      <ul className="m-0 list-none p-0">
        {value.items.map((item, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: a fixed, ordered list
          <li key={i}>{item}</li>
        ))}
      </ul>
    );
  }
  return (
    <dl className={cn(dlClass, "pl-3")}>
      {value.rows.map((r) => (
        <ParamRowView key={r.key} row={r} />
      ))}
    </dl>
  );
}

function ParamRowView({ row }: { row: ParamRow }) {
  return (
    <>
      <dt className="font-sans text-fg-muted">{row.key}</dt>
      <dd className="m-0 font-mono break-all">
        <ParamValueView value={row.value} />
      </dd>
    </>
  );
}

/** Parameters as labelled rows: the key as a label, the value formatted (spec 093 D3). */
export function RawParams({ params, label }: { params: Record<string, unknown>; label: string }) {
  const rows = paramRowsOf(params);
  if (rows.length === 0) {
    return <p className="m-0 font-sans text-sm text-fg-muted">No parameters</p>;
  }
  return (
    <dl aria-label={label} data-slot="raw-params" className={cn(dlClass, "text-sm")}>
      {rows.map((r) => (
        <ParamRowView key={r.key} row={r} />
      ))}
    </dl>
  );
}

/** The raw change as lines of text: the adapter's command or diff when known, else the action and steps. */
export function rawChangeLines(raw: PlanRawChange): string[] {
  if (raw.command) return raw.command.split("\n").map((l) => `$ ${l}`);
  if (raw.diff) return raw.diff.split("\n");
  return [
    raw.action,
    ...rawParamLines(raw.params),
    ...raw.steps.flatMap((st) => [
      `step ${st.index + 1}: ${st.kind}`,
      ...rawParamLines(st.params, "  "),
    ]),
  ];
}

/** Lines of the raw change the collapsed section shows. */
export const RAW_PEEK_LINES = 3;

/**
 * The raw change (spec 040, I7): the exact action, its parameters and each step, with the
 * command or diff where the adapter's own text is known. `view` keeps it open on the plan page.
 * `collapsed` is the chat block's: closed by default, it shows its first lines. Opening it is a
 * check, not a condition of Approve (ADR-0080).
 */
export function RawChangeSection({
  raw,
  mode = "view",
  source,
}: {
  raw: PlanRawChange;
  mode?: "view" | "collapsed";
  /** Where the text came from, shown above the body (spec 123, I7). */
  source?: string;
}) {
  const [open, setOpen] = useState(mode === "view");
  const lines = rawChangeLines(raw);
  const body = (
    <div data-slot="raw-change-body" className="flex flex-col gap-1.5">
      {source ? (
        <p data-slot="raw-change-source" className="m-0 text-sm text-fg-muted">
          {source}
        </p>
      ) : null}
      <p className="m-0 font-mono text-sm break-all">
        <span className="font-sans text-fg-muted">Raw action:</span> {raw.action}
      </p>
      <RawParams params={raw.params} label="Raw action parameters" />
      <ol className="m-0 flex list-none flex-col gap-1.5 p-0 font-mono text-sm break-all">
        {raw.steps.map((st) => (
          <li key={st.index}>
            <span className="font-sans text-fg-muted">Step {st.index + 1}:</span> {st.kind}
            {Object.keys(st.params).length > 0 ? (
              <div className="pl-3">
                <RawParams params={st.params} label={`Step ${st.index + 1} parameters`} />
              </div>
            ) : null}
          </li>
        ))}
      </ol>
      <details data-slot="raw-json" className="text-sm">
        <summary className="cursor-pointer text-fg-muted">The raw action as JSON</summary>
        <JsonBlock
          value={{ action: raw.action, params: raw.params, steps: raw.steps }}
          label="Raw action as JSON"
          className="mt-1.5"
        />
      </details>
      {raw.command ? (
        <pre
          data-slot="raw-command"
          className="m-0 rounded-md bg-bg-sunken p-2 font-mono text-sm break-all whitespace-pre-wrap"
        >
          {raw.command}
        </pre>
      ) : null}
      {raw.diff ? (
        <pre
          data-slot="raw-diff"
          className="m-0 rounded-md bg-bg-sunken p-2 font-mono text-sm break-all whitespace-pre-wrap"
        >
          {raw.diff}
        </pre>
      ) : null}
    </div>
  );
  if (mode === "view") {
    return (
      <section data-slot="raw-change" data-mode="view">
        <h3 className="mb-1.5 text-sm font-semibold text-fg-muted">The raw change</h3>
        {body}
      </section>
    );
  }
  return (
    <section data-slot="raw-change" data-mode="collapsed" data-open={open ? "true" : "false"}>
      <details open={open} onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}>
        <summary className="flex cursor-pointer items-center gap-1.5 text-sm font-semibold text-fg-muted">
          <ChevronRight
            aria-hidden="true"
            className={cn("size-3.5 transition-transform", open && "rotate-90")}
          />
          The raw change
        </summary>
        <div className="mt-1.5">{body}</div>
      </details>
      {open ? null : (
        <pre
          data-slot="raw-peek"
          aria-hidden="true"
          className="m-0 mt-1 overflow-hidden rounded-md bg-bg-sunken p-2 font-mono text-sm whitespace-pre-wrap break-all text-fg-muted"
        >
          {lines.slice(0, RAW_PEEK_LINES).join("\n")}
          {lines.length > RAW_PEEK_LINES ? "\n…" : ""}
        </pre>
      )}
    </section>
  );
}

export interface PlanCardProps {
  plan: PlanDetail;
  /** The page clock. Passed in so the card never reads the time during a server render. */
  nowMs: number;
  busy?: boolean;
  /** When set, a pending plan shows the approve guard. */
  onApprove?: (planVersion: number, overrideWarnings?: string[]) => void;
  /** Approve, then apply (ADR-0130). Without it a pending plan offers only Approve. */
  onApproveAndRun?: (planVersion: number, overrideWarnings?: string[]) => void;
  /** Run an approved plan nothing has applied. Without it the band shows no button. */
  onRun?: () => void;
  /** Why the apply half of Approve and run was refused; the band shows it. */
  runRefusal?: string | null;
  onReject?: () => void;
  /** Rendered last inside the card, for example the Apply button. */
  actions?: React.ReactNode;
  /** The task log so far, each line tagged with its step (spec 148). Drives the progress and each step's output. */
  stepLogs?: readonly LogLine[];
  /** What a `host.command` plan's command wrote (ADR-0075); the plan page loads it for the operator. */
  hostRun?: HostCommandRunView | null;
  className?: string;
}

const GB = 1e9;
const sizeText = (bytes: number | null): string =>
  bytes === null ? "size unknown" : `${(bytes / GB).toFixed(1)} GB`;

/**
 * The disks of a `vm.backup` plan (spec 081 D6, D7): the included disks with their sizes, the
 * skipped disks with the reason, and the size estimate with its basis. No device path is shown.
 */
export function BackupDisks({ plan }: { plan: PlanDetail }) {
  if (!plan.backupDisks && !plan.backupEstimate) return null;
  return (
    <section data-slot="backup-disks" className="flex flex-col gap-1.5 text-sm">
      <h3 className="text-sm font-semibold text-fg-muted">Disks</h3>
      {plan.backupDisks ? (
        <>
          <ul aria-label="Included disks" className="m-0 list-disc pl-[18px]">
            {plan.backupDisks.included.map((d) => (
              <li key={d.key}>
                <span className="font-mono">{d.key}</span>: included, {sizeText(d.sizeBytes)}
              </li>
            ))}
          </ul>
          {plan.backupDisks.skipped.length > 0 ? (
            <ul aria-label="Skipped disks" className="m-0 list-disc pl-[18px]">
              {plan.backupDisks.skipped.map((d) => (
                <li key={d.key}>
                  <span className="font-mono">{d.key}</span>: skipped, {d.skipped}
                </li>
              ))}
            </ul>
          ) : null}
        </>
      ) : null}
      <p data-slot="backup-estimate">
        {plan.backupEstimate
          ? `Estimated size: ${sizeText(plan.backupEstimate.bytes)}, from ${
              plan.backupEstimate.basis === "last-backup"
                ? "the newest backup"
                : "the sizes of the included disks"
            }.`
          : "No size estimate is known."}
      </p>
    </section>
  );
}

/** The target of the plan in a sentence: the VM, the share, the host, the workspace. */
function TargetLine({ plan }: { plan: PlanDetail }) {
  return (
    <p>
      <span className="font-medium">{targetName(plan)}</span>{" "}
      {plan.target.kind === "workload" ? (
        <>on host {plan.target.host}</>
      ) : plan.target.kind === "stack" ? (
        <>
          on host {plan.target.host}, revision{" "}
          <span data-slot="revision-pair" className="font-mono">
            {plan.target.previousRevision
              ? `${shortRevision(plan.target.previousRevision)} → ${shortRevision(plan.target.revision)}`
              : shortRevision(plan.target.revision)}
          </span>
          {plan.target.previousRevision ? "" : " (no earlier deploy is recorded)"}
        </>
      ) : plan.target.kind === "mount" ? (
        <span data-slot="mount-target">
          at mount point <span className="font-mono">{plan.target.mountPoint}</span> of share{" "}
          <Link
            to={`/estate/shares/${plan.target.share
              .split("/")
              .map((part) => encodeURIComponent(part))
              .join("/")}`}
            className="font-mono underline"
          >
            {plan.target.share}
          </Link>{" "}
          on host <span className="font-mono">{plan.target.host}</span>
          {plan.target.vmid !== null ? (
            <>
              {" "}
              (
              <Link to={`/estate/vms/${plan.target.vmid}`} className="font-mono underline">
                VMID {plan.target.vmid}
              </Link>
              )
            </>
          ) : null}
        </span>
      ) : plan.target.kind === "node" ? (
        <span data-slot="node-target">
          hypervisor node <span className="font-mono">{plan.target.node}</span>
        </span>
      ) : plan.target.kind === "drill" ? (
        <>drill target {plan.target.targetId}</>
      ) : plan.target.kind === "ext" ? (
        <span data-slot="ext-target">
          tool <span className="font-mono">{plan.target.tool}</span> of the MCP server{" "}
          <span className="font-mono">{plan.target.server}</span>, called through the gateway.
          infra-plane cannot undo it.
        </span>
      ) : plan.target.kind === "host-command" ? (
        <span data-slot="host-command-target">
          host <span className="font-mono">{plan.target.entity}</span>, as the account{" "}
          <span className="font-mono">{plan.target.account}</span>, for a runbook run. The exact
          command is shown below. infra-plane cannot undo it.
        </span>
      ) : plan.target.kind === "cert-renewal" ? (
        <span data-slot="cert-renewal-target">
          certificate <span className="font-mono">{plan.target.name}</span>, renewed on host{" "}
          <span className="font-mono">{plan.target.entity}</span> as the account{" "}
          <span className="font-mono">{plan.target.account}</span>. The exact commands are shown
          below. infra-plane cannot undo it.
        </span>
      ) : plan.target.kind === "discovery" ? (
        <span data-slot="discovery-target">
          {plan.target.subject === "scan" ? "subnet " : "device "}
          <span className="font-mono">{plan.target.name}</span>
          {plan.target.subject === "scan"
            ? ", scanned from the server. The traffic it sends is shown below."
            : ". Nothing is changed on the device."}
        </span>
      ) : plan.target.kind === "network" ? (
        <>
          {plan.target.role === "proxy" ? "proxy" : "DNS"} instance{" "}
          <span className="font-mono">{plan.target.instance}</span>
        </>
      ) : plan.target.kind === "iac" ? (
        <>
          IaC workspace <span className="font-mono">{plan.target.workspace}</span> at{" "}
          <span className="font-mono">{plan.target.revision.slice(0, 12)}</span>
        </>
      ) : (
        <>
          <Link to={`/estate/vms/${plan.target.vmid}`} className="font-mono underline">
            VMID {plan.target.vmid}
          </Link>{" "}
          on node {plan.target.node}
        </>
      )}
    </p>
  );
}

/** The drift check: the fingerprint of the target the plan was made against, and when Apply refuses. */
function DriftCheck({ plan }: { plan: PlanDetail }) {
  return (
    <section>
      <h3 className="mb-1.5 text-sm font-semibold text-fg-muted">Drift fingerprint</h3>
      <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-sm">
        {"workloadId" in plan.fingerprint ? (
          <>
            <dt className="text-fg-muted">State</dt>
            <dd className="font-mono">{plan.fingerprint.state}</dd>
            <dt className="text-fg-muted">Workload</dt>
            <dd className="font-mono">{plan.fingerprint.workloadId}</dd>
            <dt className="text-fg-muted">Image</dt>
            <dd className="font-mono">{plan.fingerprint.imageRef ?? "none"}</dd>
            <dt className="text-fg-muted">Image digest</dt>
            <dd className="font-mono">{plan.fingerprint.imageDigest ?? "none"}</dd>
          </>
        ) : "images" in plan.fingerprint ? (
          <>
            <dt className="text-fg-muted">Declared revision</dt>
            <dd className="font-mono">{plan.fingerprint.revision}</dd>
            <dt className="text-fg-muted">Running images</dt>
            <dd className="font-mono">{plan.fingerprint.images.join(", ") || "none"}</dd>
          </>
        ) : "mountPoint" in plan.fingerprint ? (
          <>
            <dt className="text-fg-muted">State</dt>
            <dd className="font-mono">{plan.fingerprint.state}</dd>
            <dt className="text-fg-muted">Mount point</dt>
            <dd className="font-mono">{plan.fingerprint.mountPoint}</dd>
            <dt className="text-fg-muted">Share</dt>
            <dd className="font-mono">{plan.fingerprint.share}</dd>
            <dt className="text-fg-muted">Source</dt>
            <dd className="font-mono">{plan.fingerprint.source ?? "none"}</dd>
          </>
        ) : "backupExists" in plan.fingerprint ? (
          <>
            <dt className="text-fg-muted">Backup</dt>
            <dd className="font-mono">{plan.fingerprint.backupId ?? "none"}</dd>
            <dt className="text-fg-muted">Backup exists</dt>
            <dd className="font-mono">{plan.fingerprint.backupExists ? "yes" : "no"}</dd>
          </>
        ) : "pendingHash" in plan.fingerprint ? (
          <>
            <dt className="text-fg-muted">Pending packages</dt>
            <dd className="font-mono">{plan.fingerprint.pending}</dd>
            <dt className="text-fg-muted">Pending set</dt>
            <dd className="font-mono">{plan.fingerprint.pendingHash.slice(0, 12)}</dd>
          </>
        ) : "planHash" in plan.fingerprint ? (
          <>
            <dt className="text-fg-muted">Workspace</dt>
            <dd className="font-mono">{plan.fingerprint.workspace}</dd>
            <dt className="text-fg-muted">Checkout</dt>
            <dd className="font-mono">{plan.fingerprint.revision.slice(0, 12)}</dd>
            <dt className="text-fg-muted">Saved plan</dt>
            <dd className="font-mono">{plan.fingerprint.planHash.slice(0, 12)}</dd>
          </>
        ) : "commandSha256" in plan.fingerprint ? (
          <>
            <dt className="text-fg-muted">Command</dt>
            <dd className="font-mono">{plan.fingerprint.commandSha256.slice(0, 12)}</dd>
            <dt className="text-fg-muted">Account</dt>
            <dd className="font-mono">{plan.fingerprint.account}</dd>
            <dt className="text-fg-muted">Timeout</dt>
            <dd className="font-mono">{plan.fingerprint.timeoutSec} s</dd>
          </>
        ) : "commandsSha256" in plan.fingerprint ? (
          <>
            <dt className="text-fg-muted">Expires</dt>
            <dd className="font-mono">{plan.fingerprint.notAfter}</dd>
            <dt className="text-fg-muted">Commands</dt>
            <dd className="font-mono">{plan.fingerprint.commandsSha256.slice(0, 12)}</dd>
            <dt className="text-fg-muted">Account</dt>
            <dd className="font-mono">{plan.fingerprint.account}</dd>
          </>
        ) : "argsSha256" in plan.fingerprint ? (
          <>
            <dt className="text-fg-muted">Tool</dt>
            <dd className="font-mono">
              {plan.fingerprint.server} / {plan.fingerprint.tool}
            </dd>
            <dt className="text-fg-muted">Arguments</dt>
            <dd className="font-mono">{plan.fingerprint.argsSha256.slice(0, 12)}</dd>
            <dt className="text-fg-muted">Still offered</dt>
            <dd className="font-mono">{plan.fingerprint.offered ? "yes" : "no"}</dd>
          </>
        ) : "desiredHash" in plan.fingerprint ? (
          <>
            <dt className="text-fg-muted">Instance</dt>
            <dd className="font-mono">{plan.fingerprint.instance}</dd>
            <dt className="text-fg-muted">Live</dt>
            <dd className="font-mono">{plan.fingerprint.liveHash.slice(0, 12)}</dd>
            <dt className="text-fg-muted">Desired</dt>
            <dd className="font-mono">{plan.fingerprint.desiredHash.slice(0, 12)}</dd>
          </>
        ) : "discoveryHash" in plan.fingerprint ? (
          <>
            <dt className="text-fg-muted">
              {plan.fingerprint.subject === "scan" ? "Scan" : "Device"}
            </dt>
            <dd className="font-mono">{plan.fingerprint.discoveryHash.slice(0, 12)}</dd>
          </>
        ) : (
          <>
            <dt className="text-fg-muted">State</dt>
            <dd className="font-mono">{plan.fingerprint.status}</dd>
            <dt className="text-fg-muted">Name</dt>
            <dd className="font-mono">{plan.fingerprint.name}</dd>
            <dt className="text-fg-muted">Node</dt>
            <dd className="font-mono">{plan.fingerprint.node}</dd>
            <dt className="text-fg-muted">Lock</dt>
            <dd className="font-mono">{plan.fingerprint.lock ?? "none"}</dd>
            {plan.fingerprint.snapshotPresent !== null ? (
              <>
                <dt className="text-fg-muted">Snapshot present</dt>
                <dd className="font-mono">{plan.fingerprint.snapshotPresent ? "yes" : "no"}</dd>
              </>
            ) : null}
          </>
        )}
      </dl>
      <p className="mt-1.5 text-sm text-fg-muted">
        Apply is refused if the{" "}
        {"workloadId" in plan.fingerprint
          ? "workload"
          : "mountPoint" in plan.fingerprint
            ? "mount"
            : "backupExists" in plan.fingerprint
              ? "backup"
              : "images" in plan.fingerprint
                ? "stack"
                : "desiredHash" in plan.fingerprint
                  ? "instance"
                  : "argsSha256" in plan.fingerprint
                    ? "tool's offer"
                    : "commandSha256" in plan.fingerprint
                      ? "command or account"
                      : "commandsSha256" in plan.fingerprint
                        ? "certificate's expiry or the renewal commands"
                        : "VM"}{" "}
        no longer matches this state.
      </p>
    </section>
  );
}

/** What a step took, or when it started; empty before it ran. */
function stepTimeOf(step: PlanDetail["steps"][number], format?: ReturnType<typeof useTimeFormat>) {
  if (step.startedAt && step.endedAt) {
    const seconds = Math.max(
      0,
      Math.round((Date.parse(step.endedAt) - Date.parse(step.startedAt)) / 1000),
    );
    return `took ${formatDuration(seconds)}`;
  }
  if (step.startedAt) return `started ${formatClock(step.startedAt, format)}`;
  return "";
}

/** One step, one line: number, what it does in words, its state and its time. It opens in place. */
function StepRow({
  plan,
  step,
  lines,
  hostRun,
}: {
  plan: PlanDetail;
  step: PlanDetail["steps"][number];
  lines: readonly LogLine[];
  hostRun: HostCommandRunView | null;
}) {
  // The running step is open, so its output streams in view (spec 148); the reader can still close it.
  const running = step.status === "running";
  const [open, setOpen] = useState(running);
  const [wasRunning, setWasRunning] = useState(running);
  if (running !== wasRunning) {
    setWasRunning(running);
    if (running) setOpen(true);
  }
  const timeFormat = useTimeFormat();
  const panelId = useId();
  const params = stepParamsOf(step);
  const message = stepMessageOf(plan, step);
  const time = stepTimeOf(step, timeFormat);
  return (
    <li data-slot="step-row" data-open={open ? "true" : "false"} data-step={step.index + 1}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((o) => !o)}
        className="grid min-h-11 w-full grid-cols-[auto_auto_1fr_auto] items-center gap-x-2.5 gap-y-1 px-3 py-2 text-left text-sm outline-none hover:bg-bg-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset max-nav:grid-cols-[auto_auto_1fr]"
      >
        <ChevronRight
          aria-hidden="true"
          className={cn("size-3.5 text-fg-muted transition-transform", open && "rotate-90")}
        />
        <span className="mono w-4 text-fg-muted tabular-nums">{step.index + 1}</span>
        <span className="min-w-0 font-medium">
          {stepLabelOf(step.kind)}
          {message && step.status !== "running" && step.status !== "pending" ? (
            <span data-slot="step-result" className="ml-2 font-normal text-fg-muted">
              {message}
            </span>
          ) : null}
        </span>
        <span className="flex items-center gap-2 max-nav:col-start-3">
          <StatusBadge family="Step" state={step.status} />
          {time ? <span className="mono text-xs text-fg-muted">{time}</span> : null}
        </span>
      </button>
      {open ? (
        <div id={panelId} className="flex flex-col gap-2 px-3 pt-1 pb-3 pl-10 text-sm">
          <p className="m-0 font-mono text-xs text-fg-muted">{step.kind}</p>
          {Object.keys(params).length > 0 ? (
            <RawParams params={params} label={`Step ${step.index + 1} parameters`} />
          ) : (
            <p className="m-0 text-fg-muted">This step takes no parameters.</p>
          )}
          {hostRun ? (
            <HostCommandOutput run={hostRun} />
          ) : (
            <StepLogOutput lines={lines} label={`Step ${step.index + 1} output`} />
          )}
          <JsonBlock value={params} label={`Step ${step.index + 1} as sent`} />
        </div>
      ) : null}
    </li>
  );
}

function StepRows({
  plan,
  stepLogs,
  hostRun,
}: {
  plan: PlanDetail;
  stepLogs: readonly LogLine[];
  hostRun: HostCommandRunView | null;
}) {
  return (
    <ol
      aria-label="Steps"
      className="m-0 list-none divide-y divide-border rounded-md border border-border p-0"
    >
      {plan.steps.map((step) => (
        <StepRow
          key={step.index}
          plan={plan}
          step={step}
          lines={stepLogs.filter((l) => l.step === step.index)}
          hostRun={step.kind === "host.command" ? hostRun : null}
        />
      ))}
    </ol>
  );
}

/** The brief's facts: label, value in words, the fine print under it. */
export function BriefFacts({ facts }: { facts: NonNullable<PlanDetail["brief"]>["facts"] }) {
  return (
    <dl
      data-slot="brief-facts"
      className="m-0 grid grid-cols-[max-content_1fr] gap-x-6 gap-y-2 text-sm max-nav:grid-cols-1 max-nav:gap-y-0.5"
    >
      {facts.map((f) => (
        <div key={f.label} className="contents max-nav:flex max-nav:flex-col max-nav:pb-2">
          <dt className="text-fg-muted">{f.label}</dt>
          <dd className="m-0">
            <span className="font-medium">{f.value}</span>
            {f.detail ? (
              <span data-slot="fact-detail" className="block text-xs break-all text-fg-muted">
                {f.detail}
              </span>
            ) : null}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** The loss list of a destructive plan. */
function LossList({ items }: { items: string[] }) {
  return (
    <section className="rounded-md border border-border border-l-[3px] border-l-ic-warn bg-bg-warn-soft px-4 py-3">
      <h3 className="flex items-center gap-1.5 text-sm font-semibold text-fg-warn">
        <TriangleAlert aria-hidden="true" className="size-3.5" />
        What will be lost
      </h3>
      <ul className="mt-1.5 list-disc pl-[18px] text-sm text-fg-warn">
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </section>
  );
}

/** The raw change with its source line, as the plan page shows it. */
function RawChange({ plan }: { plan: PlanDetail }) {
  if (!plan.rawChange) {
    return (
      <section data-slot="raw-change" data-mode="view" className="flex flex-col gap-1.5">
        <h3 className="text-sm font-semibold text-fg-muted">The raw change</h3>
        <p className="m-0 font-mono text-sm break-all">
          <span className="font-sans text-fg-muted">Raw action:</span> {plan.action}
        </p>
        <JsonBlock value={plan.params} label="Raw action parameters" />
      </section>
    );
  }
  return (
    <RawChangeSection
      raw={plan.rawChange}
      source={`Read from the stored plan (version ${plan.version}), not from any summary.${
        plan.requestedBy?.kind === "agent" ? " Parameter values were supplied by an agent." : ""
      }`}
    />
  );
}

/** The tabs of a plan page, in order; the URL hash of each is its id. */
export const PLAN_TAB_IDS = ["steps", "checks", "raw", "touches", "history"] as const;
export type PlanTabId = (typeof PLAN_TAB_IDS)[number];

/**
 * The plan page's card (FR-013, spec 143): the head, the brief's sentence and facts, the buttons
 * of the state, then the tabs: Steps, Checks, Exactly what will run, What it touches, History.
 * A destructive plan keeps the amber band, the loss list, the two-step guard and the raw change
 * above the tabs. A plan without a brief (made before spec 140) shows its target and summary
 * where the brief would be. The card never decides: it calls `onApprove` and `onReject`, and the
 * screen owns the API calls.
 */
export function PlanCard({
  plan,
  nowMs,
  busy,
  onApprove,
  onApproveAndRun,
  onRun,
  runRefusal,
  onReject,
  actions,
  stepLogs = [],
  hostRun = null,
  className,
}: PlanCardProps) {
  const timeFormat = useTimeFormat();
  // Spec 081 D11: a check box per warning, unchecked at first. Approve stays disabled until every
  // box is checked, and the card sends the codes with the approval. Reset when the plan changes.
  const [overridden, setOverridden] = useState<string[]>([]);
  const overrideKey = `${plan.id}|${plan.version}`;
  const [seenOverride, setSeenOverride] = useState(overrideKey);
  if (seenOverride !== overrideKey) {
    setSeenOverride(overrideKey);
    setOverridden([]);
  }
  const [tab, setTab] = useState<string>("steps");
  const warnings = plan.warnings ?? [];
  const unchecked = warnings.filter((w) => !overridden.includes(w.code));
  const live = plan.status === "pending" || plan.status === "approved";
  const remaining = Date.parse(plan.expiresAt) - nowMs;
  const loss = lossOf(plan);
  const requested = toActorTag(plan.requestedBy);
  const brief = plan.brief;
  const hasPreviews = plan.previews !== undefined && plan.previews.length > 0;
  const guardsSnapshot =
    plan.steps[0]?.kind === "snapshot.create" && plan.action !== "snapshot.create";
  const touches =
    brief !== undefined ||
    plan.blastRadius !== undefined ||
    plan.action === "host.patch" ||
    plan.action === "vm.backup" ||
    guardsSnapshot;
  const hasHistory = plan.approval !== null || plan.trail.length > 0;

  // A tab count means "needs the operator" (SectionTabs). Only the warnings a pending plan still
  // needs accepted before Approve count on Checks; no other tab carries one.
  const toAccept =
    plan.status === "pending"
      ? warnings.filter(
          (w) =>
            !overridden.includes(w.code) &&
            plan.approval?.overriddenWarnings?.includes(w.code) !== true,
        )
      : [];

  const tabs = [
    {
      id: "steps",
      label: "Steps",
      content: <StepRows plan={plan} stepLogs={stepLogs} hostRun={hostRun} />,
    },
    {
      id: "checks",
      label: "Checks",
      ...(toAccept.length > 0 ? { count: toAccept.length } : {}),
      content: (
        <>
          {plan.action === "drill.run" ? <DrillChecks plan={plan} /> : null}
          {warnings.length > 0 ? (
            <section data-slot="plan-warnings" className="flex flex-col gap-2 text-sm">
              <h3 className="text-sm font-semibold text-fg-muted">Warnings</h3>
              {warnings.map((w) => (
                <label
                  key={w.code}
                  className="flex items-start gap-2 rounded-md border border-border bg-bg-warn-soft px-3 py-2 text-fg-warn"
                >
                  <input
                    type="checkbox"
                    disabled={plan.status !== "pending"}
                    checked={
                      overridden.includes(w.code) ||
                      plan.approval?.overriddenWarnings?.includes(w.code) === true
                    }
                    onChange={(e) =>
                      setOverridden((prev) =>
                        e.target.checked ? [...prev, w.code] : prev.filter((c) => c !== w.code),
                      )
                    }
                    className="mt-0.5 size-4 shrink-0 accent-bg-primary"
                  />
                  <span>
                    {w.message} <span className="font-mono">({w.code})</span> I accept this warning.
                  </span>
                </label>
              ))}
            </section>
          ) : null}
          <SandboxCheckSummary previews={plan.previews} />
          <DriftCheck plan={plan} />
        </>
      ),
    },
    // A destructive plan shows its raw change above the tabs, so it is not a tab there.
    ...(plan.destructive
      ? []
      : [
          {
            id: "raw",
            label: "Exactly what will run",
            content: (
              <>
                <RawChange plan={plan} />
                {hasPreviews ? <PlanPreviews previews={plan.previews ?? []} /> : null}
              </>
            ),
          },
        ]),
    ...(touches
      ? [
          {
            id: "touches",
            label: "What it touches",
            content: (
              <>
                {brief ? (
                  <section className="flex flex-col gap-1.5 text-sm">
                    <h3 className="text-sm font-semibold text-fg-muted">Target</h3>
                    <TargetLine plan={plan} />
                  </section>
                ) : null}
                {brief && expectedResult(plan) ? (
                  <p className="m-0 rounded-md bg-bg-sunken p-2 text-sm font-medium">
                    Expected result: {expectedResult(plan)}
                  </p>
                ) : null}
                {guardsSnapshot ? (
                  <p data-slot="snapshot-guard" className="m-0 text-sm">
                    The first step takes a safety snapshot of the VM, so its state before this plan
                    can be recovered.
                  </p>
                ) : null}
                {plan.blastRadius ? <BlastRadiusList radius={plan.blastRadius} /> : null}
                {plan.action === "host.patch" ? <PatchPackages plan={plan} /> : null}
                {plan.action === "vm.backup" ? <BackupDisks plan={plan} /> : null}
              </>
            ),
          },
        ]
      : []),
    ...(hasHistory
      ? [
          {
            id: "history",
            label: "History",
            content: (
              <>
                {plan.approval ? (
                  <section className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="text-fg-muted">
                      {plan.approval.decision === "approve" ? "Approved" : "Rejected"} by
                    </span>
                    <ActorTag kind="operator" name={plan.approval.operator.displayName} />
                    <span className="text-fg-muted">
                      at {formatTime(plan.approval.decidedAt, timeFormat)}, plan version{" "}
                      {plan.approval.planVersion}
                      {plan.approval.via === "chat"
                        ? ", approved in chat"
                        : plan.approval.via === "runbook-run"
                          ? ", approved with the runbook run"
                          : ""}
                    </span>
                  </section>
                ) : null}
                {plan.trail.length > 0 ? (
                  <Table aria-label="Audit trail">
                    <TableHeader>
                      <TableRow>
                        <TableHead>#</TableHead>
                        <TableHead>Time</TableHead>
                        <TableHead>Actor</TableHead>
                        <TableHead>Surface</TableHead>
                        <TableHead>Tool</TableHead>
                        <TableHead>Target</TableHead>
                        <TableHead>Outcome</TableHead>
                        <TableHead>Plan</TableHead>
                        <TableHead>Hash</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {plan.trail.map((entry) => (
                        <AuditRow key={entry.id} entry={entry} />
                      ))}
                    </TableBody>
                  </Table>
                ) : (
                  <p className="m-0 text-sm text-fg-muted">No entries yet.</p>
                )}
              </>
            ),
          },
        ]
      : []),
  ];

  return (
    <article
      data-slot="plan-card"
      data-destructive={plan.destructive ? "true" : undefined}
      className={cn("overflow-hidden rounded-lg border border-border bg-bg-panel", className)}
    >
      {plan.destructive ? (
        <PlanBand
          action={plan.action}
          targetName={targetName(plan)}
          lossSummary={loss.summary}
          {...(live ? { timer: `${nowMs > 0 ? formatRemaining(remaining) : "..."} left` } : {})}
        />
      ) : null}

      <div className="flex flex-col gap-5 p-6 max-nav:p-4">
        <div data-slot="plan-head" className="flex flex-wrap items-center gap-2">
          <StatusBadge
            family="Plan"
            state={plan.status}
            aria-label={`Plan status: ${plan.status}`}
          />
          {plan.outcome ? (
            <span className="inline-flex items-center gap-1.5 text-sm">
              outcome: <StatusBadge family="Outcome" state={plan.outcome} />
            </span>
          ) : null}
          <span className="text-sm text-fg-muted">Requested by</span>
          <ActorTag {...requested} />
          {typeof plan.params.requester === "string" ? (
            <span data-slot="requester" className="text-sm text-fg-muted">
              via <span className="font-mono">{plan.params.requester}</span>
            </span>
          ) : null}
          <span className="text-sm text-fg-muted">at {formatTime(plan.createdAt, timeFormat)}</span>
          {live ? (
            <span className="text-sm text-fg-muted">
              · expires {formatTime(plan.expiresAt, timeFormat)}{" "}
              <span className="font-mono font-medium text-fg">
                ({nowMs > 0 ? formatRemaining(remaining) : "..."} left)
              </span>
            </span>
          ) : null}
        </div>

        {brief ? (
          <>
            <p data-slot="brief-sentence" className="m-0 max-w-[68ch] text-base">
              {brief.sentence}
            </p>
            <BriefFacts facts={brief.facts} />
          </>
        ) : (
          <section data-slot="plan-summary" className="flex flex-col gap-1.5 text-sm">
            <h3 className="text-sm font-semibold text-fg-muted">Target</h3>
            <TargetLine plan={plan} />
            {plan.action === "vm.backup" ? (
              <p data-slot="backup-summary" className="font-medium">
                {backupSummary(plan)}
              </p>
            ) : null}
            <p className="rounded-md bg-bg-sunken p-2 font-medium">
              Expected result: {expectedResult(plan)}
            </p>
          </section>
        )}

        {plan.destructive ? (
          <>
            <LossList items={loss.items} />
            <RawChange plan={plan} />
            {hasPreviews ? <PlanPreviews previews={plan.previews ?? []} /> : null}
          </>
        ) : null}

        <PlanProgress plan={plan} nowMs={nowMs} lines={stepLogs} />

        {plan.status === "pending" && onApprove ? (
          <>
            {plan.taint ? (
              <section
                data-slot="plan-taint"
                aria-label="Guard"
                className="flex flex-col gap-1 rounded-md border border-border bg-bg-warn-soft px-3 py-2 text-sm text-fg-warn"
              >
                <h3 className="m-0 text-sm font-semibold">The guard flagged this plan</h3>
                <p className="m-0">
                  It was proposed in a turn where the guard found something it did not trust. Read
                  the reasons, check the change, then approve it here. It cannot be approved from
                  chat or as part of a run.
                </p>
                <ul className="m-0 list-disc pl-[18px]">
                  {plan.taint.reasons.map((r) => (
                    <li key={r.code}>{r.message}</li>
                  ))}
                </ul>
              </section>
            ) : null}
            {unchecked.length > 0 ? (
              <p data-slot="warnings-note" className="m-0 text-sm">
                {unchecked.length === 1
                  ? "One warning needs your acceptance before Approve."
                  : `${unchecked.length} warnings need your acceptance before Approve.`}{" "}
                <button
                  type="button"
                  onClick={() => setTab("checks")}
                  className="rounded-sm text-fg-accent underline underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Open Checks
                </button>
              </p>
            ) : null}
            <PlanActions
              destructive={plan.destructive}
              target={targetLabel(plan)}
              lossSummary={loss.summary}
              planVersion={plan.version}
              status={plan.status}
              expiresAt={plan.expiresAt}
              scope={plan.id}
              approveLabel={approveLabelOf(plan)}
              busy={busy}
              {...(unchecked.length > 0
                ? { blockedReason: "Accept every warning to enable Approve." }
                : {})}
              {...(onApproveAndRun
                ? {
                    onApproveAndRun: (v: number) =>
                      warnings.length > 0 ? onApproveAndRun(v, overridden) : onApproveAndRun(v),
                  }
                : {})}
              onApprove={(v) => (warnings.length > 0 ? onApprove(v, overridden) : onApprove(v))}
              onReject={onReject}
            />
          </>
        ) : null}

        {plan.status === "approved" ? (
          <ApprovedBand
            expiresAt={plan.expiresAt}
            nowMs={nowMs}
            busy={busy}
            {...(onRun ? { onRun } : {})}
            refusal={runRefusal ?? null}
          />
        ) : null}

        {actions}

        <SectionTabs tabs={tabs} label="Plan detail" value={tab} onValueChange={setTab} hashSync />
      </div>
    </article>
  );
}
