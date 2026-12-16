// The restore-drill action family (spec 049, ADR-0040): `drill.run` restores a backup of one VM
// into a throwaway target, checks it, records a restore proof and removes the target; `drill.cleanup`
// removes a throwaway target a drill left behind. Both sit behind the write gate, so the operator
// approves each one. The family never touches the VM it drills: it only creates and removes its own
// targets, which the port keeps inside its pool and marks.
//
// The steps of `drill.run`: restore, start, check, record, teardown. The teardown is the family's
// always-run step: the gate runs it even when an earlier step did not succeed. A failed check makes
// the proof "failed" but not the step, so the proof is still recorded. A failed restore or start
// records no proof and fails the plan, after the teardown.
import { SERVICE_SUBJECT } from "@infra-plane/contracts";
import {
  type DrillFingerprint,
  drillDriftFields,
  type PlanFingerprint,
} from "../domain/fingerprint.js";
import {
  GateError,
  newStep,
  type PlanRecord,
  type PlanStep,
  type StepKind,
} from "../domain/plan.js";
import { redactSecrets } from "../domain/redact.js";
import type { RecordProofInput, RestoreProof } from "../domain/restore-proof.js";
import type {
  DrillArchiveBackup,
  DrillArchivePort,
  DrillArchiveStore,
  DrillCheck,
  DrillCheckResult,
  DrillTarget,
  DrillTargetPort,
  DrillVmBackup,
} from "../ports/drill-target.js";
import { isPortError } from "../ports/errors.js";
import type { HypervisorBackup, HypervisorPort } from "../ports/hypervisor.js";
import type { BackupService } from "./backups.js";
import { wordsBackup, wordsDuration } from "./brief-words.js";
import { describeCheck, isExecCheck, isRequired, labelOfCheck } from "./drills/checks.js";
import {
  describeUnpackTools,
  SAFE_PATH_NAME,
  SUPPORTED_ARCHIVE_SUFFIXES,
  unpackDriverFor,
} from "./drills/unpack.js";
import type {
  ActionFamily,
  GateKit,
  PlanInput,
  PlannedChange,
  TargetCounterRef,
} from "./gate-family.js";

/** The checks a drill of one subject runs, frozen into the plan at plan time. */
export interface DrillChecks {
  readonly checks: readonly DrillCheck[];
  /** How long the boot and guest-agent checks wait. */
  readonly bootTimeoutSec: number;
}

/** What the drill family needs besides the gate's kit. */
export interface DrillGateOptions {
  /** The VM adapter; absent when only archive drills are configured (spec 082 D1). */
  readonly port?: DrillTargetPort;
  /** The archive adapter, the store the plan reads archives from, and the size limit. */
  readonly archive?: {
    readonly port: DrillArchivePort;
    readonly store: Pick<DrillArchiveStore, "describe">;
    readonly maxBytes: number;
  };
  /** The declared checks of a subject (`vm:<vmid>` or `service:<name>`). */
  readonly checksFor: (subject: string) => DrillChecks;
  readonly backups: Pick<BackupService, "state" | "recordDrillProof"> &
    Partial<Pick<BackupService, "runs">>;
  /**
   * Resolves a secret reference (`secret.env`) at apply time (spec 067 D4). Undefined or empty
   * means "not set". Absent: no reference resolves.
   */
  readonly resolveSecret?: (name: string) => string | undefined;
}

/** The step kinds the gate runs after a halt (spec 049 D4). */
export const DRILL_ALWAYS_RUN: readonly StepKind[] = ["drill.teardown"];

/** What `drill.restore` writes into its step message, and later steps read. */
export interface DrillRestoreMessage {
  readonly targetId: string;
  readonly label: string;
}

/** The longest a step message of the drill family may be. */
const MESSAGE_LIMIT = 4000;
const DETAIL_LIMIT = 200;
const EVIDENCE_LIMIT = 1024;
const BACKUP_ID_MAX = 2000;

const RESTORE = 0;
const CHECK = 2;

const runCounter = (vmid: number): TargetCounterRef => ({
  id: `urn:infra-plane:target-counter:drill:vm:${vmid}`,
  target: { kind: "drill", vmid },
});

