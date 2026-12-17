// The write gate (constitution Principle III, ADR-0009; data-model "Plan state machine").
//
//   planChange  validate → capability → precheck → fingerprint (getVm) → pending plan
//   approve     operator only, planVersion must match, plan + approval in one transaction
//   applyChange refuse by status → fresh drift check → claim transaction → intent audit →
//               server-side step runner → returns when final or after waitSec
//   recover     at start-up, every plan left applying becomes applied / unknown, never retried
//
// Audit split: each surface (MCP wrapper, UI routes) audits its own calls and refusals; the gate
// audits only the apply lifecycle (intent, outcome, recovery), so nothing is audited twice.
// Audit is never written inside a transaction (ADR-0011: audit may move to another store).
import { randomBytes } from "node:crypto";
import {
  type ApprovalVia,
  type BackupEstimateView,
  type BackupPlanDisks,
  type BlastRadiusView,
  isCertRenewPlanAction,
  isDiscoveryPlanAction,
  isDrillPlanAction,
  isExtPlanAction,
  isHostCommandPlanAction,
  isHousekeepingPlanAction,
  isIacPlanAction,
  isNetworkPlanAction,
  isNetworkScanPlanAction,
  isStackPlanAction,
  isStoragePlanAction,
  isWorkloadPlanAction,
  type PlanWarning,
  type TaintRecord,
} from "@infra-plane/contracts";
import type { Actor } from "../domain/audit.js";
import { actorKeyOf } from "../domain/audit.js";
import { captureFingerprint, driftFields, type Fingerprint } from "../domain/fingerprint.js";
import { newId } from "../domain/ids.js";
import {
  applyRefusal,
  effectiveStatus,
  GateError,
  isCertRenewalTarget,
  isDiscoveryTarget,
  isDrillTarget,
  isExtTarget,
  isHostCommandTarget,
  isIacTarget,
  isLive,
  isMountTarget,
  isNetworkTarget,
  isNodeTarget,
  isStackTarget,
  isWorkloadTarget,
  newStep,
  outcomeOf,
  PLAN_ACTIONS,
  type PlanAction,
  type PlanRecord,
  type PlanStatus,
  type PlanStep,
} from "../domain/plan.js";
import { redactSecrets } from "../domain/redact.js";
import { RISKY_ACTIONS } from "../domain/risk.js";
import {
  approvalIsLive,
  coverFingerprint,
  type RunApprovalRecord,
} from "../domain/run-approval.js";
import { SAFETY_SNAPSHOT_PREFIX, safetySnapshotDescription } from "../domain/safety-snapshots.js";
import {
  type ServedTaskLogPage,
  TASK_LOG_MAX_LINES,
  type TaskLogRecord,
  taskLogId,
} from "../domain/task-log.js";
import type { AuthzAction, AuthzContext } from "../ports/authorization.js";
import { credentialAudit, type IssuedCredential } from "../ports/credential-broker.js";
import { isPortError } from "../ports/errors.js";
import type {
  BackupCompress,
  HypervisorAction,
  HypervisorPort,
  TaskRef,
  Vm,
  VmRef,
} from "../ports/hypervisor.js";
import type { RecordStorePort, StoredRecord } from "../ports/record-store.js";
import type { WorkloadRuntimePort } from "../ports/workload-runtime.js";
import type { AuditService } from "./audit-service.js";
import { planResourceKey, resourceKeyOfInput } from "./authz/resources.js";
import type { AuthorizationService } from "./authz/service.js";
import { estimateBackup, planDisks, skipRefusal } from "./backups/skip-check.js";
import type { BackupSkipService } from "./backups/skip-list.js";
import { vmBrief } from "./brief-vm.js";
import { type CredentialService, CredentialsUnavailableError } from "./credentials/service.js";
import { type CertGateOptions, createCertFamily } from "./gate-cert.js";
import { createDiscoveryFamily, type DiscoveryGateOptions } from "./gate-discovery.js";
import { createDiskFamily } from "./gate-disk.js";
import { createDrillFamily, type DrillGateOptions } from "./gate-drill.js";
import { createExtFamily, type ExtGateOptions } from "./gate-ext.js";
import type {
  ActionFamily,
  GateKit,
  PlanInput,
  PlannedChange,
  TargetCounterRef,
} from "./gate-family.js";
import { timeoutParam } from "./gate-family.js";
import { createHostFamily, type HostGateOptions } from "./gate-host.js";
import { createHostCommandFamily, type HostCommandGateOptions } from "./gate-host-command.js";
import { createHousekeepingFamily, type HousekeepingGateOptions } from "./gate-housekeeping.js";
import { createIacFamily, type IacGateOptions } from "./gate-iac.js";
import { createNetworkFamily, type NetworkGateOptions } from "./gate-network.js";
import { createStackFamily, type StackGateOptions } from "./gate-stack.js";
import { createStorageFamily, type StorageRemounts } from "./gate-storage.js";
import { createWorkloadFamily } from "./gate-workload.js";

export type { ApprovalVia };

/** Options of approve and reject. */
export interface DecisionOptions {
  /** Where the operator decided. Absent: the plan page, and the record carries no `via`. */
  readonly via?: ApprovalVia;
  /**
   * Spec 081 D10: the codes of the plan's warnings that the operator overrides. Approve only. The
   * plan page is the one caller that sends them; an approval that does not name every warning of
   * the plan is refused with `plan.warning-not-overridden`.
   */
  readonly overrideWarnings?: readonly string[];
  /**
   * Spec 173 D8: the plan page says the operator reviewed the guard's reasons. A tainted plan is
   * approved only with it; the chat block, Approve and run and a run approval never carry it.
   */
  readonly reviewedTaint?: boolean;
  /**
   * ADR-0131: set with `via: "runbook-run"` by the run service. The gate re-checks it: the plan
   * is a non-destructive `host.command` plan of that run, and the run's approval is live, was
   * given by this operator and covers this step with this plan's fingerprint.
   */
  readonly runApproval?: { readonly runId: string; readonly approvalId: string };
}

export type OperatorActor = Extract<Actor, { kind: "operator" }>;

export interface ApprovalRecord extends StoredRecord {
  readonly planId: string;
  readonly decision: "approve" | "reject";
  readonly operator: {
    readonly subject: string;
    readonly issuer: string;
    readonly displayName: string;
  };
  readonly planVersion: number;
  readonly decidedAt: string;
  /** Where the operator decided (spec 040); absent means the plan page. */
  readonly via?: ApprovalVia;
  /** The run approval that covered the plan (ADR-0131); set with `via: "runbook-run"`. */
  readonly runApprovalId?: string;
  /** The plan warnings the approval overrode (spec 081 D10); absent when it overrode none. */
  readonly overriddenWarnings?: readonly string[];
  /** The proposer approved their own destructive plan because no other approver exists. */
  readonly selfApproved?: true;
  readonly selfApprovedReason?: string;
}

/** Why a self-approval was allowed (ADR-0100 decision 6). */
export const SELF_APPROVAL_REASON = "no other approver";

interface TargetCounterRecord extends StoredRecord {
  readonly target: Readonly<Record<string, unknown>>;
  readonly value: number;
}

export interface GateCaller {
  readonly actor: Actor;
  /** `system` is the scheduler proposing a plan (spec 049); it can plan but never approve. */
  readonly surface: "ui" | "mcp" | "system";
  /** The guard tainted the turn proposing this plan (spec 173 D7); the plan carries it. */
  readonly taint?: TaintRecord;
}

export interface PlanChangeInput {
  readonly action: string;
  /** VM actions: the VM. */
  readonly vmid?: number;
  /** Workload actions: the runtime host and the workload on it. */
  readonly host?: string;
  readonly workloadId?: string;
  /** Stack actions (spec 058): with `host`, the stack. */
  readonly stack?: string;
  readonly params?: Readonly<Record<string, unknown>>;
}

export interface ListPlansFilter {
  readonly status?: PlanStatus;
  readonly vmid?: number;
  readonly from?: Date;
  readonly to?: Date;
}

