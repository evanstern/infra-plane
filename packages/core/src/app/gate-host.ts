// The host action family (spec 063, ADR-0042): `host.patch` upgrades the packages of one VM through
// the host-actions port's fixed patch script. Plan time collects fresh read-only facts through the
// host-facts port and lists the pending packages in scope; the plan is refused when there are none,
// when the host has no patch config, and for a node (the risky-action guard needs a VM to snapshot).
// The fingerprint is a hash of the pending set, so a different set at apply time is drift.
//
// The steps: `host.patch`, then `hygiene.recollect` (a read-only re-collection that stores fresh
// facts). The gate's risky-action guard puts the safety snapshot in front, because RISKY_ACTIONS marks
// the action risky; the family does not know about it. The target is the VM the entity names, so the
// guard snapshots it as it does any VM plan. Reboot stays separate: the outcome says whether one is
// required, and the operator plans `vm.reboot` on its own.
import { createHash } from "node:crypto";
import {
  HOST_ENTITY_PATTERN,
  HOST_PATCH_SCOPES,
  type HostPatchResult,
  type HostPatchScope,
} from "@infra-plane/contracts";
import type { HostPatchFingerprint, PlanFingerprint } from "../domain/fingerprint.js";
import { hostPatchDriftFields } from "../domain/fingerprint.js";
import {
  GateError,
  newStep,
  type PlanRecord,
  type PlanStep,
  type StepKind,
} from "../domain/plan.js";
import { redactSecrets } from "../domain/redact.js";
import { isPortError } from "../ports/errors.js";
import { type HostActionsPort, isHostActionsError } from "../ports/host-actions.js";
import { type HostFactsPort, isHostFactsError } from "../ports/host-facts.js";
import type { HypervisorPort } from "../ports/hypervisor.js";
import type {
  ActionFamily,
  GateKit,
  PlanInput,
  PlannedChange,
  TargetCounterRef,
} from "./gate-family.js";
import { createHostFactsStore } from "./hygiene/records.js";

/** What the host family needs besides the gate's kit. */
export interface HostGateOptions {
  readonly actions: HostActionsPort;
  /** The read-only source of the pending set: plan time, apply-time drift and the re-collection. */
  readonly facts: HostFactsPort;
}

/** The step kinds the gate runs after a halt: the re-collection shows what a failed patch left. */
export const HOST_ALWAYS_RUN: readonly StepKind[] = ["hygiene.recollect"];

/** The longest a collection may take at plan time, at apply time and in the re-collect step. */
const COLLECT_MS = 120_000;
/** The longest a `host.patch` step message may be: the bounded result as JSON. */
const MESSAGE_LIMIT = 60_000;
const SHORT_LIMIT = 4000;

/** The facts the re-collect step saw, folded into the patch step's message. */
export interface HostPatchAfter {
  readonly pending: number | null;
  readonly security: number | null;
  readonly rebootRequired: boolean | null;
  readonly rebootReason: string | null;
}

/** What `hygiene.recollect` adds to the `host.patch` step's message. */
export type HostPatchStepMessage = HostPatchResult & { readonly after?: HostPatchAfter };

/** What the plan's outcome says about a patch (D5): read by the plan page to offer "Plan a reboot". */
export interface HostPatchOutcome {
  readonly outcome: HostPatchResult["outcome"];
  readonly scope: HostPatchScope;
  readonly exitStatus: number;
  readonly changed: HostPatchResult["changed"];
  readonly changedCount: number;
  /** The patch script said so, or the fresh facts did. */
  readonly rebootRequired: boolean;
  readonly rebootReason: string | null;
  readonly output: readonly string[];
  /** What the fresh facts showed afterwards; absent when the re-collection did not happen. */
  readonly after: HostPatchAfter | null;
}

