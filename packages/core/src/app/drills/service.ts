// The restore-drill service (spec 049): the declared checks of each subject, the drills run so far
// (drill plans joined to the proofs they wrote), and the throwaway targets left behind. It reads;
// every write goes through the gate as a `drill.run` or `drill.cleanup` plan.
import type { DrillsView, DrillView } from "@infra-plane/contracts";
import { effectiveStatus, type PlanRecord } from "../../domain/plan.js";
import { asDate, type RestoreProof } from "../../domain/restore-proof.js";
import type { DrillCheck, DrillTargetPort } from "../../ports/drill-target.js";
import type { RecordStorePort } from "../../ports/record-store.js";
import { checkResultsOf, type DrillChecks, restoreTargetOf } from "../gate-drill.js";
import { type DrillExecCheck, isRequired, labelOfCheck } from "./checks.js";

export const DEFAULT_BOOT_TIMEOUT_SEC = 300;

/** One subject of the declarations: the checks a drill of it runs beyond boot and agent. */
export interface DrillDeclaration {
  /** `vm:<vmid>`. */
  readonly subject: string;
  readonly bootTimeoutSec: number;
  readonly files: readonly { readonly path: string; readonly sha256?: string }[];
  /** Checks that run in the guest (spec 067), after the file checks, in declared order. */
  readonly checks?: readonly DrillExecCheck[];
}

/** A throwaway target a drill left behind. */
export interface DrillLeftover {
  readonly targetId: string;
  readonly label: string;
  /** The drill plan whose teardown failed; null when only the pool shows the target. */
  readonly planId: string | null;
  readonly at: Date | null;
}

export interface DrillService {
  /** The declared subjects, in file order. */
  declared(): readonly DrillDeclaration[];
  /** The checks of a subject, frozen into a plan at plan time: boot, agent, then its files. */
  checksFor(subject: string): DrillChecks;
  /** Drill plans newest first, with their proofs; for one subject, or every subject. */
  list(subject?: string): Promise<DrillsView>;
  leftovers(): Promise<readonly DrillLeftover[]>;
}

export interface DrillServiceOptions {
  readonly store: RecordStorePort;
  readonly port: DrillTargetPort;
  readonly declarations: readonly DrillDeclaration[];
  readonly clock: () => Date;
}

const PAGE = 100;
const MAX_PAGES = 5;
/** Drill plans older than this no longer raise a leftover on their own; the pool still does. */
const RECENT_DAYS = 14;

export const checksOf = (d: DrillDeclaration | undefined): DrillChecks => {
  const files: DrillCheck[] = (d?.files ?? []).map((f) =>
    f.sha256 === undefined
      ? { kind: "file", path: f.path }
      : { kind: "file", path: f.path, sha256: f.sha256 },
  );
  return {
    checks: [{ kind: "boot" }, { kind: "agent" }, ...files, ...(d?.checks ?? [])],
    bootTimeoutSec: d?.bootTimeoutSec ?? DEFAULT_BOOT_TIMEOUT_SEC,
  };
};

