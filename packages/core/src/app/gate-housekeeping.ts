// The housekeeping action family (spec 110, ADR-0093): `node.updates.refresh` asks a hypervisor
// node to refresh its package lists (an `apt update`); nothing is installed. Plan time reads the
// node's pending updates fresh through the housekeeping port; the fingerprint is a hash of that
// list, so a list that changed by apply time is drift and the stale plan is refused. Apply runs the
// refresh once, follows its task to a final state, and reads the node again so the health view and
// the node Overview show the new count. Only an operator approves (the gate's own rule).
import { createHash } from "node:crypto";
import { HOUSEKEEPING_NODE_PATTERN } from "@infra-plane/contracts";
import {
  type NodeRefreshFingerprint,
  nodeRefreshDriftFields,
  type PlanFingerprint,
} from "../domain/fingerprint.js";
import {
  GateError,
  isNodeTarget,
  type NodePlanTarget,
  newStep,
  type PlanRecord,
  type PlanStep,
} from "../domain/plan.js";
import { redactSecrets } from "../domain/redact.js";
import { isPortError } from "../ports/errors.js";
import type { PendingUpdates } from "../ports/host-housekeeping.js";
import type {
  ActionFamily,
  GateKit,
  PlanInput,
  PlannedChange,
  TargetCounterRef,
} from "./gate-family.js";
import { storeResultLine } from "./gate-family.js";
import type { HousekeepingService } from "./housekeeping/service.js";

/** What the family needs of the housekeeping service. */
export interface HousekeepingGateOptions {
  readonly housekeeping: Pick<HousekeepingService, "portFor" | "readPending" | "rereadNode">;
  /** Pause between task polls. Default 1000 ms. */
  readonly pollMs?: number;
}

const READ_MS = 30_000;
/** Refusals that certainly mean the refresh did not start; anything else may have landed. */
const DEFINITE = new Set(["Forbidden", "Invalid", "NotFound", "Unsupported"]);

const counterRef = (node: string): TargetCounterRef => ({
  id: `urn:infra-plane:target-counter:node:${encodeURIComponent(node)}`,
  target: { kind: "node", node },
});