const parseJson = (text: string | null | undefined): unknown => {
  if (text === null || text === undefined) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

/** The patch result a plan recorded, or null when the patch step never produced one. */
export const patchOutcomeOf = (plan: Pick<PlanRecord, "steps">): HostPatchOutcome | null => {
  const step = plan.steps.find((s) => s.kind === "host.patch");
  const v = parseJson(step?.message) as Partial<HostPatchStepMessage> | null;
  if (!v || (v.outcome !== "succeeded" && v.outcome !== "failed") || !Array.isArray(v.changed)) {
    return null;
  }
  const after = v.after ?? null;
  return {
    outcome: v.outcome,
    scope: v.scope as HostPatchScope,
    exitStatus: typeof v.exitStatus === "number" ? v.exitStatus : 0,
    changed: v.changed,
    changedCount: typeof v.changedCount === "number" ? v.changedCount : v.changed.length,
    rebootRequired: v.rebootRequired === true || after?.rebootRequired === true,
    rebootReason: after?.rebootReason ?? null,
    output: Array.isArray(v.output) ? v.output : [],
    after,
  };
};

/** The result as bounded JSON: the output goes first, then the tail of the changed list. */
const boundedMessage = (message: HostPatchStepMessage): string => {
  let m = message;
  let text = JSON.stringify(m);
  if (text.length > MESSAGE_LIMIT) {
    m = { ...m, output: [] };
    text = JSON.stringify(m);
  }
  while (text.length > MESSAGE_LIMIT && m.changed.length > 0) {
    m = { ...m, changed: m.changed.slice(0, Math.floor(m.changed.length / 2)) };
    text = JSON.stringify(m);
  }
  return text;
};

const counterRef = (vmid: number): TargetCounterRef => ({
  id: `urn:infra-plane:target-counter:host:vm:${vmid}`,
  target: { kind: "host", entity: `vm:${vmid}` },
});

const isScope = (v: unknown): v is HostPatchScope =>
  typeof v === "string" && (HOST_PATCH_SCOPES as readonly string[]).includes(v);

/** The pending set of a scope: the packages, their count, and a hash that names the set. */
interface Pending {
  readonly count: number;
  readonly packages: readonly { name: string; version: string; security: boolean }[];
  readonly hash: string;
}

const hashOf = (count: number, packages: readonly { name: string; version: string }[]): string => {
  const lines = packages.map((p) => `${p.name}\t${p.version}`).sort();
  return createHash("sha256")
    .update(`${count}\n${lines.join("\n")}`)
    .digest("hex");
};

export const createHostFamily = (
  kit: GateKit,
  opts: HostGateOptions & {
    readonly hypervisor: HypervisorPort;
    /** The adapter name the plan target records (the hypervisor's). */
    readonly adapter: string;
  },
): ActionFamily => {
  const { actions, facts, hypervisor } = opts;
  const records = createHostFactsStore(kit.store);

  const collectOnce = async (entity: string) => {
    const deadline = new Date(kit.clock().getTime() + COLLECT_MS);
    return facts.collect({ entity }, deadline);
  };

  /** A fresh read-only collection; a failure becomes the gate's own refusal. */
  const collectFresh = async (entity: string) => {
    try {
      return await collectOnce(entity);
    } catch (e) {
      if (isHostFactsError(e)) {
        if (e.word === "unreachable" || e.word === "timeout") {
          throw new GateError("unreachable", `the host could not be read (${e.word}); try again`);
        }
        throw new GateError(
          "precheck-failed",
          `the host's facts could not be read (${e.word}): ${redactSecrets(e.message)}`,
        );
      }
      throw new GateError("unreachable", "the host could not be read; try again");
    }
  };

  const pendingOf = (
    f: Awaited<ReturnType<typeof collectOnce>>,
    scope: HostPatchScope,
  ): Pending => {
    if (f.updates === null) {
      throw new GateError(
        "precheck-failed",
        "the host's pending updates could not be read, so there is nothing to plan",
      );
    }
    const items = f.updates.items.filter((i) => scope === "all" || i.security);
    const count = scope === "all" ? f.updates.pending : f.updates.security;
    return { count, packages: items, hash: hashOf(count, items) };
  };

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

  const entityOf = (input: PlanInput): string => {
    if (input.workloadId !== undefined) {
      throw new GateError("bad-input", "host.patch takes vmid or host, not workloadId");
    }
    if ((input.vmid === undefined) === (input.host === undefined)) {
      throw new GateError("bad-input", "host.patch takes either vmid or host, not both");
    }
    if (input.vmid !== undefined) {
      if (!Number.isInteger(input.vmid) || input.vmid < 1) {
        throw new GateError("bad-input", "vmid must be a positive integer");
      }
      return `vm:${input.vmid}`;
    }
    if (typeof input.host !== "string" || !HOST_ENTITY_PATTERN.test(input.host)) {
      throw new GateError("bad-input", "host must be vm:<vmid> or node:<name>");
    }
    return input.host;
  };

  const scopeOf = (params: Readonly<Record<string, unknown>>): HostPatchScope => {
    const extra = Object.keys(params).filter((k) => k !== "scope");
    if (extra.length > 0) {
      throw new GateError("bad-input", `host.patch takes params.scope only, not ${extra[0]}`);
    }
    if (!isScope(params.scope)) {
      throw new GateError("bad-input", `scope must be ${HOST_PATCH_SCOPES.join(" or ")}`);
    }
    return params.scope;
  };

  const plan = async (input: PlanInput): Promise<PlannedChange> => {
    const entity = entityOf(input);
    const scope = scopeOf(input.params ?? {});
    if (entity.startsWith("node:")) {
      throw new GateError(
        "unsupported",
        "a node cannot be patched from infra-plane: the safety snapshot needs a VM, so patch the node by hand",
      );
    }
    const vmid = Number(entity.slice(3));
    const caps = actions.capabilities();
    if (!caps.actions.includes("patch") || !caps.scopes.includes(scope)) {
      throw new GateError(
        "unsupported",
        `the ${actions.kind} adapter cannot patch with scope ${scope}`,
      );
    }
    await actions.refresh?.();
    if (!actions.targets().some((t) => t.entity === entity)) {
      throw new GateError(
        "unsupported",
        `patching is not set up for ${entity}: add a patch account to its entry in the app (Settings, Host access) or in the hygiene hosts file (docs/host-hygiene.md)`,
      );
    }
    const vm = (await hv(() => hypervisor.listVms())).find((v) => v.ref.vmid === vmid);
    if (!vm) throw new GateError("not-found", `no such VM: ${vmid}`);
    const pending = pendingOf(await collectFresh(entity), scope);
    if (pending.count === 0) {
      throw new GateError(
        "precheck-failed",
        scope === "security"
          ? `${vm.name} has no security updates pending; there is nothing to patch`
          : `${vm.name} has no updates pending; there is nothing to patch`,
      );
    }
    const counter = await kit.ensureCounter(counterRef(vmid));
    const listed = pending.packages.length;
    const what = scope === "security" ? "security update" : "update";
    return {
      target: { adapter: opts.adapter, node: vm.ref.node, vmid, name: vm.name },
      vmid,
      params: { scope },
      steps: [
        newStep(0, "host.patch", {
          entity,
          scope,
          count: pending.count,
          packages: pending.packages,
          truncated: pending.count > listed,
        }),
        newStep(1, "hygiene.recollect", { entity }),
      ],
      fingerprint: { pendingHash: pending.hash, pending: pending.count, targetCounter: counter },
      destructive: false,
      brief: {
        title: `${scope === "security" ? "Install security updates on" : "Update packages on"} ${vm.name}`,
        sentence: `Installs the pending ${what}s on ${vm.name} through the fixed patch script, then collects the host's facts again.`,
        facts: [
          { label: "Host", value: vm.name, detail: `VM ${vmid}` },
          {
            label: "Installs",
            value: `${pending.count} ${what}${pending.count === 1 ? "" : "s"}`,
            ...(listed > 0
              ? {
                  detail: pending.packages
                    .slice(0, 20)
                    .map((p) => p.name)
                    .join(", "),
                }
              : {}),
          },
          { label: "Scope", value: scope === "security" ? "Security updates only" : "All updates" },
          { label: "Safety", value: "A snapshot of the VM is taken first" },
          { label: "Restart", value: `${vm.name} is not restarted by this plan` },
        ],
      },
      expectedResult:
        `${pending.count} ${what}${pending.count === 1 ? "" : "s"} on ${vm.name} (VM ${vmid}) ` +
        `${pending.count === 1 ? "is" : "are"} installed by the fixed patch script, with the package manager ` +
        `run non-interactively. The host's facts are collected again afterwards, so the hygiene view ` +
        `shows the result. If the packages need a reboot, the result says so and a reboot is planned ` +
        `separately; ${vm.name} is not restarted by this plan.`,
    };
  };

  /** Writes a step's final status and message, and returns the status. */
  const finish = async (
    plan: PlanRecord,
    step: PlanStep,
    status: PlanStep["status"],
    message: string,
    limit = SHORT_LIMIT,
  ): Promise<PlanStep["status"]> => {
    await kit.setStep(plan.id, step.index, {
      status,
      endedAt: kit.iso(),
      message: message.slice(0, limit),
    });
    return status;
  };

  const fresh = async (plan: PlanRecord): Promise<PlanRecord> =>
    (await kit.store.get<PlanRecord & { id: string; version: number }>("plan", plan.id)) ?? plan;

  /** An error word before the script ran to a result: a refusal is definite, a lost link is not. */
  const DEFINITE: ReadonlySet<string> = new Set([
    "unauthorized",
    "host-key-mismatch",
    "unsupported",
  ]);

  const runPatch = async (plan: PlanRecord, step: PlanStep): Promise<PlanStep["status"]> => {
    const p = step.params as { entity: string; scope: HostPatchScope };
    const deadline = new Date(kit.clock().getTime() + kit.stepDeadlineMs);
    try {
      const result = await actions.patch({ entity: p.entity }, { scope: p.scope }, deadline);
      return finish(
        plan,
        step,
        result.outcome === "succeeded" ? "succeeded" : "failed",
        boundedMessage(result),
        MESSAGE_LIMIT,
      );
    } catch (e) {
      if (isHostActionsError(e)) {
        const definite = DEFINITE.has(e.word);
        return finish(
          plan,
          step,
          definite ? "failed" : "unknown",
          definite
            ? `the patch did not run (${e.word}): ${redactSecrets(e.message)}`
            : `the patch did not report a result (${e.word}): ${redactSecrets(e.message)}. The host may be partly patched; check it before planning again.`,
        );
      }
      return finish(plan, step, "unknown", `the patch did not report a result: ${kit.errText(e)}`);
    }
  };

  const runRecollect = async (plan: PlanRecord, step: PlanStep): Promise<PlanStep["status"]> => {
    const now = await fresh(plan);
    const patchStep = now.steps.find((s) => s.kind === "host.patch");
    // Nothing was patched (the safety snapshot failed first): there is nothing to look at again.
    if (!patchStep || patchStep.status === "pending" || patchStep.status === "skipped") {
      return finish(
        plan,
        step,
        "skipped",
        "the patch did not start, so the facts were not collected again",
      );
    }
    await kit.setStep(plan.id, step.index, { status: "running", startedAt: kit.iso() });
    const entity = (step.params as { entity: string }).entity;
    let collected: Awaited<ReturnType<typeof collectOnce>>;
    try {
      collected = await collectOnce(entity);
    } catch (e) {
      const word = isHostFactsError(e) ? e.word : "unreachable";
      await records.append(entity, { at: kit.clock(), error: word, facts: null });
      return finish(
        plan,
        step,
        "unknown",
        `the facts could not be collected again (${word}); check the host before trusting its hygiene view`,
      );
    }
    await records.append(entity, { at: kit.clock(), error: null, facts: collected });
    const after: HostPatchAfter = {
      pending: collected.updates?.pending ?? null,
      security: collected.updates?.security ?? null,
      rebootRequired: collected.reboot?.required ?? null,
      rebootReason: collected.reboot?.reason ?? null,
    };
    // Fold what the fresh facts show into the patch step's message, where the outcome is read.
    const parsed = parseJson(patchStep.message) as HostPatchStepMessage | null;
    if (parsed && Array.isArray(parsed.changed)) {
      await kit.setStep(plan.id, patchStep.index, {
        message: boundedMessage({ ...parsed, after }),
      });
    }
    const left =
      after.pending === null
        ? "the pending updates could not be read"
        : `${after.pending} update${after.pending === 1 ? "" : "s"} pending (${after.security ?? 0} security)`;
    const reboot = after.rebootRequired
      ? `; a reboot is required${after.rebootReason ? ` (${after.rebootReason})` : ""}`
      : "";
    return finish(plan, step, "succeeded", `facts collected again: ${left}${reboot}`);
  };

  return {
    noun: "host",
    owns: (action) => action === "host.patch",
    alwaysRun: HOST_ALWAYS_RUN,

    plan,

    counterOf(plan) {
      if (plan.vmid === null) throw new Error(`plan ${plan.id} is not a host plan`);
      return counterRef(plan.vmid);
    },

    async currentFingerprint(plan): Promise<PlanFingerprint | null> {
      if (plan.vmid === null) return null;
      const scope = (plan.params as { scope?: unknown }).scope;
      if (!isScope(scope)) return null;
      const counter = await kit.readCounter(counterRef(plan.vmid));
      const pending = pendingOf(await collectFresh(`vm:${plan.vmid}`), scope);
      return { pendingHash: pending.hash, pending: pending.count, targetCounter: counter };
    },

    driftFields: (planned, current) =>
      hostPatchDriftFields(planned as HostPatchFingerprint, current as HostPatchFingerprint | null),

    async runStep(plan, step) {
      switch (step.kind) {
        case "host.patch":
          await kit.setStep(plan.id, step.index, { status: "running", startedAt: kit.iso() });
          return runPatch(plan, step);
        case "hygiene.recollect":
          return runRecollect(plan, step);
        default:
          return finish(plan, step, "failed", `${step.kind} is not a host step`);
      }
    },
  };
};