export interface GateOptions {
  readonly store: RecordStorePort;
  readonly hypervisor: HypervisorPort;
  readonly audit: AuditService;
  readonly clock?: () => Date;
  /** IANA zone the plan briefs write times in (IP_TIMEZONE, spec 140); UTC when absent. */
  readonly timeZone?: string;
  /** Adapter name recorded in plan targets and counter ids (for example "proxmox"). */
  readonly adapter: string;
  /** Plan time to live in minutes, 1–120 (FR-010). Default 15. */
  readonly planTtlMinutes?: number;
  /** Task-status poll interval. Default 1000 ms. */
  readonly pollMs?: number;
  /** A step whose task is not final by then ends unknown. Default 15 min. */
  readonly stepDeadlineMs?: number;
  /** The same deadline for a `vm.backup` step: a full backup runs long. Default 240 min. */
  readonly backupStepDeadlineMs?: number;
  /** Target storage of a `vm.backup` plan that names none (IP_BACKUP_VM_STORAGE). */
  readonly backupDefaultStorage?: string;
  /** Default compression of a `vm.backup` plan that names none (IP_BACKUP_COMPRESS, spec 107). */
  readonly backupCompress?: BackupCompress;
  /**
   * The skip list (spec 081): a `vm.backup` plan is refused when a listed disk of the VM has no
   * false `backup` option. Absent: no entries.
   */
  readonly backupSkip?: Pick<BackupSkipService, "entriesFor">;
  /**
   * Spec 081 D8: a `vm.backup` plan whose size estimate is more than this many bytes carries the
   * warning `backup.too-big`. Absent or 0: no warning.
   */
  readonly backupWarnBytes?: number | null;
  /** Injected for tests; defaults to a real timer. */
  readonly sleep?: (ms: number) => Promise<void>;
  /** Cap on stored task-log lines per step. Default TASK_LOG_MAX_LINES. */
  readonly taskLogMaxLines?: number;
  /** Workload-runtime hosts by name: the port and the VM each is placed on (spec 044). */
  readonly runtimes?: ReadonlyMap<
    string,
    { readonly port: WorkloadRuntimePort; readonly vmid: number | null }
  >;
  /** The storage service's remount side, for `storage.remount` plans (spec 060); absent: refused. */
  readonly storage?: StorageRemounts;
  /**
   * Computes the blast radius of a plan's target (spec 055, research R3): `entity` is `vm:<vmid>` or
   * `workload:<host>/<id>`. Called once, when the plan is made; a throw is swallowed and the plan
   * carries none. Evidence for the approver, never a precondition.
   */
  readonly blastRadius?: (entity: string, action: PlanAction) => Promise<BlastRadiusView>;
  /** Restore drills (spec 049); absent: `drill.run` and `drill.cleanup` are refused as unsupported. */
  readonly drill?: DrillGateOptions;
  /** Largest size a `vm.disk.grow` plan may ask for, in GiB (spec 062); absent: no ceiling. */
  readonly diskCeilingGiB?: number | undefined;
  /** Host patching (spec 063); absent: `host.patch` is refused as unsupported. */
  readonly hostPatch?: HostGateOptions;
  /** Stack deploys (spec 058); absent: `stack.deploy` and `stack.rollback` are refused as unsupported. */
  readonly stack?: StackGateOptions;
  /** Proxy routes and DNS records (spec 074); absent: `route.sync` and `dns.sync` are refused as unsupported. */
  readonly network?: NetworkGateOptions;
  /** Applying saved IaC plans (spec 076); absent: `iac.apply` is refused as unsupported. */
  readonly iac?: IacGateOptions;
  /** Pass-through tools (spec 078); absent: `ext.call` is refused as unsupported. */
  readonly ext?: ExtGateOptions;
  /** Runbook host commands (spec 119); absent: `host.command` is refused as unsupported. */
  readonly hostCommand?: HostCommandGateOptions;
  /** Hypervisor host housekeeping (spec 110); absent: `node.updates.refresh` is refused as unsupported. */
  readonly housekeeping?: HousekeepingGateOptions;
  /** Certificate renewal (spec 111); absent: `cert.renew` is refused as unsupported. */
  readonly cert?: CertGateOptions;
  /** Network discovery (spec 129); absent: the discovery actions are refused as unsupported. */
  readonly discovery?: DiscoveryGateOptions;
  /**
   * Which plan actions are risky and get a safety snapshot step first (spec 050 D3). Defaults to
   * RISKY_ACTIONS; tests inject a table to prove the guard gives a risky kind its step.
   */
  readonly risk?: Readonly<Record<PlanAction, boolean>>;
  /**
   * The credential broker (spec 115, ADR-0101). When a kind's broker mints, an apply of a VM plan
   * asks it for a short-lived credential, passes it to every hypervisor write of that apply and
   * revokes it when the apply ends. Absent, or a broker that does not mint: nothing changes.
   */
  readonly credentials?: Pick<CredentialService, "issue" | "revoke">;
  /** Called after every apply ends (for example to refresh the inventory). */
  readonly onApplied?: (plan: PlanRecord) => void;
  /**
   * The authorization service (spec 113). With roles enforced the gate asks it on plan, approve,
   * reject and apply; absent, or under `legacy`, the gate's own rules apply unchanged.
   */
  readonly authz?: AuthorizationService;
}

/** Merges the radii of several targets into one: entries once each, the first target names it. */
const mergeRadii = (views: readonly BlastRadiusView[]): BlastRadiusView | null => {
  const first = views[0];
  if (!first) return null;
  const seen = new Set<string>();
  const entries = views
    .flatMap((v) => v.entries)
    .filter((e) => !seen.has(e.key) && seen.add(e.key));
  const missing = new Map(views.flatMap((v) => v.missing).map((m) => [JSON.stringify(m), m]));
  return {
    ...first,
    entries,
    untouched: Math.min(...views.map((v) => v.untouched)),
    truncated: views.some((v) => v.truncated),
    complete: views.every((v) => v.complete),
    missing: [...missing.values()],
  };
};

export interface Gate {
  planChange(caller: GateCaller, input: PlanChangeInput): Promise<PlanRecord>;
  getPlan(id: string): Promise<PlanRecord>;
  /**
   * Marks a plan the guard tainted after it was proposed (spec 173 D7): the turn's taint rose later
   * in the same turn. Never lowers a taint; returns the plan as stored.
   */
  taintPlan(id: string, taint: TaintRecord): Promise<PlanRecord>;
  listPlans(
    filter: ListPlansFilter,
    page: { limit: number; cursor?: string },
  ): Promise<{ items: PlanRecord[]; nextCursor: string | null }>;
  approve(
    actor: Actor,
    displayName: string,
    id: string,
    planVersion: number,
    opts?: DecisionOptions,
  ): Promise<PlanRecord>;
  reject(
    actor: Actor,
    displayName: string,
    id: string,
    planVersion: number,
    opts?: DecisionOptions,
  ): Promise<PlanRecord>;
  applyChange(caller: GateCaller, id: string, opts?: { waitSec?: number }): Promise<PlanRecord>;
  /**
   * True when this person proposed the pending destructive plan and no other approver exists, so
   * their approval would be a self-approval (ADR-0100 decision 6). False under `legacy`.
   */
  isSoleApprover(actor: Actor, plan: PlanRecord): Promise<boolean>;
  taskLog(id: string, opts?: { step?: number; fromLine?: number }): Promise<ServedTaskLogPage>;
  /** Start-up recovery: plans left applying become applied / unknown. Returns how many. */
  recover(): Promise<number>;
  /** Resolves when every step runner started by this gate has finished (tests, shutdown). */
  idle(): Promise<void>;
}

const SNAPSHOT_NAME = /^[a-z][a-z0-9_-]+$/i;
/** A hypervisor storage id: letters, digits, dot, dash and underscore. */
const STORAGE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
const MAX_DESCRIPTION = 1000;
/** Most snapshot names in one `snapshot.delete` plan (spec 050 D2). */
const MAX_DELETE_NAMES = 20;
/** Safety bound on page reads in one task-log capture call. */
const TASK_LOG_MAX_PAGES_PER_CALL = 100;
const DEFAULT_WAIT_SEC = 20;
const MAX_WAIT_SEC = 60;
/** Hypervisor refusals: the action certainly did not run. Anything else may have landed. */
const DEFINITE_FAILURES = new Set([
  "Conflict",
  "Forbidden",
  "Invalid",
  "NotFound",
  "Unsupported",
  "Exists",
]);

const GIB = 1024 ** 3;
const MIB = 1024 ** 2;

const formatSize = (bytes: number): string =>
  bytes >= GIB ? `${(bytes / GIB).toFixed(1)} GiB` : `${(bytes / MIB).toFixed(1)} MiB`;

const lastBackupText = (target: { hasPrevious: boolean; lastSizeBytes: number | null } | null) => {
  if (target === null || !target.hasPrevious) return "There is no previous backup.";
  return target.lastSizeBytes === null
    ? "The size of the newest backup is not known."
    : `The newest backup is ${formatSize(target.lastSizeBytes)}.`;
};

/** The compression phrase of a backup plan's expected result (spec 107). */
const compressText = (c: BackupCompress): string =>
  c === "none" ? "uncompressed" : `compressed with ${c}`;

/** The warning code of a backup estimated above the limit (spec 081 D9). */
export const BACKUP_TOO_BIG = "backup.too-big";

/** Decimal gigabytes, the unit of IP_BACKUP_WARN_SIZE_GB (10^9 bytes). */
const gb = (bytes: number): string => `${(bytes / 1e9).toFixed(1)} GB`;

const estimateText = (e: BackupEstimateView | undefined): string =>
  e === undefined
    ? "No size estimate is known."
    : `The size is estimated at ${gb(e.bytes)}, from ${e.basis === "last-backup" ? "the newest backup" : "the sizes of the disks it includes"}.`;

const counterId = (adapter: string, vmid: number): string =>
  `urn:infra-plane:target-counter:${encodeURIComponent(adapter)}:${vmid}`;

const errText = (e: unknown): string =>
  redactSecrets(e instanceof Error ? e.message : String(e)).slice(0, 500);

const realSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    const t = setTimeout(resolve, ms);
    t.unref?.();
  });

/** Thrown inside the claim transaction to say which conditional write lost. */
class ClaimLost extends Error {
  constructor(readonly which: "plan" | "counter") {
    super(`claim lost on ${which}`);
  }
}