const hashOf = (u: PendingUpdates): string => {
  const lines = u.packages.map((p) => `${p.name}\t${p.newVersion}`).sort();
  return createHash("sha256")
    .update(`${lines.length}\n${lines.join("\n")}`)
    .digest("hex");
};

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export const createHousekeepingFamily = (
  kit: GateKit,
  opts: HousekeepingGateOptions & { readonly adapter: string },
): ActionFamily => {
  const { housekeeping } = opts;
  const pollMs = opts.pollMs ?? 1000;

  const targetOf = (plan: PlanRecord): NodePlanTarget => {
    if (!isNodeTarget(plan.target)) throw new Error(`plan ${plan.id} is not a node plan`);
    return plan.target;
  };

  /** A fresh read of the node's pending list; a failed read is a gate refusal. */
  const readFresh = async (node: string): Promise<PendingUpdates> => {
    try {
      return await housekeeping.readPending(node, new Date(kit.clock().getTime() + READ_MS));
    } catch (e) {
      if (isPortError(e, "Unreachable")) {
        throw new GateError("unreachable", `the node ${node} could not be read; try again`);
      }
      if (isPortError(e, "NotFound")) throw new GateError("not-found", `no such node: ${node}`);
      throw new GateError(
        "precheck-failed",
        `the pending updates of ${node} could not be read: ${redactSecrets(kit.errText(e))}`,
      );
    }
  };

  const fingerprintOf = (
    node: string,
    u: PendingUpdates,
    targetCounter: number,
  ): NodeRefreshFingerprint => ({
    node,
    pendingHash: hashOf(u),
    pending: u.packages.length,
    targetCounter,
  });

  return {
    noun: "node",
    owns: (action) => action === "node.updates.refresh",

    async plan(input: PlanInput): Promise<PlannedChange> {
      if (input.vmid !== undefined || input.host !== undefined || input.workloadId !== undefined) {
        throw new GateError("bad-input", "node.updates.refresh takes params.node only");
      }
      const params = input.params ?? {};
      const extra = Object.keys(params).filter((k) => k !== "node");
      if (extra.length > 0) {
        throw new GateError("bad-input", `node.updates.refresh takes params.node, not ${extra[0]}`);
      }
      const node = params.node;
      if (typeof node !== "string" || !HOUSEKEEPING_NODE_PATTERN.test(node)) {
        throw new GateError("bad-input", "params.node must be a hypervisor node name");
      }
      const served = await housekeeping.portFor(node);
      if (!served) throw new GateError("not-found", `no housekeeping for node ${node}`);
      if (!served.port.capabilities().refreshUpdates) {
        throw new GateError(
          "unsupported",
          `the ${served.port.kind} adapter cannot refresh the update list`,
        );
      }
      const pending = await readFresh(node);
      const counter = await kit.ensureCounter(counterRef(node));
      return {
        target: { kind: "node", adapter: opts.adapter, node, name: node, vmid: null },
        vmid: null,
        params: { node },
        steps: [newStep(0, "node.updates.refresh", { node })],
        fingerprint: fingerprintOf(node, pending, counter),
        destructive: false,
        brief: {
          title: `Refresh the update list of ${node}`,
          sentence: `Asks the hypervisor to refresh its package lists on ${node}; nothing is installed.`,
          facts: [
            { label: "Node", value: node },
            {
              label: "Listed now",
              value: `${pending.packages.length} update${pending.packages.length === 1 ? "" : "s"}`,
            },
            { label: "Installs", value: "Nothing" },
            { label: "Afterwards", value: "The list shows what the hypervisor finds" },
          ],
        },
        expectedResult:
          `the hypervisor refreshes its package lists on ${node}; nothing is installed. ` +
          `${pending.packages.length} update${pending.packages.length === 1 ? " is" : "s are"} listed now; ` +
          `the list shows what the hypervisor finds after the refresh.`,
      };
    },

    counterOf: (plan) => counterRef(targetOf(plan).node),

    async currentFingerprint(plan): Promise<PlanFingerprint | null> {
      const node = targetOf(plan).node;
      const counter = await kit.readCounter(counterRef(node));
      return fingerprintOf(node, await readFresh(node), counter);
    },

    driftFields: (planned, current) =>
      nodeRefreshDriftFields(
        planned as NodeRefreshFingerprint,
        current as NodeRefreshFingerprint | null,
      ),

    async runStep(plan, step: PlanStep) {
      const node = targetOf(plan).node;
      const taskRef = `node:${node}:apt-update`;
      await kit.setStep(plan.id, step.index, { status: "running", startedAt: kit.iso() });

      const finish = async (
        status: PlanStep["status"],
        text: string,
        ref: string | null = null,
      ): Promise<PlanStep["status"]> => {
        const line = redactSecrets(text).slice(0, 500);
        await storeResultLine(kit, plan, step, taskRef, line);
        await kit.setStep(plan.id, step.index, {
          status,
          taskRef: ref ?? taskRef,
          endedAt: kit.iso(),
          message: line,
        });
        return status;
      };

      const served = await housekeeping.portFor(node).catch(() => null);
      if (!served) return finish("failed", `the refresh did not run: ${node} is no longer served`);
      const port = served.port;

      let task: string;
      try {
        task = await port.refreshUpdates(node);
      } catch (e) {
        const definite = isPortError(e) && DEFINITE.has(e.code);
        return finish(
          definite ? "failed" : "unknown",
          definite
            ? `the refresh did not start on ${node}: ${kit.errText(e)}`
            : `the refresh did not report a result on ${node}: ${kit.errText(e)}`,
        );
      }

      // Real time: the loop sleeps in real time, whatever clock the gate was given.
      const deadline = Date.now() + kit.stepDeadlineMs;
      for (;;) {
        let state: Awaited<ReturnType<typeof port.taskStatus>>;
        try {
          state = await port.taskStatus(task);
        } catch (e) {
          return finish(
            "unknown",
            `the refresh started on ${node}, but its task could not be read: ${kit.errText(e)}`,
            task,
          );
        }
        if (state.status === "failed") {
          return finish(
            "failed",
            `the refresh failed on ${node}${state.exitMessage ? `: ${state.exitMessage}` : ""}`,
            task,
          );
        }
        if (state.status === "ok") break;
        if (Date.now() >= deadline) {
          return finish("unknown", `the refresh on ${node} did not finish in time`, task);
        }
        await sleep(pollMs);
      }

      await housekeeping.rereadNode(node);
      return finish(
        "succeeded",
        `refreshed the package lists on ${node}; nothing was installed`,
        task,
      );
    },
  };
};