export const createDrillService = (opts: DrillServiceOptions): DrillService => {
  const { store, port, clock } = opts;
  const bySubject = new Map(opts.declarations.map((d) => [d.subject, d]));

  const drillPlans = async (vmid?: number): Promise<PlanRecord[]> => {
    const out: PlanRecord[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < MAX_PAGES; page++) {
      const res = await store.query<PlanRecord>(
        "plan",
        { where: { action: "drill.run", ...(vmid === undefined ? {} : { vmid }) } },
        { limit: PAGE, ...(cursor === undefined ? {} : { cursor }) },
      );
      out.push(...res.items);
      if (res.nextCursor === null) break;
      cursor = res.nextCursor;
    }
    return out.sort((a, b) => asDate(b.createdAt).getTime() - asDate(a.createdAt).getTime());
  };

  const proofsByPlan = async (subject?: string): Promise<Map<string, RestoreProof>> => {
    const map = new Map<string, RestoreProof>();
    let cursor: string | undefined;
    for (let page = 0; page < MAX_PAGES; page++) {
      const res = await store.query<RestoreProof>(
        "restore-proof",
        subject === undefined ? {} : { where: { subject } },
        { limit: PAGE, ...(cursor === undefined ? {} : { cursor }) },
      );
      for (const p of res.items) if (p.author.kind === "drill") map.set(p.author.planId, p);
      if (res.nextCursor === null) break;
      cursor = res.nextCursor;
    }
    return map;
  };

  const teardownFailed = (p: PlanRecord): boolean =>
    p.steps.some(
      (s) => s.kind === "drill.teardown" && (s.status === "failed" || s.status === "unknown"),
    );

  const subjectVmid = (subject: string): number | undefined => {
    const m = /^vm:([1-9][0-9]*)$/.exec(subject);
    return m ? Number(m[1]) : undefined;
  };

  const api: DrillService = {
    declared: () => opts.declarations,
    checksFor: (subject) => checksOf(bySubject.get(subject)),

    async list(subject) {
      const vmid = subject === undefined ? undefined : subjectVmid(subject);
      if (subject !== undefined && vmid === undefined) return { drills: [] };
      const [plans, proofs] = await Promise.all([drillPlans(vmid), proofsByPlan(subject)]);
      const now = clock();
      const drills: DrillView[] = plans.map((p) => {
        const proof = proofs.get(p.id) ?? null;
        const results = checkResultsOf(p);
        return {
          planId: p.id,
          subject: `vm:${p.vmid ?? 0}`,
          status: effectiveStatus(p, now),
          outcome: p.outcome,
          backupId: typeof p.params.backupId === "string" ? p.params.backupId : null,
          createdAt: asDate(p.createdAt).toISOString(),
          endedAt: p.status === "applied" ? p.updatedAt : null,
          proof: proof
            ? {
                id: proof.id,
                outcome: proof.outcome,
                performedAt: asDate(proof.performedAt).toISOString(),
              }
            : null,
          failedChecks: (results ?? [])
            .filter((r) => r.status !== "passed")
            .map((r) => `${labelOfCheck(r.check)}${isRequired(r.check) ? "" : " (advisory)"}`),
          checks: (results ?? []).map((r) => ({
            name: labelOfCheck(r.check),
            kind: r.check.kind,
            status: r.status,
            required: isRequired(r.check),
            detail: r.detail,
          })),
          teardownFailed: teardownFailed(p),
        };
      });
      return { drills };
    },

    async leftovers() {
      const now = clock().getTime();
      const plans = await drillPlans();
      const applying = plans.filter((p) => p.status === "applying");
      // A drill still applying owns its target; one that has not written it yet may own any new one.
      const inFlight = applying.some((p) =>
        p.steps.some((s) => s.kind === "drill.restore" && s.status !== "succeeded"),
      );
      const owned = new Set(applying.map((p) => restoreTargetOf(p)?.targetId).filter(Boolean));
      const failedPlan = new Map<string, { planId: string; at: Date }>();
      for (const p of plans) {
        if (!teardownFailed(p) || p.status !== "applied") continue;
        const at = new Date(p.updatedAt);
        if (now - at.getTime() > RECENT_DAYS * 86_400_000) continue;
        const t = restoreTargetOf(p);
        if (t && !failedPlan.has(t.targetId)) failedPlan.set(t.targetId, { planId: p.id, at });
      }
      let pool: readonly { id: string; label: string }[] | null = null;
      try {
        pool = await port.listLeftovers();
      } catch {
        pool = null; // the pool cannot be read: fall back to what the plans say
      }
      if (pool === null) {
        return [...failedPlan.entries()].map(([targetId, f]) => ({
          targetId,
          label: `drill-${targetId}`,
          planId: f.planId,
          at: f.at,
        }));
      }
      if (inFlight) return [];
      return pool
        .filter((t) => !owned.has(t.id))
        .map((t) => {
          const f = failedPlan.get(t.id);
          return { targetId: t.id, label: t.label, planId: f?.planId ?? null, at: f?.at ?? null };
        });
    },
  };
  return api;
};