export const createGate = (opts: GateOptions): Gate => {
  const { store, hypervisor, audit, adapter } = opts;
  const clock = opts.clock ?? (() => new Date());
  const timeZone = opts.timeZone ?? "UTC";
  const ttl = opts.planTtlMinutes ?? 15;
  if (!Number.isInteger(ttl) || ttl < 1 || ttl > 120) {
    throw new Error("planTtlMinutes must be an integer from 1 to 120");
  }
  const pollMs = opts.pollMs ?? 1000;
  const stepDeadlineMs = opts.stepDeadlineMs ?? 15 * 60_000;
  const backupStepDeadlineMs = opts.backupStepDeadlineMs ?? 240 * 60_000;
  const sleep = opts.sleep ?? realSleep;
  const taskLogMaxLines = opts.taskLogMaxLines ?? TASK_LOG_MAX_LINES;
  const running = new Map<string, Promise<void>>();
  const iso = () => clock().toISOString();

  // ---- record helpers -------------------------------------------------------------------

  const load = async (id: string): Promise<PlanRecord> => {
    const plan = await store.get<PlanRecord & StoredRecord>("plan", id);
    if (!plan) throw new GateError("not-found", "no such plan");
    return plan;
  };

  /** Read-modify-CAS with retry; only the step runner and transitions write plans. */
  const update = async (
    id: string,
    fn: (p: PlanRecord) => Partial<PlanRecord> | null,
  ): Promise<PlanRecord> => {
    for (let attempt = 0; ; attempt++) {
      const cur = await load(id);
      const change = fn(cur);
      if (change === null) return cur;
      const next = { ...cur, ...change, version: cur.version + 1, updatedAt: iso() } as PlanRecord;
      try {
        await store.compareAndSet("plan", id, cur.version, next as PlanRecord & StoredRecord);
        return next;
      } catch (e) {
        if (isPortError(e) && e.code === "VersionConflict" && attempt < 5) continue;
        throw e;
      }
    }
  };

  /** Persists expiry for a live plan past expiresAt (best effort) and returns the view. */
  const withExpiry = async (plan: PlanRecord): Promise<PlanRecord> => {
    if (effectiveStatus(plan, clock()) !== "expired" || plan.status === "expired") return plan;
    try {
      return await update(plan.id, (p) =>
        isLive(p.status) && effectiveStatus(p, clock()) === "expired"
          ? { status: "expired" }
          : null,
      );
    } catch {
      return { ...plan, status: "expired" };
    }
  };

  const readCounter = async (ref: TargetCounterRef): Promise<number> => {
    const c = await store.get<TargetCounterRecord>("target-counter", ref.id);
    return c ? c.value : 0;
  };

  /** Creates the counter row at plan time so the claim is always a pure compare-and-set. */
  const ensureCounter = async (ref: TargetCounterRef): Promise<number> => {
    const existing = await store.get<TargetCounterRecord>("target-counter", ref.id);
    if (existing) return existing.value;
    try {
      await store.put<TargetCounterRecord>("target-counter", {
        id: ref.id,
        version: 1,
        createdAt: clock(),
        target: ref.target,
        value: 0,
      });
    } catch (e) {
      if (!(isPortError(e) && e.code === "Exists")) throw e;
    }
    return readCounter(ref);
  };

  const vmCounter = (vmid: number): TargetCounterRef => ({
    id: counterId(adapter, vmid),
    target: { adapter, vmid },
  });

  const hv = async <T>(fn: () => Promise<T>): Promise<T> => {
    try {
      return await fn();
    } catch (e) {
      if (isPortError(e) && e.code === "Unreachable") {
        throw new GateError("unreachable", "hypervisor unreachable; try again");
      }
      throw e;
    }
  };

  const locate = async (vmid: number): Promise<Vm> => {
    const listed = (await hv(() => hypervisor.listVms())).find((v) => v.ref.vmid === vmid);
    if (!listed) throw new GateError("not-found", `no such VM: ${vmid}`);
    // The fingerprint always comes from getVm (see domain/fingerprint.ts).
    const vm = await hv(() => hypervisor.getVm(listed.ref));
    if (!vm) throw new GateError("not-found", `no such VM: ${vmid}`);
    return vm;
  };

  const snapshotExists = async (ref: VmRef, name: string): Promise<boolean> =>
    (await hv(() => hypervisor.listSnapshots(ref))).some((s) => s.name === name);

  // ---- input validation -----------------------------------------------------------------

  const snapshotName = (v: unknown, field = "name"): string => {
    if (typeof v !== "string" || !SNAPSHOT_NAME.test(v) || v.length > 40) {
      throw new GateError(
        "bad-input",
        `${field} must start with a letter, use letters, digits, - or _, at most 40 characters`,
      );
    }
    return v;
  };

  interface Prepared {
    readonly params: Record<string, unknown>;
    readonly steps: { kind: PlanAction; params: Record<string, unknown> }[];
    readonly checks: HypervisorAction[];
    readonly snapshotName: string | null;
    /** `snapshot.delete`: the names to delete; every one must exist (spec 050 D2). */
    readonly snapshotNames: readonly string[] | null;
  }

  /** The workload and storage actions belong to their own families; the VM family never sees them. */
  const workloadNotYet = (action: PlanAction): Error =>
    new Error(`${action} is not a VM action (it belongs to another action family)`);

  const prepare = (action: PlanAction, raw: Readonly<Record<string, unknown>>): Prepared => {
    switch (action) {
      case "workload.restart":
      case "workload.stop":
      case "storage.remount":
      case "drill.run":
      case "drill.cleanup":
      case "host.patch":
      case "stack.deploy":
      case "stack.rollback":
      case "vm.disk.grow":
      case "route.sync":
      case "dns.sync":
      case "iac.apply":
      case "ext.call":
      case "host.command":
      case "node.updates.refresh":
      case "cert.renew":
      case "network.scan":
      case "device.adopt":
      case "device.ignore":
        throw workloadNotYet(action);
      case "vm.start":
        return {
          params: {},
          steps: [{ kind: action, params: {} }],
          checks: [{ kind: action }],
          snapshotName: null,
          snapshotNames: null,
        };
      case "vm.shutdown":
      case "vm.reboot": {
        const p = timeoutParam(raw);
        return {
          params: p,
          steps: [{ kind: action, params: p }],
          checks: [{ kind: action, ...p }],
          snapshotName: null,
          snapshotNames: null,
        };
      }
      case "snapshot.create": {
        const name = snapshotName(raw.name);
        const description = raw.description ?? "";
        if (typeof description !== "string" || description.length > MAX_DESCRIPTION) {
          throw new GateError(
            "bad-input",
            `description must be text of at most ${MAX_DESCRIPTION} characters`,
          );
        }
        const includeMemory = raw.includeMemory ?? false;
        if (typeof includeMemory !== "boolean") {
          throw new GateError("bad-input", "includeMemory must be true or false");
        }
        const p = { name, description, includeMemory };
        return {
          params: p,
          steps: [{ kind: action, params: p }],
          checks: [{ kind: action, ...p }],
          snapshotName: null,
          snapshotNames: null,
        };
      }
      case "snapshot.rollback": {
        // The safety step in front of it is the guard's, added by planChange (spec 050 D3).
        const name = snapshotName(raw.name);
        return {
          params: { name },
          steps: [{ kind: "snapshot.rollback", params: { name } }],
          checks: [{ kind: "snapshot.rollback", name }],
          snapshotName: name,
          snapshotNames: null,
        };
      }
      case "snapshot.delete": {
        const names = raw.names;
        if (!Array.isArray(names) || names.length < 1 || names.length > MAX_DELETE_NAMES) {
          throw new GateError(
            "bad-input",
            `names must be a list of 1 to ${MAX_DELETE_NAMES} snapshot names`,
          );
        }
        const checked = names.map((n, i) => snapshotName(n, `names[${i}]`));
        if (new Set(checked).size !== checked.length) {
          throw new GateError("bad-input", "names must not repeat a snapshot name");
        }
        return {
          params: { names: checked },
          steps: checked.map((name) => ({ kind: "snapshot.delete" as const, params: { name } })),
          checks: checked.map((name) => ({ kind: "snapshot.delete" as const, name })),
          snapshotName: null,
          snapshotNames: checked,
        };
      }
      case "vm.backup": {
        // The target storage may come from the hypervisor's backup list, which needs the VM:
        // planChange finishes the plan with finishBackup() once the VM is located.
        const mode = raw.mode ?? "snapshot";
        if (mode !== "snapshot") {
          throw new GateError("bad-input", "mode must be snapshot");
        }
        const storage = backupStorageParam(raw.storage);
        const compress = backupCompressParam(raw.compress);
        const p = {
          ...(storage === undefined ? {} : { storage }),
          mode,
          ...(compress === undefined ? {} : { compress }),
        };
        return { params: p, steps: [], checks: [], snapshotName: null, snapshotNames: null };
      }
    }
  };

  const backupStorageParam = (v: unknown): string | undefined => {
    if (v === undefined) return undefined;
    if (typeof v !== "string" || !STORAGE_ID.test(v)) {
      throw new GateError(
        "bad-input",
        "storage must be a storage id: letters, digits, . - _, at most 100 characters",
      );
    }
    return v;
  };

  const backupCompressParam = (v: unknown): BackupCompress | undefined => {
    if (v === undefined) return undefined;
    if (v !== "zstd" && v !== "gzip" && v !== "lzo" && v !== "none") {
      throw new GateError("bad-input", "compress must be one of zstd, gzip, lzo, none");
    }
    return v;
  };

  interface BackupTarget {
    readonly prepared: Prepared;
    /** Size of the VM's newest successful backup; null when it has none or the size is unknown. */
    readonly lastSizeBytes: number | null;
    /** When the newest successful backup was taken; null when there is none. */
    readonly lastAt: Date | null;
    readonly hasPrevious: boolean;
  }

  /** Resolves the target storage (param, config, newest backup) and builds the backup step. */
  const finishBackup = async (vm: Vm, prepared: Prepared): Promise<BackupTarget> => {
    // Failed runs carry no storage (the adapter reports "(unknown)"), so only successes count.
    const mine = (await hv(() => hypervisor.listBackups()))
      .filter((b) => b.vmid === vm.ref.vmid && b.outcome === "ok")
      .sort((a, b) => b.at.getTime() - a.at.getTime());
    const newest = mine[0] ?? null;
    const storage =
      (prepared.params.storage as string | undefined) ??
      opts.backupDefaultStorage ??
      newest?.storage;
    if (storage === undefined) {
      throw new GateError(
        "precheck-failed",
        "no backup storage is known for this VM: name one in the plan or set a default storage",
      );
    }
    const compress =
      (prepared.params.compress as BackupCompress | undefined) ?? opts.backupCompress ?? "zstd";
    const p = { storage, mode: "snapshot" as const, compress };
    return {
      prepared: {
        params: p,
        steps: [{ kind: "vm.backup", params: p }],
        checks: [{ kind: "vm.backup", ...p }],
        snapshotName: null,
        snapshotNames: null,
      },
      lastSizeBytes: newest?.sizeBytes ?? null,
      lastAt: newest?.at ?? null,
      hasPrevious: newest !== null,
    };
  };

  const supported = (action: PlanAction): boolean => {
    const caps = hypervisor.capabilities();
    switch (action) {
      case "workload.restart":
      case "workload.stop":
      case "storage.remount":
      case "drill.run":
      case "drill.cleanup":
      case "host.patch":
      case "stack.deploy":
      case "stack.rollback":
      case "vm.disk.grow":
      case "route.sync":
      case "dns.sync":
      case "iac.apply":
      case "ext.call":
      case "host.command":
      case "node.updates.refresh":
      case "cert.renew":
      case "network.scan":
      case "device.adopt":
      case "device.ignore":
        return false;
      case "vm.start":
        return caps.power.start;
      case "vm.shutdown":
        return caps.power.shutdown;
      case "vm.reboot":
        return caps.power.reboot;
      case "snapshot.create":
        return caps.snapshots.create;
      case "snapshot.rollback":
        return caps.snapshots.rollback && caps.snapshots.create;
      case "snapshot.delete":
        return caps.snapshots.delete;
      case "vm.backup":
        return caps.backups.create;
    }
  };

  // ---- credentials (spec 115) -------------------------------------------------------------

  /** What an apply holds from the broker: the first credential (audited) and every one issued. */
  interface PlanCredentials {
    readonly first: IssuedCredential;
    current: IssuedCredential;
    readonly all: IssuedCredential[];
    readonly input: Parameters<CredentialService["issue"]>[0];
    revoked: boolean;
  }
  const planCredentials = new Map<string, PlanCredentials>();
  /** A credential this close to its end is replaced before the next write. */
  const REFRESH_MARGIN_MS = 30_000;
  const CREDENTIAL_TTL_CAP_SEC = 900;

  /**
   * The credential an apply asks for (D4): a VM plan's writes go to the hypervisor, so the broker
   * is asked for the plan's VM (and, for a backup, its target storage). Other plans write through
   * other adapters and ask for none. The lifetime is a step's deadline plus a minute, at most 15.
   */
  const credentialInputFor = (
    plan: PlanRecord,
  ): Parameters<CredentialService["issue"]>[0] | null => {
    const t = plan.target;
    if ((t.kind !== undefined && t.kind !== "vm") || plan.vmid === null) return null;
    const storages = plan.steps
      .filter((s) => s.kind === "vm.backup")
      .map((s) => (s.params as { storage?: unknown }).storage)
      .filter((x): x is string => typeof x === "string" && x !== "");
    const paths = [`/vms/${plan.vmid}`, ...[...new Set(storages)].map((x) => `/storage/${x}`)];
    return {
      kind: "proxmox",
      request: {
        target: { kind: "proxmox", paths },
        purpose: `${plan.action} on VM ${plan.vmid}`,
        planId: plan.id,
        ttlSeconds: Math.min(CREDENTIAL_TTL_CAP_SEC, Math.ceil(stepDeadlineMs / 1000) + 60),
      },
    };
  };

  /** The credential for the next write of an apply, replaced when it is about to end; none without one. */
  const credentialFor = async (planId: string): Promise<IssuedCredential | undefined> => {
    const held = planCredentials.get(planId);
    if (!held || held.revoked || !opts.credentials) return undefined;
    if (held.current.expiresAt.getTime() - clock().getTime() < REFRESH_MARGIN_MS) {
      const next = await opts.credentials.issue(held.input);
      if (next) {
        held.current = next;
        held.all.push(next);
      }
    }
    return held.current;
  };

  /** Ends every credential of an apply, once. The service never throws and audits a failure. */
  const revokeCredentials = async (planId: string): Promise<void> => {
    const held = planCredentials.get(planId);
    if (!held || held.revoked || !opts.credentials) return;
    held.revoked = true;
    for (const c of held.all) await opts.credentials.revoke(c, planId);
  };

  // ---- step runner ------------------------------------------------------------------------

  /** A VM plan's target, fingerprint and VM id; the VM family never holds a workload plan. */
  const vmOf = (plan: PlanRecord) => {
    if (
      isWorkloadTarget(plan.target) ||
      isMountTarget(plan.target) ||
      isDrillTarget(plan.target) ||
      isStackTarget(plan.target) ||
      isNetworkTarget(plan.target) ||
      isIacTarget(plan.target) ||
      isExtTarget(plan.target) ||
      isHostCommandTarget(plan.target) ||
      isNodeTarget(plan.target) ||
      isCertRenewalTarget(plan.target) ||
      isDiscoveryTarget(plan.target) ||
      plan.vmid === null
    ) {
      throw new Error(`plan ${plan.id} is not a VM plan`);
    }
    return { target: plan.target, fingerprint: plan.fingerprint as Fingerprint, vmid: plan.vmid };
  };

  const callStep = (
    ref: VmRef,
    step: PlanStep,
    credential?: IssuedCredential,
  ): Promise<TaskRef> => {
    const p = step.params as Record<string, unknown>;
    const w = credential ? { credential } : {};
    switch (step.kind) {
      case "workload.restart":
      case "workload.stop":
      case "storage.remount":
      case "drill.run":
      case "drill.cleanup":
      case "host.patch":
      case "hygiene.recollect":
      case "stack.deploy":
      case "stack.rollback":
      case "vm.disk.grow":
      case "route.sync":
      case "dns.sync":
      case "iac.apply":
      case "ext.call":
      case "host.command":
      case "node.updates.refresh":
      case "cert.renew":
      case "network.scan":
      case "device.adopt":
      case "device.ignore":
      case "drill.restore":
      case "drill.start":
      case "drill.check":
      case "drill.record":
      case "drill.teardown":
        throw workloadNotYet(step.kind as PlanAction);
      case "vm.start":
        return credential ? hypervisor.start(ref, w) : hypervisor.start(ref);
      case "vm.shutdown":
        return hypervisor.shutdown(
          ref,
          p.timeoutSec === undefined ? w : { ...w, timeoutSec: p.timeoutSec as number },
        );
      case "vm.reboot":
        return hypervisor.reboot(
          ref,
          p.timeoutSec === undefined ? w : { ...w, timeoutSec: p.timeoutSec as number },
        );
      case "snapshot.create":
        return hypervisor.createSnapshot(ref, {
          name: p.name as string,
          description: p.description as string,
          includeMemory: p.includeMemory as boolean,
          ...w,
        });
      case "snapshot.rollback":
        return hypervisor.rollback(ref, { name: p.name as string, ...w });
      case "snapshot.delete":
        return hypervisor.deleteSnapshot(ref, { name: p.name as string, ...w });
      case "vm.backup":
        return hypervisor.backup(ref, {
          storage: p.storage as string,
          mode: "snapshot",
          compress: p.compress as BackupCompress,
          ...w,
        });
    }
  };

  const setStep = (id: string, index: number, change: Partial<PlanStep>) =>
    update(id, (p) => ({
      steps: p.steps.map((s) => (s.index === index ? { ...s, ...change } : s)),
    }));

  /**
   * Captures the task log of one step with receive times (FR-002, FR-003). Holds the stored
   * record and the hypervisor position. Every error is swallowed: capture never changes an
   * apply's status or outcome, and the next call retries from the last stored position.
   */
  const makeCapture = (plan: PlanRecord, step: PlanStep, task: TaskRef) => {
    let rec: TaskLogRecord | null = null;
    let next = 0;
    return async (final: boolean): Promise<void> => {
      try {
        if (!hypervisor.capabilities().taskLog) return;
        let lines = rec?.lines ?? [];
        let cursor = rec?.cursor ?? 0;
        let truncated = rec?.truncated ?? false;
        // Read pages until the hypervisor has no new line, the cap is reached, a page does not
        // advance, or the safety bound is hit (FR-002). An error ends the call, storing nothing.
        let at: string | null = null;
        let pos = next;
        for (let pages = 0; !truncated && pages < TASK_LOG_MAX_PAGES_PER_CALL; pages++) {
          const page = await hypervisor.taskLog(task, { fromLine: pos });
          at ??= iso(); // one receive time for every line of this call
          const room = Math.max(0, taskLogMaxLines - lines.length);
          const kept = page.lines.slice(0, room);
          const dropped = page.lines.length - kept.length;
          if (kept.length > 0) {
            const stamp = at;
            lines = [
              ...lines,
              ...kept.map((l) => ({ n: l.n, text: redactSecrets(l.text), at: stamp })),
            ];
          }
          if (dropped > 0) truncated = true;
          // Position after the last stored line, so a reader can continue live from it.
          cursor = page.nextLine - dropped;
          if (page.lines.length === 0 || page.nextLine <= pos) break;
          pos = cursor;
        }
        const changed =
          lines.length !== (rec?.lines.length ?? 0) ||
          truncated !== (rec?.truncated ?? false) ||
          (final && !rec?.complete);
        if (!changed) {
          next = cursor;
          return;
        }
        const now = clock();
        const out: TaskLogRecord = {
          id: rec?.id ?? taskLogId(plan.id, step.index),
          version: (rec?.version ?? 0) + 1,
          createdAt: rec?.createdAt ?? now,
          updatedAt: now.toISOString(),
          planId: plan.id,
          step: step.index,
          taskRef: task,
          lines,
          cursor,
          complete: final || (rec?.complete ?? false),
          truncated,
        };
        if (rec) await store.compareAndSet("task-log", out.id, rec.version, out);
        else await store.put("task-log", out);
        rec = out;
        next = cursor;
      } catch {
        // swallowed on purpose
      }
    };
  };

  /** Runs one step to a final status. Never retries the action call itself. */
  const runVmStep = (plan: PlanRecord, step: PlanStep): Promise<PlanStep["status"]> =>
    followTask(plan, step, (ref, credential) => callStep(ref, step, credential));

  /** Starts one hypervisor task for a VM step and follows it to a final status. */
  const followTask = async (
    plan: PlanRecord,
    step: PlanStep,
    start: (ref: VmRef, credential?: IssuedCredential) => Promise<TaskRef>,
  ): Promise<PlanStep["status"]> => {
    const { target } = vmOf(plan);
    const ref: VmRef = { node: target.node, vmid: target.vmid };
    await setStep(plan.id, step.index, { status: "running", startedAt: iso() });
    let task: TaskRef;
    try {
      task = await start(ref, await credentialFor(plan.id));
    } catch (e) {
      // A refusal means it did not run; a timeout or lost connection means it may have. No
      // credential means no call was made.
      const status =
        e instanceof CredentialsUnavailableError ||
        (isPortError(e) && DEFINITE_FAILURES.has(e.code))
          ? "failed"
          : "unknown";
      await setStep(plan.id, step.index, { status, endedAt: iso(), message: errText(e) });
      return status;
    }
    await setStep(plan.id, step.index, { taskRef: task });
    const capture = makeCapture(plan, step, task);
    const deadline =
      clock().getTime() + (step.kind === "vm.backup" ? backupStepDeadlineMs : stepDeadlineMs);
    let lastError: string | null = null;
    while (clock().getTime() < deadline) {
      try {
        const st = await hypervisor.taskStatus(task);
        await capture(st.status !== "running");
        if (st.status !== "running") {
          const status = st.status === "ok" ? "succeeded" : "failed";
          await setStep(plan.id, step.index, {
            status,
            endedAt: iso(),
            message: st.exitMessage === null ? null : redactSecrets(st.exitMessage),
          });
          return status;
        }
      } catch (e) {
        lastError = errText(e); // status polling is a read; keep trying until the deadline
      }
      await sleep(pollMs);
    }
    await setStep(plan.id, step.index, {
      status: "unknown",
      endedAt: iso(),
      message: `task did not finish in time${lastError ? ` (${lastError})` : ""}`,
    });
    return "unknown";
  };

  const finish = async (caller: GateCaller, planId: string, fallbackMessage: string | null) => {
    const held = planCredentials.get(planId);
    planCredentials.delete(planId);
    const done = await update(planId, (p) => {
      const steps = p.steps.map((s) =>
        s.status === "pending" ? { ...s, status: "skipped" as const } : s,
      );
      const outcome = outcomeOf(steps);
      const last = [...steps].reverse().find((s) => s.message !== null);
      return {
        steps,
        status: "applied",
        outcome,
        outcomeMessage: fallbackMessage ?? last?.message ?? null,
      };
    });
    await audit
      .record({
        kind: "change",
        actor: caller.actor,
        surface: caller.surface,
        tool: "apply_change.outcome",
        target: { ...done.target },
        planId,
        outcome: done.outcome ?? "unknown",
        reason: done.outcomeMessage,
        ...(held ? { args: { credential: credentialAudit(held.first) } } : {}),
      })
      .catch(() => undefined); // the plan record already holds the outcome
    try {
      opts.onApplied?.(done);
    } catch {
      // a listener never affects the apply
    }
  };

  const runPlan = async (caller: GateCaller, plan: PlanRecord): Promise<void> => {
    try {
      const family = familyFor(plan.action);
      const always = family.alwaysRun ?? [];
      let halted = false;
      for (const step of plan.steps) {
        // After a step does not succeed, later steps stay pending → skipped, except the family's
        // always-run steps (spec 049), which still run.
        if (halted && !always.includes(step.kind)) continue;
        const status = await family.runStep(plan, step);
        if (status !== "succeeded") halted = true;
      }
      // Revoked before the plan reads applied: a finished apply holds no live credential.
      await revokeCredentials(plan.id);
      await finish(caller, plan.id, null);
    } catch (e) {
      await revokeCredentials(plan.id);
      planCredentials.delete(plan.id);
      // Never leave a plan applying because of an internal error: record unknown.
      await update(plan.id, (p) => ({
        steps: p.steps.map((s) =>
          s.status === "running"
            ? { ...s, status: "unknown" as const, endedAt: iso() }
            : s.status === "pending"
              ? { ...s, status: "skipped" as const }
              : s,
        ),
        status: "applied",
        outcome: "unknown",
        outcomeMessage: `internal error during apply: ${errText(e)}`,
      })).catch(() => undefined);
    }
  };

  // ---- authorization (spec 113) -----------------------------------------------------------

  /** Asks the authorization service; throws `authz.denied`. A no-op under `legacy` or without it. */
  const authorize = async (
    actor: Actor,
    action: AuthzAction,
    resource: string,
    context: AuthzContext,
  ): Promise<void> => {
    const authz = opts.authz;
    if (!authz?.enforcing) return;
    const d = await authz.check(actor, action, resource, { effect: "change", ...context });
    if (d.decision === "deny") throw authz.refusal(action, resource, d);
  };

  /** Destructive per the plan's own hint, or risky per the risk table (ADR-0041). */
  const isDestructive = (plan: PlanRecord): boolean =>
    plan.destructive || (opts.risk ?? RISKY_ACTIONS)[plan.action] === true;

  const planContext = async (
    plan: PlanRecord,
    actor: Actor,
    approving = false,
  ): Promise<AuthzContext> => {
    const destructive = isDestructive(plan);
    const proposedBySelf = actorKeyOf(plan.requestedBy) === actorKeyOf(actor);
    const base: AuthzContext = {
      effect: "change",
      destructive,
      reversible: !destructive,
      proposedBySelf,
      // A tainted plan's approval is decided with the taint too (spec 173 D7); a clean one adds nothing.
      ...(plan.taint ? { taint: "tainted" as const } : {}),
    };
    // ADR-0100 decision 6: the second-person rule holds only while another approver exists.
    if (approving && destructive && proposedBySelf && opts.authz?.enforcing) {
      return {
        ...base,
        otherApprovers: await opts.authz.otherApprovers(actor, planResourceKey(plan)),
      };
    }
    return base;
  };

  // ---- operations -------------------------------------------------------------------------

  /**
   * ADR-0131 decision 4: the one new allowance. A non-destructive `host.command` plan of a run is
   * approved by that run's approval only when the approval is live, the same operator gave it, and
   * it covers this step with the fingerprint of this very plan. Anything else is refused.
   */
  const checkRunApproval = async (
    plan: PlanRecord,
    actor: Actor,
    decisionOpts: DecisionOptions,
  ): Promise<void> => {
    const refuse = (why: string): never => {
      throw new GateError("bad-input", `the run's approval does not cover this plan: ${why}`);
    };
    const ref = decisionOpts.runApproval;
    if (!ref) return refuse("no run approval was named");
    if (plan.action !== "host.command" || plan.destructive || !isHostCommandTarget(plan.target)) {
      return refuse("it is not a command plan that can be covered");
    }
    if ((plan.warnings ?? []).length > 0) return refuse("the plan has a warning");
    const target = plan.target;
    if (target.runId !== ref.runId) return refuse("the plan belongs to another run");
    const run = await store.get<StoredRecord & { state: string; approval?: RunApprovalRecord }>(
      "runbook-run",
      ref.runId,
    );
    const approval = run?.approval;
    if (!run || run.state !== "open" || !approval || approval.id !== ref.approvalId) {
      return refuse("the run has no such approval");
    }
    if (!approvalIsLive(approval, clock())) return refuse("the approval is no longer live");
    if (
      actor.kind !== "operator" ||
      approval.by.subject !== actor.subject ||
      approval.by.issuer !== actor.issuer
    ) {
      return refuse("it was given by another operator");
    }
    const covered = approval.covers.find((c) => c.step === target.stepIndex);
    const planned = plan.fingerprint as { commandSha256?: string };
    if (
      !covered ||
      typeof planned.commandSha256 !== "string" ||
      covered.fingerprint !== coverFingerprint(target.entity, target.account, planned.commandSha256)
    ) {
      return refuse("the command, host or account is not the one approved");
    }
  };

  const decide = async (
    decision: "approve" | "reject",
    actor: Actor,
    displayName: string,
    id: string,
    planVersion: number,
    decisionOpts: DecisionOptions = {},
  ): Promise<PlanRecord> => {
    if (actor.kind !== "operator") {
      throw new GateError("not-operator", "only an operator can approve or reject a plan");
    }
    const plan = await withExpiry(await load(id));
    await authorize(
      actor,
      decision === "approve" ? "plan.approve" : "plan.reject",
      planResourceKey(plan),
      await planContext(plan, actor, decision === "approve"),
    );
    // A destructive plan its proposer approves, because no other approver exists (ADR-0100 D6).
    const selfApproved =
      decision === "approve" &&
      opts.authz?.enforcing === true &&
      isDestructive(plan) &&
      actorKeyOf(plan.requestedBy) === actorKeyOf(actor);
    // ADR-0022 item 8: a destructive plan is approved on the plan page only.
    if (decision === "approve" && decisionOpts.via === "chat" && plan.destructive) {
      throw new GateError("bad-input", "a destructive plan can be approved only on the plan page");
    }
    if (decision === "reject" && decisionOpts.via === "runbook-run") {
      throw new GateError("bad-input", "a run approval covers approvals only");
    }
    if (decision === "approve" && decisionOpts.via === "runbook-run") {
      await checkRunApproval(plan, actor, decisionOpts);
    }
    if (plan.status === "expired") throw new GateError("expired", "plan has expired");
    if (plan.status !== "pending") {
      throw new GateError("not-pending", `plan is ${plan.status}, not pending`);
    }
    // Spec 173 D8: a plan the guard tainted needs the full approval, on the plan page, by an
    // operator who saw the reasons. Every other path (chat, Approve and run, a run approval) is
    // refused here, because this is the one function every approval goes through.
    if (
      decision === "approve" &&
      plan.taint !== undefined &&
      (decisionOpts.via === "chat" ||
        decisionOpts.via === "runbook-run" ||
        decisionOpts.reviewedTaint !== true)
    ) {
      throw new GateError(
        "plan.taint-not-reviewed",
        "the guard flagged this plan; open the plan page to review and approve it",
      );
    }
    if (plan.version !== planVersion) {
      throw new GateError("stale-version", "the plan changed since it was shown; reload it");
    }
    // Spec 081 D10 and D11: every warning of the plan must be named. The plan page is the only
    // caller that sends the codes; a chat approval is refused, and so is any other path that does
    // not name them, because this is the one function every approval goes through.
    const warnings = decision === "approve" ? (plan.warnings ?? []) : [];
    if (warnings.length > 0) {
      if (decisionOpts.via === "chat") {
        throw new GateError(
          "plan.warning-not-overridden",
          "this plan has a warning that can be overridden only on the plan page",
        );
      }
      const given = new Set(decisionOpts.overrideWarnings ?? []);
      const missing = warnings.filter((w) => !given.has(w.code));
      if (missing.length > 0) {
        throw new GateError(
          "plan.warning-not-overridden",
          `override the warning to approve this plan: ${missing.map((w) => w.code).join(", ")}`,
        );
      }
    }
    const approval: ApprovalRecord = {
      id: newId("approval"),
      version: 1,
      createdAt: clock(),
      planId: id,
      decision,
      operator: { subject: actor.subject, issuer: actor.issuer, displayName },
      planVersion,
      decidedAt: iso(),
      ...(decisionOpts.via === undefined ? {} : { via: decisionOpts.via }),
      ...(decisionOpts.via === "runbook-run" && decisionOpts.runApproval
        ? { runApprovalId: decisionOpts.runApproval.approvalId }
        : {}),
      ...(warnings.length > 0 ? { overriddenWarnings: warnings.map((w) => w.code) } : {}),
      ...(selfApproved ? { selfApproved: true, selfApprovedReason: SELF_APPROVAL_REASON } : {}),
    };
    const next = {
      ...plan,
      status: decision === "approve" ? "approved" : "rejected",
      approvalId: approval.id,
      version: plan.version + 1,
      updatedAt: iso(),
    } as PlanRecord;
    try {
      await store.transact(async (tx) => {
        await tx.compareAndSet("plan", id, planVersion, next as PlanRecord & StoredRecord);
        await tx.put("approval", approval);
      });
    } catch (e) {
      if (isPortError(e) && e.code === "VersionConflict") {
        throw new GateError("stale-version", "the plan changed since it was shown; reload it");
      }
      throw e;
    }
    return next;
  };

  // ---- the VM family: the gate's original handling, behind the family interface ----------------

  const vmFamily: ActionFamily = {
    noun: "VM",
    owns: (action) =>
      !action.startsWith("workload.") &&
      !action.startsWith("storage.") &&
      !action.startsWith("drill.") &&
      !action.startsWith("host.") &&
      !action.startsWith("stack.") &&
      action !== "vm.disk.grow" &&
      !action.startsWith("route.") &&
      !action.startsWith("iac.") &&
      !action.startsWith("dns.") &&
      !action.startsWith("ext.") &&
      !action.startsWith("node.") &&
      !action.startsWith("cert.") &&
      !action.startsWith("network.") &&
      !action.startsWith("device."),

    async plan(input: PlanInput): Promise<PlannedChange> {
      const action = input.action;
      const vmid = input.vmid;
      if (vmid === undefined || !Number.isInteger(vmid) || vmid < 1) {
        throw new GateError("bad-input", "vmid must be a positive integer");
      }
      if (!supported(action)) {
        throw new GateError("unsupported", `${action} is not supported by the ${adapter} adapter`);
      }
      let prepared = prepare(action, input.params ?? {});
      const vm = await locate(vmid);
      let backupTarget: BackupTarget | null = null;
      let backupDisks: BackupPlanDisks | undefined;
      let backupEstimate: BackupEstimateView | undefined;
      const warnings: PlanWarning[] = [];
      if (action === "vm.backup") {
        backupTarget = await finishBackup(vm, prepared);
        prepared = backupTarget.prepared;
        // Spec 081 D4 and D6: a listed disk without the mark refuses the plan before the adapter's
        // own checks, so the reason names the entry and the command. The facts hold no device path.
        const facts = hypervisor.backupDisks
          ? await hv(() =>
              (hypervisor.backupDisks as NonNullable<typeof hypervisor.backupDisks>)(vm.ref),
            )
          : null;
        if (facts !== null) {
          const entries = (await opts.backupSkip?.entriesFor(vm.ref.vmid)) ?? [];
          const refusal = skipRefusal(vm.ref.vmid, entries, facts);
          if (refusal !== null) throw new GateError("precheck-failed", redactSecrets(refusal));
          backupDisks = planDisks(entries, facts);
        }
        backupEstimate =
          estimateBackup(backupDisks?.included ?? null, backupTarget.lastSizeBytes) ?? undefined;
        const limit = opts.backupWarnBytes ?? 0;
        if (limit > 0 && backupEstimate !== undefined && backupEstimate.bytes > limit) {
          warnings.push({
            code: BACKUP_TOO_BIG,
            message: `The backup is estimated at ${gb(backupEstimate.bytes)}, above the limit of ${gb(limit)}.`,
          });
        }
      }
      if (
        prepared.snapshotName !== null &&
        !(await snapshotExists(vm.ref, prepared.snapshotName))
      ) {
        throw new GateError(
          "precheck-failed",
          `no snapshot named ${prepared.snapshotName} on this VM`,
        );
      }
      for (const name of prepared.snapshotNames ?? []) {
        if (!(await snapshotExists(vm.ref, name))) {
          throw new GateError("precheck-failed", `no snapshot named ${name} on this VM`);
        }
      }
      if (
        action === "snapshot.create" &&
        (await snapshotExists(vm.ref, prepared.params.name as string))
      ) {
        throw new GateError(
          "precheck-failed",
          `a snapshot named ${prepared.params.name} already exists`,
        );
      }
      for (const check of prepared.checks) {
        const r = await hv(() => hypervisor.precheck(vm.ref, check));
        if (!r.ok) throw new GateError("precheck-failed", redactSecrets(r.reason));
      }
      let expectedResult: string;
      let rollbackSnapshot: { takenAt: Date; includesMemory: boolean } | null = null;
      switch (action) {
        case "workload.restart":
        case "workload.stop":
        case "storage.remount":
        case "drill.run":
        case "drill.cleanup":
        case "host.patch":
        case "stack.deploy":
        case "stack.rollback":
        case "vm.disk.grow":
        case "route.sync":
        case "dns.sync":
        case "iac.apply":
        case "ext.call":
        case "host.command":
        case "node.updates.refresh":
        case "cert.renew":
        case "network.scan":
        case "device.adopt":
        case "device.ignore":
          throw workloadNotYet(action);
        case "vm.start":
          expectedResult = "The VM will be running.";
          break;
        case "vm.shutdown":
          expectedResult =
            "The guest OS is asked to shut down; the VM will be stopped. If the guest ignores the request, the task fails and the VM keeps running.";
          break;
        case "vm.reboot":
          expectedResult = "The guest OS restarts; the VM will be running again.";
          break;
        case "snapshot.create":
          expectedResult = `A snapshot named ${prepared.params.name as string} will exist${prepared.params.includeMemory ? ", including memory state" : ""}.`;
          break;
        case "snapshot.rollback": {
          const target = (await hv(() => hypervisor.listSnapshots(vm.ref))).find(
            (s) => s.name === prepared.snapshotName,
          );
          rollbackSnapshot = target ?? null;
          expectedResult = target?.includesMemory
            ? `The VM returns to ${prepared.snapshotName} and resumes running (the snapshot holds memory state). Its current state is lost except for the safety snapshot.`
            : `The VM returns to ${prepared.snapshotName} and will be stopped; start it afterwards. Its current state is lost except for the safety snapshot.`;
          break;
        }
        case "snapshot.delete": {
          const names = prepared.snapshotNames ?? [];
          expectedResult = `${names.length === 1 ? `Snapshot ${names[0]} is` : `Snapshots ${names.join(", ")} are`} deleted from the VM. What they hold is lost: a deleted snapshot cannot be restored.`;
          break;
        }
        case "vm.backup":
          expectedResult = `VM ${vm.name} (${vm.ref.vmid}) will be backed up to storage ${prepared.params.storage as string} in snapshot mode, ${compressText(prepared.params.compress as BackupCompress)}; the VM keeps running. ${lastBackupText(backupTarget)} ${estimateText(backupEstimate)}`;
          break;
      }
      const counter = await ensureCounter(vmCounter(vmid));
      const steps = prepared.steps.map((s, i) => newStep(i, s.kind, s.params));
      return {
        target: { adapter, node: vm.ref.node, vmid: vm.ref.vmid, name: vm.name },
        vmid: vm.ref.vmid,
        params: prepared.params,
        steps,
        fingerprint: captureFingerprint(
          vm,
          counter,
          prepared.snapshotName === null && prepared.snapshotNames === null ? null : true,
        ),
        destructive: action === "snapshot.rollback" || action === "snapshot.delete",
        expectedResult,
        brief: vmBrief({
          action,
          vmName: vm.name,
          vmid: vm.ref.vmid,
          status: vm.status,
          params: prepared.params,
          timeZone,
          snapshot: rollbackSnapshot,
          lastBackup:
            backupTarget?.lastAt != null
              ? { at: backupTarget.lastAt, sizeBytes: backupTarget.lastSizeBytes }
              : null,
          ...(backupEstimate ? { estimate: backupEstimate } : {}),
        }),
        ...(backupDisks ? { backupDisks } : {}),
        ...(backupEstimate ? { backupEstimate } : {}),
        ...(warnings.length > 0 ? { warnings } : {}),
      };
    },

    counterOf: (plan) => vmCounter(vmOf(plan).vmid),

    async currentFingerprint(plan) {
      const { target, fingerprint, vmid } = vmOf(plan);
      const ref: VmRef = { node: target.node, vmid: target.vmid };
      const vm = await hv(() => hypervisor.getVm(ref));
      if (!vm) return null;
      // Rollback: its snapshot exists. Delete: every name still exists, so one that has gone is drift.
      let snap: boolean | null = null;
      if (fingerprint.snapshotPresent !== null) {
        const names =
          plan.action === "snapshot.delete"
            ? ((plan.params.names as string[] | undefined) ?? [])
            : [plan.params.name as string];
        const present = new Set((await hv(() => hypervisor.listSnapshots(ref))).map((x) => x.name));
        snap = names.every((n) => present.has(n));
      }
      return captureFingerprint(vm, await readCounter(vmCounter(vmid)), snap);
    },

    driftFields: (planned, current) =>
      driftFields(planned as Fingerprint, current as Fingerprint | null),
    runStep: (plan, step) => runVmStep(plan, step),
  };

  const kit: GateKit = {
    store,
    clock,
    iso,
    stepDeadlineMs,
    timeZone,
    readCounter,
    ensureCounter,
    setStep,
    errText,
  };
  /**
   * The risky-action guard puts a VM step (`snapshot.create`) in front of a family's own steps. A
   * family that is not the VM family hands that step to the VM family to run (spec 063), so it
   * knows nothing about the guard.
   */
  const withVmGuardStep = (family: ActionFamily): ActionFamily => ({
    ...family,
    runStep: (plan, step) =>
      step.kind === "snapshot.create" ? vmFamily.runStep(plan, step) : family.runStep(plan, step),
  });
  const families: ActionFamily[] = [
    createWorkloadFamily(kit, opts.runtimes ?? new Map()),
    createStorageFamily(kit, opts.storage),
    ...(opts.drill ? [createDrillFamily(kit, { ...opts.drill, hypervisor, adapter })] : []),
    createDiskFamily(kit, {
      hypervisor,
      adapter,
      ceilingGiB: opts.diskCeilingGiB,
      locate,
      hv,
      counter: vmCounter,
      follow: followTask,
    }),
    ...(opts.hostPatch
      ? [withVmGuardStep(createHostFamily(kit, { ...opts.hostPatch, hypervisor, adapter }))]
      : []),
    ...(opts.stack ? [createStackFamily(kit, opts.stack, opts.runtimes ?? new Map())] : []),
    ...(opts.network ? [createNetworkFamily(kit, opts.network)] : []),
    ...(opts.iac ? [createIacFamily(kit, opts.iac)] : []),
    ...(opts.ext ? [createExtFamily(kit, opts.ext)] : []),
    ...(opts.hostCommand ? [createHostCommandFamily(kit, opts.hostCommand)] : []),
    ...(opts.housekeeping
      ? [createHousekeepingFamily(kit, { ...opts.housekeeping, adapter })]
      : []),
    ...(opts.cert ? [createCertFamily(kit, opts.cert)] : []),
    ...(opts.discovery ? [createDiscoveryFamily(kit, opts.discovery)] : []),
    vmFamily,
  ];
  const familyFor = (action: PlanAction): ActionFamily => {
    const found = families.find((f) => f.owns(action));
    if (found) return found;
    if (action.startsWith("drill.")) {
      throw new GateError("unsupported", "restore drills are not configured");
    }
    if (isDiscoveryPlanAction(action)) {
      throw new GateError(
        "unsupported",
        "network discovery is off (set IP_DISCOVERY_FILE); docs/discovery.md",
      );
    }
    if (action === "cert.renew") {
      throw new GateError(
        "unsupported",
        "certificate renewal is off (set IP_CERT_RENEWAL); docs/cert-renewal.md",
      );
    }
    if (action === "host.command") {
      throw new GateError(
        "unsupported",
        "host commands are off (set IP_RUNBOOK_COMMANDS); docs/runbooks.md",
      );
    }
    if (action.startsWith("host.")) {
      throw new GateError("unsupported", "host patching is not configured");
    }
    if (action.startsWith("route.") || action.startsWith("dns.")) {
      throw new GateError(
        "unsupported",
        "proxy routes and DNS records are not configured (set IP_NETWORK_FILE)",
      );
    }
    if (action.startsWith("iac.")) {
      throw new GateError("unsupported", "applying IaC changes is not configured");
    }
    if (action.startsWith("node.")) {
      throw new GateError(
        "unsupported",
        "host housekeeping is not configured (set IP_HOUSEKEEPING)",
      );
    }
    if (action.startsWith("ext.")) {
      throw new GateError("unsupported", "pass-through tools are not configured");
    }
    if (action.startsWith("stack.")) {
      throw new GateError("unsupported", "stack deploys are not configured (set IP_DEPLOY_FILE)");
    }
    return vmFamily;
  };

  /** The blast radius of a planned target; null when none is wired or the computation failed. */
  const radiusOf = async (
    action: PlanAction,
    target: PlanRecord["target"],
    entities: readonly string[] = [],
  ): Promise<BlastRadiusView | null> => {
    // An IaC apply names no catalog entity; its blast radius is not computed (spec 076 D).
    if (isIacTarget(target)) return null;
    if (isNetworkTarget(target)) {
      // The services behind the changed routes or names (spec 074): one radius per service, merged.
      const fn = opts.blastRadius;
      if (!fn || entities.length === 0) return null;
      const views: BlastRadiusView[] = [];
      for (const e of entities.slice(0, 10)) {
        try {
          views.push(await fn(e, action));
        } catch {
          // a service the graph lacks adds nothing
        }
      }
      return mergeRadii(views);
    }
    // A drill target is a disposable restore VM, not an entity of the map: no radius (D20).
    if (
      !opts.blastRadius ||
      isDrillTarget(target) ||
      isMountTarget(target) ||
      isExtTarget(target) ||
      isHostCommandTarget(target) ||
      isNodeTarget(target) ||
      isCertRenewalTarget(target) ||
      isDiscoveryTarget(target)
    ) {
      return null;
    }
    const entity = isWorkloadTarget(target)
      ? `workload:${target.host}/${target.workloadId}`
      : isStackTarget(target)
        ? `stack:${target.host}/${target.stack}`
        : `vm:${target.vmid}`;
    try {
      return await opts.blastRadius(entity, action);
    } catch {
      return null;
    }
  };

  // ---- the risky-action guard (spec 050 D3) ------------------------------------------------------

  const risk = opts.risk ?? RISKY_ACTIONS;
  const NO_SAFETY_SNAPSHOT =
    "this change needs a safety snapshot, and the hypervisor cannot take one";

  /** Refuses a risky action that cannot be guarded, before anything is planned. */
  const guardable = (action: PlanAction): void => {
    // Only a VM can take a snapshot today; a risky workload or drill action is refused until one can.
    if (
      isWorkloadPlanAction(action) ||
      isStoragePlanAction(action) ||
      isDrillPlanAction(action) ||
      isStackPlanAction(action) ||
      isNetworkPlanAction(action) ||
      isIacPlanAction(action) ||
      isExtPlanAction(action) ||
      isHostCommandPlanAction(action) ||
      isHousekeepingPlanAction(action) ||
      isCertRenewPlanAction(action) ||
      isDiscoveryPlanAction(action) ||
      !hypervisor.capabilities().snapshots.create
    ) {
      throw new GateError("unsupported", NO_SAFETY_SNAPSHOT);
    }
  };

  /** Puts the safety snapshot step in front of a risky plan's steps, prechecked like any step. */
  const withSafetyStep = async (planned: PlannedChange, planId: string): Promise<PlannedChange> => {
    const t = planned.target;
    if (
      isWorkloadTarget(t) ||
      isDrillTarget(t) ||
      isStackTarget(t) ||
      isMountTarget(t) ||
      isNetworkTarget(t) ||
      isIacTarget(t) ||
      isExtTarget(t) ||
      isHostCommandTarget(t) ||
      isNodeTarget(t) ||
      isCertRenewalTarget(t) ||
      isDiscoveryTarget(t)
    )
      throw new GateError("unsupported", NO_SAFETY_SNAPSHOT);
    const safety = {
      name: `${SAFETY_SNAPSHOT_PREFIX}${randomBytes(4).toString("hex")}`,
      description: safetySnapshotDescription(planId),
      includeMemory: false,
    };
    const r = await hv(() =>
      hypervisor.precheck({ node: t.node, vmid: t.vmid }, { kind: "snapshot.create", ...safety }),
    );
    if (!r.ok) throw new GateError("precheck-failed", redactSecrets(r.reason));
    const b = planned.brief;
    return {
      ...planned,
      brief:
        b.facts.length < 6
          ? {
              ...b,
              facts: [
                ...b.facts,
                { label: "Safety", value: "A snapshot is taken first", detail: safety.name },
              ],
            }
          : b,
      steps: [
        newStep(0, "snapshot.create", safety),
        ...planned.steps.map((s) => ({ ...s, index: s.index + 1 })),
      ],
      expectedResult: /safety snapshot/.test(planned.expectedResult)
        ? planned.expectedResult
        : `${planned.expectedResult} A safety snapshot (${safety.name}) is taken first.`,
    };
  };

  const gate: Gate = {
    async planChange(caller, input) {
      if (!(PLAN_ACTIONS as readonly string[]).includes(input.action)) {
        throw new GateError("bad-input", `action must be one of ${PLAN_ACTIONS.join(", ")}`);
      }
      const action = input.action as PlanAction;
      // A command changes a host: only an operator, through a runbook run, plans one (ADR-0075).
      if (isHostCommandPlanAction(action) && caller.actor.kind !== "operator") {
        throw new GateError(
          "not-operator",
          "only an operator's runbook run can plan a host command",
        );
      }
      await authorize(caller.actor, "plan.propose", resourceKeyOfInput(input), {
        effect: "change",
        reversible: true,
        // The turn's taint is part of every decision in it (spec 173 D7).
        ...(caller.taint ? { taint: "tainted" as const } : {}),
      });
      const id = newId("plan");
      const risky = risk[action] === true;
      if (risky) guardable(action);
      const built = await familyFor(action).plan({ ...input, action }, id);
      const planned = risky ? await withSafetyStep(built, id) : built;
      const now = clock();
      const blastRadius = await radiusOf(action, planned.target, planned.blastEntities);
      const plan: PlanRecord = {
        id,
        version: 1,
        createdAt: now,
        action,
        target: planned.target,
        vmid: planned.vmid,
        params: planned.params,
        requestedBy: caller.actor,
        fingerprint: planned.fingerprint,
        steps: [...planned.steps],
        destructive: planned.destructive,
        expectedResult: planned.expectedResult,
        brief: planned.brief,
        status: "pending",
        expiresAt: new Date(now.getTime() + ttl * 60_000).toISOString(),
        updatedAt: now.toISOString(),
        approvalId: null,
        outcome: null,
        outcomeMessage: null,
        ...(blastRadius ? { blastRadius } : {}),
        ...(planned.previews ? { previews: planned.previews } : {}),
        ...(planned.backupDisks ? { backupDisks: planned.backupDisks } : {}),
        ...(planned.backupEstimate ? { backupEstimate: planned.backupEstimate } : {}),
        ...(planned.warnings && planned.warnings.length > 0 ? { warnings: planned.warnings } : {}),
        ...(caller.taint ? { taint: caller.taint } : {}),
      };
      await store.put("plan", plan as PlanRecord & StoredRecord);
      return plan;
    },

    async taintPlan(id, taint) {
      // Never lowered: a plan already tainted keeps its reasons and gains the new ones.
      return update(id, (p) => {
        if (p.taint !== undefined && p.taint.reasons.length >= taint.reasons.length) return null;
        return { taint };
      });
    },

    async getPlan(id) {
      return withExpiry(await load(id));
    },

    async listPlans(filter, page) {
      // Live statuses and expired depend on the clock, so they are filtered after the query.
      const byStored = filter.status && !["pending", "approved", "expired"].includes(filter.status);
      const where: Record<string, string | number> = {};
      if (filter.vmid !== undefined) where.vmid = filter.vmid;
      if (byStored && filter.status) where.status = filter.status;
      const res = await store.query<PlanRecord & StoredRecord>(
        "plan",
        {
          ...(filter.from ? { from: filter.from } : {}),
          ...(filter.to ? { to: filter.to } : {}),
          where,
        },
        page,
      );
      const now = clock();
      const items = res.items
        .map((p) => ({ ...p, status: effectiveStatus(p, now) }) as PlanRecord)
        .filter((p) => !filter.status || p.status === filter.status);
      return { items, nextCursor: res.nextCursor };
    },

    async isSoleApprover(actor, plan) {
      if (!opts.authz?.enforcing || actor.kind !== "operator" || plan.status !== "pending") {
        return false;
      }
      if (!isDestructive(plan) || actorKeyOf(plan.requestedBy) !== actorKeyOf(actor)) return false;
      return (await opts.authz.otherApprovers(actor, planResourceKey(plan))) === 0;
    },

    approve: (actor, displayName, id, planVersion, o) =>
      decide("approve", actor, displayName, id, planVersion, o),
    reject: (actor, displayName, id, planVersion, o) =>
      decide("reject", actor, displayName, id, planVersion, o),

    async applyChange(caller, id, applyOpts = {}) {
      const waitSec = Math.min(Math.max(applyOpts.waitSec ?? DEFAULT_WAIT_SEC, 0), MAX_WAIT_SEC);
      const plan = await withExpiry(await load(id));
      // A host command changes a host: an operator applies it (ADR-0075).
      if (isHostCommandPlanAction(plan.action) && caller.actor.kind !== "operator") {
        throw new GateError("not-operator", "only an operator can apply a host command");
      }
      // A scan sends probes onto the network: an operator applies it (ADR-0120).
      if (isNetworkScanPlanAction(plan.action) && caller.actor.kind !== "operator") {
        throw new GateError("not-operator", "only an operator can apply a network scan");
      }
      // A renewal runs commands on a host: an operator applies it (ADR-0094).
      if (isCertRenewPlanAction(plan.action) && caller.actor.kind !== "operator") {
        throw new GateError("not-operator", "only an operator can apply a certificate renewal");
      }
      // A deploy changes a host: an operator applies it. An agent may plan one, never apply it.
      if (isStackPlanAction(plan.action) && caller.actor.kind !== "operator") {
        throw new GateError("not-operator", "only an operator can apply a deploy");
      }
      // A sync changes a proxy or a DNS server: an operator applies it (spec 074 FR-003).
      if (isNetworkPlanAction(plan.action) && caller.actor.kind !== "operator") {
        throw new GateError("not-operator", "only an operator can apply a route or DNS sync");
      }
      // An apply changes the hypervisor through IaC: an operator applies it (spec 076).
      if (isIacPlanAction(plan.action) && caller.actor.kind !== "operator") {
        throw new GateError("not-operator", "only an operator can apply IaC changes");
      }
      await authorize(
        caller.actor,
        "plan.apply",
        planResourceKey(plan),
        await planContext(plan, caller.actor),
      );
      const refusal = applyRefusal(plan.status);
      if (refusal) throw refusal;

      // Fresh drift check immediately before the claim (no write to the target yet).
      const family = familyFor(plan.action);
      const current = await family.currentFingerprint(plan);
      const drift = family.driftFields(plan.fingerprint, current);
      if (drift.length > 0) {
        const message = `the target changed since the plan was made (${drift.join(", ")})`;
        await update(id, (p) =>
          p.status === "approved" ? { status: "invalid", outcomeMessage: message } : null,
        );
        throw new GateError("drift", message);
      }

      // Claim: plan approved→applying and target counter n→n+1, in one transaction.
      const counter = family.counterOf(plan);
      let claimed: PlanRecord;
      try {
        claimed = await store.transact(async (tx) => {
          const p = await tx.get<PlanRecord & StoredRecord>("plan", id);
          if (!p || p.version !== plan.version || effectiveStatus(p, clock()) !== "approved") {
            throw new ClaimLost("plan");
          }
          const next = {
            ...p,
            status: "applying",
            version: p.version + 1,
            updatedAt: iso(),
          } as PlanRecord;
          try {
            await tx.compareAndSet("plan", id, p.version, next as PlanRecord & StoredRecord);
          } catch (e) {
            if (isPortError(e) && e.code === "VersionConflict") throw new ClaimLost("plan");
            throw e;
          }
          const c = await tx.get<TargetCounterRecord>("target-counter", counter.id);
          const expected = plan.fingerprint.targetCounter;
          if ((c ? c.value : 0) !== expected) throw new ClaimLost("counter");
          try {
            if (c) {
              await tx.compareAndSet("target-counter", counter.id, c.version, {
                ...c,
                value: expected + 1,
                version: c.version + 1,
              });
            } else {
              await tx.put<TargetCounterRecord>("target-counter", {
                id: counter.id,
                version: 1,
                createdAt: clock(),
                target: counter.target,
                value: expected + 1,
              });
            }
          } catch (e) {
            if (isPortError(e) && (e.code === "VersionConflict" || e.code === "Exists")) {
              throw new ClaimLost("counter");
            }
            throw e;
          }
          return next;
        });
      } catch (e) {
        if (!(e instanceof ClaimLost)) throw e;
        if (e.which === "counter") {
          const message = `another change was applied to this ${family.noun} since the plan was made`;
          await update(id, (p) =>
            p.status === "approved" ? { status: "invalid", outcomeMessage: message } : null,
          );
          throw new GateError("invalid", message);
        }
        const now = await withExpiry(await load(id));
        throw (
          applyRefusal(now.status) ??
          new GateError("already-claimed", "plan is already being applied")
        );
      }

      // Spec 115: a short-lived credential for this apply, before any write. Fail closed: when the
      // broker cannot issue, nothing runs and the plan ends failed with `credentials.unavailable`.
      const wanted = opts.credentials ? credentialInputFor(claimed) : null;
      if (opts.credentials && wanted) {
        let issued: IssuedCredential | null = null;
        let unavailable: string | null = null;
        try {
          issued = await opts.credentials.issue(wanted);
        } catch (e) {
          unavailable =
            e instanceof CredentialsUnavailableError
              ? e.message
              : "the credential broker could not issue a credential";
        }
        if (unavailable !== null) {
          const message = `credentials.unavailable: ${unavailable}; no change was made`;
          const failed = await update(id, (p) => ({
            steps: p.steps.map((s) => ({ ...s, status: "skipped" as const })),
            status: "applied",
            outcome: "failed",
            outcomeMessage: message,
          }));
          await audit
            .record({
              actor: caller.actor,
              surface: caller.surface,
              tool: "apply_change.outcome",
              kind: "change",
              target: { ...failed.target },
              planId: id,
              outcome: "failed",
              reason: message,
            })
            .catch(() => undefined);
          try {
            opts.onApplied?.(failed);
          } catch {
            // a listener never affects the apply
          }
          return failed;
        }
        if (issued) {
          planCredentials.set(id, {
            first: issued,
            current: issued,
            all: [issued],
            input: wanted,
            revoked: false,
          });
        }
      }

      // Intent entry before any hypervisor call; without it, no change is made.
      try {
        const held = planCredentials.get(id);
        await audit.record({
          kind: "change",
          actor: caller.actor,
          surface: caller.surface,
          tool: "apply_change.intent",
          target: { ...claimed.target },
          args: {
            action: claimed.action,
            params: claimed.params,
            ...(held ? { credential: credentialAudit(held.first) } : {}),
          },
          planId: id,
          outcome: "allowed",
        });
      } catch {
        await revokeCredentials(id);
        planCredentials.delete(id);
        return update(id, (p) => ({
          steps: p.steps.map((s) => ({ ...s, status: "skipped" as const })),
          status: "applied",
          outcome: "failed",
          outcomeMessage: "the audit log was unavailable; no change was made",
        }));
      }

      const run = runPlan(caller, claimed).finally(() => running.delete(id));
      running.set(id, run);
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([
        run,
        new Promise<void>((resolve) => {
          timer = setTimeout(resolve, waitSec * 1000);
          timer.unref?.();
        }),
      ]);
      clearTimeout(timer);
      return load(id);
    },

    async taskLog(id, logOpts = {}) {
      const plan = await load(id);
      const fromLine = logOpts.fromLine ?? 0;
      const withTask = plan.steps.filter((s) => s.taskRef !== null);
      const step =
        logOpts.step === undefined
          ? withTask[withTask.length - 1]
          : plan.steps.find((s) => s.index === logOpts.step);
      if (!step || step.taskRef === null) {
        return { lines: [], nextLine: fromLine, truncated: false };
      }
      const taskRef = step.taskRef;
      // A stack step streams into the stored log itself (spec 058); the hypervisor knows no such task.
      if (isStackTarget(plan.target)) {
        const rec = await store.get<TaskLogRecord>("task-log", taskLogId(plan.id, step.index));
        const stored = (rec?.lines ?? [])
          .slice(fromLine)
          .map((l) => ({ n: l.n, text: l.text, at: l.at }));
        return {
          lines: stored,
          nextLine: fromLine + stored.length,
          truncated: rec?.truncated ?? false,
        };
      }
      const live = async (from: number) => {
        const page = await hv(() => hypervisor.taskLog(taskRef, { fromLine: from }));
        return {
          lines: page.lines.map((l) => ({ n: l.n, text: redactSecrets(l.text), at: null })),
          nextLine: page.nextLine,
        };
      };
      const rec = await store.get<TaskLogRecord>("task-log", taskLogId(plan.id, step.index));
      // A running step is being captured: serve stored (timed) lines only, so a reader never
      // sees an untimed live line that the capture would later store with a time (FR-001).
      if (step.status === "running" && hypervisor.capabilities().taskLog) {
        if (!rec) return { lines: [], nextLine: fromLine, truncated: false };
        const timed = rec.lines.slice(fromLine).map((l) => ({ n: l.n, text: l.text, at: l.at }));
        return { lines: timed, nextLine: fromLine + timed.length, truncated: rec.truncated };
      }
      if (!rec) return { ...(await live(fromLine)), truncated: false };
      // Served cursor space: stored lines by position, then live lines past the stored cursor.
      const stored = rec.lines.slice(fromLine).map((l) => ({ n: l.n, text: l.text, at: l.at }));
      if (stored.length > 0 || (rec.complete && !rec.truncated)) {
        return { lines: stored, nextLine: fromLine + stored.length, truncated: rec.truncated };
      }
      const page = await live(rec.cursor + (fromLine - rec.lines.length));
      return {
        lines: page.lines,
        nextLine: rec.lines.length + (page.nextLine - rec.cursor),
        truncated: rec.truncated,
      };
    },

    async recover() {
      let count = 0;
      let cursor: string | undefined;
      do {
        const page = await store.query<PlanRecord & StoredRecord>(
          "plan",
          { where: { status: "applying" } },
          { limit: 100, ...(cursor ? { cursor } : {}) },
        );
        for (const p of page.items) {
          // A family's always-run steps (spec 049) are not closed here: they run again below. They
          // are idempotent by contract (a target already gone is not an error), so this is safe.
          const always = familyFor(p.action).alwaysRun ?? [];
          const done = await update(p.id, (cur) =>
            cur.status !== "applying"
              ? null
              : {
                  steps: cur.steps.map((s) =>
                    always.includes(s.kind) && (s.status === "running" || s.status === "pending")
                      ? { ...s, status: "pending" as const }
                      : s.status === "running"
                        ? { ...s, status: "unknown" as const }
                        : s.status === "pending"
                          ? { ...s, status: "skipped" as const }
                          : s,
                  ),
                  status: "applied",
                  outcome: "unknown",
                  outcomeMessage: `infra-plane restarted while this plan was applying; check the ${familyFor(cur.action).noun} and plan again`,
                },
          );
          if (done.status === "applied" && done.outcome === "unknown") {
            count++;
            const family = familyFor(done.action);
            for (const step of done.steps) {
              if (step.status !== "pending" || !always.includes(step.kind)) continue;
              try {
                await family.runStep(done, step);
              } catch {
                await setStep(done.id, step.index, { status: "unknown", endedAt: iso() }).catch(
                  () => undefined,
                );
              }
            }
            await family.recovered?.(done);
            await audit.record({
              kind: "change",
              actor: { kind: "system" },
              surface: "system",
              tool: "gate.recover",
              target: { ...done.target },
              planId: done.id,
              outcome: "unknown",
              reason: done.outcomeMessage,
            });
          }
        }
        cursor = page.nextCursor ?? undefined;
      } while (cursor);
      return count;
    },

    async idle() {
      while (running.size > 0) await Promise.allSettled([...running.values()]);
    },
  };
  return gate;
};