const subjectCounter = (subject: string): TargetCounterRef => ({
  id: `urn:infra-plane:target-counter:drill:subject:${encodeURIComponent(subject)}`,
  target: { kind: "drill", subject },
});

const GIB = 1024 ** 3;
const MIB = 1024 ** 2;
const sizeText = (bytes: number): string =>
  bytes >= GIB
    ? `${(bytes / GIB).toFixed(1)} GB`
    : bytes >= MIB
      ? `${(bytes / MIB).toFixed(1)} MB`
      : `${bytes} bytes`;

/** True for a plan of a service subject (spec 082): its params name the subject. */
const isServicePlan = (plan: Pick<PlanRecord, "action" | "params">): boolean =>
  plan.action === "drill.run" && typeof plan.params.subject === "string";

const cleanupCounter = (targetId: string): TargetCounterRef => ({
  id: `urn:infra-plane:target-counter:drill:target:${encodeURIComponent(targetId)}`,
  target: { kind: "drill", targetId },
});

/** Backups a drill may restore: completed, and not failed by the hypervisor's own verification. */
const restorable = (b: HypervisorBackup): boolean =>
  b.outcome === "ok" && b.verification !== "failed";

const parseJson = (text: string | null | undefined): unknown => {
  if (text === null || text === undefined) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

/** The target the restore step wrote, or null when the restore never produced one. */
export const restoreTargetOf = (plan: Pick<PlanRecord, "steps">): DrillRestoreMessage | null => {
  const step = plan.steps.find((s) => s.kind === "drill.restore");
  const v = parseJson(step?.message) as Partial<DrillRestoreMessage> | null;
  return v && typeof v.targetId === "string" && typeof v.label === "string"
    ? { targetId: v.targetId, label: v.label }
    : null;
};

interface StoredCheck {
  readonly check: DrillCheck;
  readonly status: DrillCheckResult["status"];
  readonly detail: string;
  readonly evidence?: string;
}

/** The results the check step stored, or null when it never ran. */
export const checkResultsOf = (plan: Pick<PlanRecord, "steps">): StoredCheck[] | null => {
  const step = plan.steps.find((s) => s.kind === "drill.check");
  const v = parseJson(step?.message) as { results?: unknown } | null;
  return v && Array.isArray(v.results) ? (v.results as StoredCheck[]) : null;
};

/** The checks as bounded JSON: evidence is dropped first, then details, when too long. */
const boundedResults = (
  results: readonly DrillCheckResult[],
  secrets: readonly string[],
): string => {
  const scrub = (t: string): string => {
    let out = redactSecrets(t);
    for (const v of secrets) if (v !== "") out = out.split(v).join("[redacted]");
    return out;
  };
  const cut = results.map((r) => ({
    check: r.check,
    status: r.status,
    detail: scrub(r.detail).slice(0, DETAIL_LIMIT),
    ...(r.evidence === undefined ? {} : { evidence: scrub(r.evidence).slice(0, EVIDENCE_LIMIT) }),
  }));
  const full = JSON.stringify({ results: cut });
  if (full.length <= MESSAGE_LIMIT) return full;
  const noEvidence = JSON.stringify({ results: cut.map(({ evidence: _e, ...r }) => r) });
  if (noEvidence.length <= MESSAGE_LIMIT) return noEvidence;
  return JSON.stringify({
    results: cut.map(({ evidence: _e, ...r }) => ({ ...r, detail: "" })),
  }).slice(0, MESSAGE_LIMIT);
};

export const createDrillFamily = (
  kit: GateKit,
  opts: DrillGateOptions & {
    readonly hypervisor: HypervisorPort;
    /** The adapter name the plan target records (the hypervisor's). */
    readonly adapter: string;
  },
): ActionFamily => {
  const { hypervisor } = opts;
  const vmPort = (): DrillTargetPort => {
    if (!opts.port) {
      throw new GateError(
        "unsupported",
        "VM restore drills are not configured (set IP_DRILL); this gate only runs archive drills",
      );
    }
    return opts.port;
  };
  const archive = (): NonNullable<DrillGateOptions["archive"]> => {
    if (!opts.archive) {
      throw new GateError(
        "unsupported",
        "service drills are not configured (set IP_DRILL_ARCHIVE)",
      );
    }
    return opts.archive;
  };
  /** The adapter a stored plan's steps run through. */
  const portOf = (plan: PlanRecord): DrillTargetPort =>
    isServicePlan(plan) || plan.params.pool === "archive" ? archive().port : vmPort();

  const hv = async <T>(fn: () => Promise<T>): Promise<T> => {
    try {
      return await fn();
    } catch (e) {
      if (isPortError(e, "Unreachable")) {
        throw new GateError("unreachable", "hypervisor unreachable; try again");
      }
      throw e;
    }
  };

  const pool = async <T>(fn: () => Promise<T>): Promise<T> => {
    try {
      return await fn();
    } catch (e) {
      if (isPortError(e, "Unreachable")) {
        throw new GateError("unreachable", "the drill target adapter is unreachable; try again");
      }
      throw e;
    }
  };

  /** How long the newest finished drill of a VM took, from its plan's steps; null when unknown. */
  const lastDrillMs = async (vmid: number): Promise<number | null> => {
    try {
      const page = await kit.store.query<PlanRecord & { id: string; version: number }>(
        "plan",
        { where: { vmid } },
        { limit: 200 },
      );
      const done = page.items
        .filter((p) => p.action === "drill.run" && p.status === "applied")
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
      for (const p of done) {
        const starts = p.steps.map((s) => s.startedAt).filter((x): x is string => x !== null);
        const ends = p.steps.map((s) => s.endedAt).filter((x): x is string => x !== null);
        if (starts.length === 0 || ends.length === 0) continue;
        const ms =
          Math.max(...ends.map((x) => Date.parse(x))) -
          Math.min(...starts.map((x) => Date.parse(x)));
        if (Number.isFinite(ms) && ms > 0) return ms;
      }
    } catch {
      // The duration is a courtesy; a store hiccup leaves it unknown.
    }
    return null;
  };

  const backupSource = (): string => {
    const s = opts.backups.state().sources.find((x) => x.kind === "hypervisor");
    if (!s) {
      throw new GateError(
        "precheck-failed",
        "no hypervisor backup source is configured, so a drill has no backup to restore",
      );
    }
    return s.name;
  };

  const planRun = async (input: PlanInput): Promise<PlannedChange> => {
    const port = vmPort();
    const vmid = input.vmid;
    if (vmid === undefined || !Number.isInteger(vmid) || vmid < 1) {
      throw new GateError("bad-input", "vmid must be a positive integer");
    }
    const raw = input.params ?? {};
    const wanted = raw.backupId;
    if (
      wanted !== undefined &&
      (typeof wanted !== "string" || wanted === "" || wanted.length > BACKUP_ID_MAX)
    ) {
      throw new GateError("bad-input", "backupId must be the id of a backup of this VM");
    }
    if (!port.capabilities().sources.includes("hypervisor-vm")) {
      throw new GateError(
        "unsupported",
        `the ${port.kind} drill adapter cannot restore hypervisor VM backups`,
      );
    }
    const vm = (await hv(() => hypervisor.listVms())).find((v) => v.ref.vmid === vmid);
    if (!vm) throw new GateError("not-found", `no such VM: ${vmid}`);
    const mine = (await hv(() => hypervisor.listBackups()))
      .filter((b) => b.vmid === vmid)
      .sort((a, b) => b.at.getTime() - a.at.getTime());
    let backup: HypervisorBackup | undefined;
    if (wanted !== undefined) {
      backup = mine.find((b) => b.id === wanted);
      if (!backup) {
        throw new GateError("precheck-failed", `VM ${vmid} has no backup ${wanted}`);
      }
      if (!restorable(backup)) {
        throw new GateError(
          "precheck-failed",
          `backup ${wanted} cannot be restored: it did not complete, or the hypervisor reports its verification failed`,
        );
      }
    } else {
      backup = mine.find(restorable);
      if (!backup) {
        throw new GateError(
          "precheck-failed",
          `VM ${vmid} has no restorable backup: a drill needs a completed backup that has not failed verification`,
        );
      }
    }
    const source = backupSource();
    if (!port.capabilities().exec && opts.checksFor(`vm:${vmid}`).checks.some(isExecCheck)) {
      throw new GateError(
        "unsupported",
        `the ${port.kind} drill adapter cannot run commands in the guest, so the declared command, http and database checks cannot run`,
      );
    }
    if (!(await pool(() => port.hasFreeId()))) {
      throw new GateError("precheck-failed", "no free drill VM id: the pool is full");
    }
    // Spec 140: the temporary VM id is chosen now, shown in the brief and used by apply.
    const targetId = port.freeId
      ? await pool(() => port.freeId?.() ?? Promise.resolve(null))
      : null;
    if (port.freeId && targetId === null) {
      throw new GateError("precheck-failed", "no free drill VM id: the pool is full");
    }
    const lastMs = await lastDrillMs(vmid);
    const subject = `vm:${vmid}`;
    const { checks, bootTimeoutSec } = opts.checksFor(subject);
    const counter = await kit.ensureCounter(runCounter(vmid));
    const restoreSpec: DrillVmBackup = {
      kind: "hypervisor-vm",
      id: backup.id,
      vmid,
      node: backup.node,
      storage: backup.storage,
    };
    const params = {
      backupId: backup.id,
      backupSource: source,
      bootTimeoutSec,
      checks,
      ...(targetId === null ? {} : { targetId }),
    };
    const names = checks
      .map((c) => (isExecCheck(c) ? describeCheck(c) : labelOfCheck(c)))
      .join("; ");
    return {
      target: { adapter: opts.adapter, node: vm.ref.node, vmid, name: vm.name },
      vmid,
      params,
      steps: [
        newStep(0, "drill.restore", {
          backup: restoreSpec,
          ...(targetId === null ? {} : { targetId }),
        }),
        newStep(1, "drill.start", {}),
        newStep(2, "drill.check", { checks, bootTimeoutSec }),
        newStep(3, "drill.record", {
          subject,
          backupSource: source,
          backupId: backup.id,
          backupAt: backup.at.toISOString(),
        }),
        newStep(4, "drill.teardown", {}),
      ],
      fingerprint: {
        backupId: backup.id,
        backupExists: true,
        targetCounter: counter,
        ...(targetId === null ? {} : { targetFree: true }),
      },
      destructive: false,
      brief: {
        title: `Restore drill of ${vm.name}`,
        sentence: `Restores a backup of ${vm.name} into a temporary VM, checks that it boots and runs its ${checks.length === 1 ? "check" : "checks"}, records the result and removes the temporary VM.`,
        facts: [
          {
            label: "Backup",
            value: wordsBackup(backup.at, backup.sizeBytes ?? null, kit.timeZone),
            detail: backup.id,
          },
          {
            label: "Restores into",
            value:
              targetId === null ? "A temporary VM in the drill pool" : `Temporary VM ${targetId}`,
            detail: "Drill pool, network off",
          },
          { label: "Touches", value: `Nothing on ${vm.name}` },
          {
            label: "Takes",
            value:
              lastMs === null
                ? "Not known yet; there is no earlier drill"
                : `About ${wordsDuration(lastMs)}`,
            ...(lastMs === null ? {} : { detail: `The last drill took ${wordsDuration(lastMs)}` }),
          },
          {
            label: "Leaves",
            value: "A restore proof. The temporary VM is removed at the end.",
          },
        ],
      },
      expectedResult:
        `Backup ${backup.id} of ${vm.name} (VM ${vmid}) is restored into a throwaway VM from the ` +
        `drill pool, with its network links down, and started. These checks run: ${names}. A restore ` +
        `proof is recorded, passed or failed, and the throwaway VM is removed with its disks. ` +
        `${vm.name} itself is not touched.`,
    };
  };

  /** The archive backups of a service, newest first. */
  const archiveBackupsOf = (subject: string) => {
    const state = opts.backups.state();
    const sources = new Set(state.sources.filter((x) => x.kind === "archive").map((x) => x.name));
    const all =
      opts.backups.runs?.().runs ??
      state.subjects.find((x) => x.subject.key === subject)?.recent ??
      [];
    return all
      .filter((b) => b.subject === subject && sources.has(b.sourceName))
      .sort((a, b) => b.at.getTime() - a.at.getTime());
  };

  const planRunService = async (input: PlanInput, planId: string): Promise<PlannedChange> => {
    const a = archive();
    const raw = input.params ?? {};
    const subject = raw.subject;
    if (typeof subject !== "string" || !SERVICE_SUBJECT.test(subject)) {
      throw new GateError("bad-input", "params.subject must be service:<name>");
    }
    if (input.vmid !== undefined || input.host !== undefined || input.workloadId !== undefined) {
      throw new GateError("bad-input", "a service drill takes params.subject, not a VM or host");
    }
    const wanted = raw.backupId;
    if (
      wanted !== undefined &&
      (typeof wanted !== "string" || wanted === "" || wanted.length > BACKUP_ID_MAX)
    ) {
      throw new GateError("bad-input", "backupId must be the id of an archive of this service");
    }
    const service = subject.slice("service:".length);
    if (!a.port.capabilities().sources.includes("archive")) {
      throw new GateError(
        "unsupported",
        `the ${a.port.kind} drill adapter cannot restore archives`,
      );
    }
    const mine = archiveBackupsOf(subject);
    const verified = (b: (typeof mine)[number]): boolean =>
      b.outcome === "ok" && b.verification.state === "verified";
    let backup: (typeof mine)[number] | undefined;
    if (wanted !== undefined) {
      backup = mine.find((b) => b.id === wanted);
      if (!backup) throw new GateError("precheck-failed", `${service} has no archive ${wanted}`);
      if (!verified(backup)) {
        throw new GateError(
          "precheck-failed",
          `archive ${wanted} cannot be restored: it is unfinished, or its checksum sidecar is missing or did not match`,
        );
      }
    } else {
      backup = mine.find(verified);
      if (!backup) {
        throw new GateError(
          "precheck-failed",
          `${service} has no verified archive: a drill needs an archive whose checksum sidecar matches`,
        );
      }
    }
    const slash = backup.id.indexOf("/");
    const file = slash < 0 ? "" : backup.id.slice(slash + 1);
    if (!SAFE_PATH_NAME.test(file)) {
      throw new GateError(
        "precheck-failed",
        `archive ${backup.id} has a file name a drill does not accept (letters, digits and . _ + - only)`,
      );
    }
    const driver = unpackDriverFor(file);
    if (!driver) {
      throw new GateError(
        "unsupported",
        `no unpack driver reads ${file} (supported: ${SUPPORTED_ARCHIVE_SUFFIXES.join(", ")})`,
      );
    }
    const info = await pool(() => a.store.describe(service, file));
    if (!info) {
      throw new GateError(
        "precheck-failed",
        `the archive file ${backup.id} or its checksum sidecar cannot be read`,
      );
    }
    if (info.sizeBytes > a.maxBytes) {
      throw new GateError(
        "precheck-failed",
        `archive ${backup.id} is ${sizeText(info.sizeBytes)}, above the limit of ${Math.round((a.maxBytes / GIB) * 10) / 10} GB (IP_DRILL_ARCHIVE_MAX_GB)`,
      );
    }
    const { checks, bootTimeoutSec } = opts.checksFor(subject);
    const caps = a.port.capabilities();
    for (const c of checks) {
      if (!caps.checks.includes(c.kind) || (isExecCheck(c) && !caps.exec)) {
        throw new GateError(
          "unsupported",
          `the ${a.port.kind} drill adapter cannot run ${c.kind} checks`,
        );
      }
    }
    const source = backup.sourceName;
    const counter = await kit.ensureCounter(subjectCounter(subject));
    const where = a.port.location();
    const folder = `${where.base}/drill-${planId}`;
    const restoreSpec: DrillArchiveBackup = {
      kind: "archive",
      id: backup.id,
      service,
      file,
      sizeBytes: info.sizeBytes,
      sha256: info.sha256,
    };
    const names = checks
      .map((c) => (isExecCheck(c) ? describeCheck(c) : labelOfCheck(c)))
      .join("; ");
    return {
      target: { kind: "drill", targetId: subject, name: service, vmid: null, subject },
      vmid: null,
      params: { subject, backupId: backup.id, backupSource: source, bootTimeoutSec, checks },
      steps: [
        newStep(0, "drill.restore", { backup: restoreSpec }),
        newStep(1, "drill.start", {}),
        newStep(2, "drill.check", { checks, bootTimeoutSec }),
        newStep(3, "drill.record", {
          subject,
          backupSource: source,
          backupId: backup.id,
          backupAt: backup.at.toISOString(),
        }),
        newStep(4, "drill.teardown", {}),
      ],
      fingerprint: {
        backupId: backup.id,
        backupExists: true,
        targetCounter: counter,
        archiveSize: info.sizeBytes,
        archiveSha256: info.sha256,
      },
      destructive: false,
      brief: {
        title: `Restore drill of ${service}`,
        sentence: `Unpacks the chosen archive of ${service} into a scratch folder on the drill host, checks it and removes the folder.`,
        facts: [
          {
            label: "Archive",
            value: wordsBackup(backup.at, info.sizeBytes, kit.timeZone),
            detail: file,
          },
          { label: "Unpacks into", value: `A scratch folder on ${where.host}`, detail: folder },
          { label: "Touches", value: `Nothing of ${service}; no service is started` },
          { label: "Checks", value: `${checks.length} declared`, detail: names },
          { label: "Leaves", value: "A restore proof. The folder is removed at the end." },
        ],
      },
      expectedResult:
        `Archive ${file} of ${service} (${sizeText(info.sizeBytes)}) is copied to the scratch folder ` +
        `${folder} on the drill host ${where.host}, checked against its checksum, and unpacked with ` +
        `${describeUnpackTools(driver)}. These checks run: ${names}. A restore proof is recorded, ` +
        `passed or failed, and the folder is removed. No service is started. ${service} itself is not touched.`,
    };
  };

  const planCleanup = async (input: PlanInput): Promise<PlannedChange> => {
    if (input.vmid !== undefined || input.host !== undefined || input.workloadId !== undefined) {
      throw new GateError("bad-input", "drill.cleanup takes params.targetId only");
    }
    const targetId = input.params?.targetId;
    if (typeof targetId !== "string" || targetId === "" || targetId.length > 100) {
      throw new GateError("bad-input", "targetId must be the id of a drill target");
    }
    let which: "vm" | "archive" = "vm";
    let left: DrillTarget | undefined;
    if (opts.port) {
      left = (await pool(() => vmPort().listLeftovers())).find((t) => t.id === targetId);
    }
    if (!left && opts.archive) {
      left = (await pool(() => opts.archive?.port.listLeftovers() ?? Promise.resolve([]))).find(
        (t) => t.id === targetId,
      );
      if (left) which = "archive";
    }
    if (!left) {
      throw new GateError(
        "precheck-failed",
        `no drill target ${targetId} is left in the pool; there is nothing to clean up`,
      );
    }
    const counter = await kit.ensureCounter(cleanupCounter(targetId));
    return {
      target: { kind: "drill", targetId: left.id, name: left.label, vmid: null },
      vmid: null,
      params: which === "archive" ? { targetId: left.id, pool: which } : { targetId: left.id },
      steps: [newStep(0, "drill.teardown", { targetId: left.id, label: left.label })],
      fingerprint: { backupId: null, backupExists: false, targetCounter: counter },
      destructive: false,
      brief: {
        title:
          which === "archive"
            ? `Remove a leftover scratch folder`
            : `Remove a leftover temporary VM`,
        sentence:
          which === "archive"
            ? `Removes the scratch folder ${left.label} that an earlier drill left on the drill host.`
            : `Stops and removes the temporary VM ${left.label} that an earlier drill left behind, with its disks.`,
        facts: [
          {
            label: which === "archive" ? "Folder" : "Temporary VM",
            value: left.label,
            detail: left.id,
          },
          { label: "Left by", value: "An earlier restore drill" },
          {
            label: "Removes",
            value: which === "archive" ? "The folder and what it holds" : "The VM and its disks",
          },
          {
            label: "Safe because",
            value: "Only a target in the drill pool that carries the drill marker can be removed",
          },
        ],
      },
      expectedResult:
        which === "archive"
          ? `The scratch folder ${left.label} left by a drill is removed from the drill host. Only a folder directly under the drill base that carries the drill marker can be removed.`
          : `The throwaway VM ${left.label} left by a drill is stopped and removed with its disks. Only a VM in the drill pool that carries the drill marker can be removed.`,
    };
  };

  const stepStatusOf = (e: unknown): PlanStep["status"] =>
    isPortError(e) &&
    ["Conflict", "Forbidden", "Invalid", "NotFound", "Unsupported"].includes(e.code)
      ? "failed"
      : "unknown";

  /** Writes a step's final status and message, and returns the status. */
  const finish = async (
    plan: PlanRecord,
    step: PlanStep,
    status: PlanStep["status"],
    message: string,
  ): Promise<PlanStep["status"]> => {
    await kit.setStep(plan.id, step.index, {
      status,
      endedAt: kit.iso(),
      message: message.slice(0, MESSAGE_LIMIT),
    });
    return status;
  };

  /** The plan as the store holds it now: the steps already run carry their messages. */
  const fresh = async (plan: PlanRecord): Promise<PlanRecord> =>
    (await kit.store.get<PlanRecord & { id: string; version: number }>("plan", plan.id)) ?? plan;

  const runRecord = async (plan: PlanRecord, step: PlanStep): Promise<PlanStep["status"]> => {
    const now = await fresh(plan);
    const target = restoreTargetOf(now);
    const results = checkResultsOf(now);
    if (!target || !results) {
      return finish(plan, step, "failed", "no check results to record");
    }
    const p = step.params as {
      subject: string;
      backupSource: string;
      backupId: string;
    };
    // A failed advisory check is listed and does not fail the proof (spec 067 D6).
    const passed =
      results.length > 0 && results.every((r) => r.status === "passed" || !isRequired(r.check));
    const input: RecordProofInput = {
      backupSourceName: p.backupSource,
      backupId: p.backupId,
      performedAt: kit.clock(),
      restoredTo: target.label,
      checks: results
        .map(
          (r) => `${labelOfCheck(r.check)}: ${r.status}${isRequired(r.check) ? "" : " (advisory)"}`,
        )
        .join("\n"),
      outcome: passed ? "passed" : "failed",
      evidence: results
        .map(
          (r) =>
            `${labelOfCheck(r.check)}: ${r.detail}${r.evidence ? `\n${r.evidence.replace(/^/gm, "  ")}` : ""}`,
        )
        .join("\n"),
    };
    let proof: RestoreProof;
    try {
      proof = await opts.backups.recordDrillProof(plan.id, p.subject, input);
    } catch (e) {
      return finish(plan, step, "failed", `the proof was not recorded: ${kit.errText(e)}`);
    }
    return finish(plan, step, "succeeded", `proof ${proof.outcome}: ${proof.id}`);
  };

  return {
    noun: "drill",
    owns: (action) => action === "drill.run" || action === "drill.cleanup",
    alwaysRun: DRILL_ALWAYS_RUN,

    plan: (input, planId) =>
      input.action === "drill.cleanup"
        ? planCleanup(input)
        : input.vmid === undefined && input.params?.subject !== undefined
          ? planRunService(input, planId)
          : planRun(input),

    counterOf(plan) {
      if (plan.action === "drill.cleanup") {
        return cleanupCounter(String((plan.params as { targetId?: unknown }).targetId));
      }
      if (isServicePlan(plan)) return subjectCounter(String(plan.params.subject));
      if (plan.vmid === null) throw new Error(`plan ${plan.id} is not a drill plan`);
      return runCounter(plan.vmid);
    },

    async currentFingerprint(plan): Promise<PlanFingerprint | null> {
      const counter = await kit.readCounter(this.counterOf(plan));
      const planned = plan.fingerprint as DrillFingerprint;
      if (planned.backupId === null) {
        return { backupId: null, backupExists: false, targetCounter: counter };
      }
      if (isServicePlan(plan)) {
        const id = planned.backupId;
        const slash = id.indexOf("/");
        const a = archive();
        const info = await pool(() => a.store.describe(id.slice(0, slash), id.slice(slash + 1)));
        return {
          backupId: id,
          backupExists: info !== null,
          targetCounter: counter,
          archiveSize: info?.sizeBytes ?? null,
          archiveSha256: info?.sha256 ?? null,
        };
      }
      const exists = (await hv(() => hypervisor.listBackups())).some(
        (b) => b.id === planned.backupId,
      );
      // Spec 140: the temporary VM id the plan names must still be free, or the plan drifts.
      const port = opts.port;
      const wanted = typeof plan.params.targetId === "string" ? plan.params.targetId : null;
      const free =
        planned.targetFree === undefined || wanted === null || !port?.isIdFree
          ? undefined
          : await pool(() => port.isIdFree?.(wanted) ?? Promise.resolve(true));
      return {
        backupId: planned.backupId,
        backupExists: exists,
        targetCounter: counter,
        ...(free === undefined ? {} : { targetFree: free }),
      };
    },

    driftFields: (planned, current) =>
      drillDriftFields(planned as DrillFingerprint, current as DrillFingerprint | null),

    async runStep(plan, step) {
      await kit.setStep(plan.id, step.index, { status: "running", startedAt: kit.iso() });
      const live = await fresh(plan);
      switch (step.kind) {
        case "drill.restore": {
          const sp = step.params as {
            backup: DrillVmBackup | DrillArchiveBackup;
            targetId?: string;
          };
          const backup = sp.backup;
          try {
            const t = await portOf(plan).prepare(backup, {
              planId: plan.id,
              ...(sp.targetId === undefined ? {} : { targetId: sp.targetId }),
            });
            const msg: DrillRestoreMessage = { targetId: t.id, label: t.label };
            return finish(plan, step, "succeeded", JSON.stringify(msg));
          } catch (e) {
            return finish(plan, step, stepStatusOf(e), `restore failed: ${kit.errText(e)}`);
          }
        }
        case "drill.start": {
          const target = restoreTargetOf(live);
          if (!target) return finish(plan, step, "failed", "there is no drill target to start");
          try {
            await portOf(plan).start({ id: target.targetId, label: target.label });
            return finish(plan, step, "succeeded", `started ${target.label}`);
          } catch (e) {
            return finish(plan, step, stepStatusOf(e), `start failed: ${kit.errText(e)}`);
          }
        }
        case "drill.check": {
          const target = restoreTargetOf(live);
          if (!target) return finish(plan, step, "failed", "there is no drill target to check");
          const p = step.params as { checks: DrillCheck[]; bootTimeoutSec: number };
          const deadline = new Date(kit.clock().getTime() + p.bootTimeoutSec * 1000);
          // Secret references resolve now, at apply time; the values live only in this call.
          const secrets: Record<string, string> = {};
          for (const c of p.checks) {
            const env = "secret" in c ? c.secret?.env : undefined;
            const v = env === undefined ? undefined : opts.resolveSecret?.(env);
            if (env !== undefined && v !== undefined && v !== "") secrets[env] = v;
          }
          try {
            const results = await portOf(plan).probe(
              { id: target.targetId, label: target.label },
              p.checks,
              deadline,
              secrets,
            );
            // A failed check is a result; the step succeeded and the record step writes the proof.
            return finish(plan, step, "succeeded", boundedResults(results, Object.values(secrets)));
          } catch (e) {
            return finish(plan, step, stepStatusOf(e), `checks did not run: ${kit.errText(e)}`);
          }
        }
        case "drill.record":
          return runRecord(plan, step);
        case "drill.teardown": {
          const target: DrillTarget | null =
            plan.action === "drill.cleanup"
              ? {
                  id: String((step.params as { targetId: string }).targetId),
                  label: String((step.params as { label?: string }).label ?? ""),
                }
              : (() => {
                  const t = restoreTargetOf(live);
                  return t ? { id: t.targetId, label: t.label } : null;
                })();
          // With no target (the restore never made one) there is nothing to remove.
          if (!target) return finish(plan, step, "succeeded", "no drill target to remove");
          try {
            await portOf(plan).teardown(target);
            return finish(plan, step, "succeeded", `removed ${target.label || target.id}`);
          } catch (e) {
            return finish(
              plan,
              step,
              "failed",
              `teardown of ${target.label || target.id} failed, the target may be left behind: ${kit.errText(e)}`,
            );
          }
        }
        default:
          return finish(plan, step, "failed", `${step.kind} is not a drill step`);
      }
    },
  };
};

export { CHECK as DRILL_CHECK_STEP, RESTORE as DRILL_RESTORE_STEP };
