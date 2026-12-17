// The network action family (spec 074, ADR-0062): `route.sync` makes one proxy instance's managed
// route files match the declarations, `dns.sync` makes one DNS instance's managed records match.
// Plan time reads the declarations at their revision and the instance's live state, refuses when
// nothing differs, and stores the preview (a per-file diff or a record table) on the plan. The
// fingerprint is the live-state hash, the desired-state hash and the target counter; apply
// refuses on drift, writes exactly the previewed items, reads them back and reports the outcome.
// Only an operator applies (the gate checks that); an agent may plan.
import { type DeployPreview, networkParamKey } from "@infra-plane/contracts";
import {
  type NetworkFingerprint,
  networkDriftFields,
  type PlanFingerprint,
} from "../domain/fingerprint.js";
import {
  GateError,
  isNetworkTarget,
  type NetworkPlanTarget,
  newStep,
  type PlanRecord,
  type PlanStep,
} from "../domain/plan.js";
import { redactSecrets } from "../domain/redact.js";
import type {
  ActionFamily,
  GateKit,
  PlanInput,
  PlannedChange,
  TargetCounterRef,
} from "./gate-family.js";
import { storeResultLine } from "./gate-family.js";
import type { NetworkService, PlannedItem, SyncBasis } from "./network/service.js";
import type { SandboxChecks } from "./sandbox/checks.js";

/** What the family needs of the network service. */
export type NetworkSyncs = Pick<NetworkService, "routeBasis" | "recordBasis" | "runSync">;

export interface NetworkGateOptions {
  readonly network: NetworkSyncs;
  /** The sandbox check of a proxy route change (spec 181 D8); absent: no preview is added. */
  readonly sandbox?: SandboxChecks;
  /** How long the check may take. Default 60 s. */
  readonly previewTimeoutMs?: number;
}

const PREVIEW_MAX = 200_000;

const counterRef = (role: "proxy" | "dns", instance: string): TargetCounterRef => ({
  id: `urn:infra-plane:target-counter:network:${role}:${encodeURIComponent(instance)}`,
  target: { kind: "network", role, instance },
});

const roleOf = (action: string): "proxy" | "dns" => (action === "route.sync" ? "proxy" : "dns");

export const createNetworkFamily = (
  kit: GateKit,
  opts: NetworkGateOptions | undefined,
): ActionFamily => {
  const need = (): NetworkSyncs => {
    if (!opts) {
      throw new GateError(
        "unsupported",
        "proxy routes and DNS records are not configured (set IP_NETWORK_FILE)",
      );
    }
    return opts.network;
  };

  const targetOf = (plan: PlanRecord): NetworkPlanTarget => {
    if (!isNetworkTarget(plan.target)) throw new Error(`plan ${plan.id} is not a network plan`);
    return plan.target;
  };

  const basisOf = (
    n: NetworkSyncs,
    role: "proxy" | "dns",
    instance: string,
    allowEmpty: boolean,
  ): Promise<SyncBasis> =>
    role === "proxy" ? n.routeBasis(instance, allowEmpty) : n.recordBasis(instance, allowEmpty);

  const fingerprintOf = (
    role: "proxy" | "dns",
    instance: string,
    b: SyncBasis,
    counter: number,
  ): NetworkFingerprint => ({
    instance,
    role,
    liveHash: b.liveHash,
    desiredHash: b.desiredHash,
    targetCounter: counter,
  });

  return {
    noun: "network instance",
    owns: (action) => action === "route.sync" || action === "dns.sync",

    async plan(input: PlanInput): Promise<PlannedChange> {
      const n = need();
      const action = input.action;
      const role = roleOf(action);
      if (input.vmid !== undefined || input.host !== undefined || input.workloadId !== undefined) {
        throw new GateError("bad-input", `${action} takes params.${networkParamKey(action)}`);
      }
      const instance = input.params?.[networkParamKey(action)];
      if (typeof instance !== "string" || instance === "") {
        throw new GateError("bad-input", `${action} takes params.${networkParamKey(action)}`);
      }
      const b = await basisOf(n, role, instance, false);
      const counter = await kit.ensureCounter(counterRef(role, instance));
      const text =
        b.previewText.length > PREVIEW_MAX ? b.previewText.slice(0, PREVIEW_MAX) : b.previewText;
      const preview: DeployPreview = {
        kind: role === "proxy" ? "route-diff" : "record-table",
        ok: true,
        text,
        error: null,
        truncated: b.previewText.length > PREVIEW_MAX,
      };
      const previews: DeployPreview[] = [preview];
      if (role === "proxy" && opts?.sandbox?.applies("proxy")) {
        const files = (b.rendered ?? []).map((f) => ({ path: f.path, content: f.content }));
        previews.push(
          ...(await opts.sandbox.run(
            { family: "proxy", name: instance, declared: files, rendered: files },
            opts.previewTimeoutMs ?? 60_000,
          )),
        );
      }
      const verbs = (op: PlannedItem["op"]) => b.planned.filter((p) => p.op === op).length;
      const counts = `${verbs("add")} to add, ${verbs("change")} to change, ${verbs("remove")} to remove`;
      return {
        target: {
          kind: "network",
          role,
          instance,
          name: instance,
          revision: b.revision,
          vmid: null,
        },
        vmid: null,
        params: { [networkParamKey(action)]: instance },
        steps: [
          newStep(0, action, {
            instance,
            role,
            revision: b.revision,
            items: b.planned.map((p) => ({ item: p.item, op: p.op, digest: p.digest })),
          }),
        ],
        fingerprint: fingerprintOf(role, instance, b, counter),
        destructive: false,
        brief: {
          title:
            role === "proxy"
              ? `Sync the routes of ${instance}`
              : `Sync the DNS records of ${instance}`,
          sentence:
            role === "proxy"
              ? `Writes the managed route files of ${instance} to match the declarations.`
              : `Makes the managed DNS records of ${instance} match the declarations.`,
          facts: [
            { label: role === "proxy" ? "Proxy" : "DNS", value: instance },
            {
              label: "Changes",
              value: counts,
              detail: "The exact diff is under Exactly what will run",
            },
            {
              label: "Services affected",
              value:
                b.affectedServices.length === 0
                  ? "None named"
                  : `${b.affectedServices.length} service${b.affectedServices.length === 1 ? "" : "s"}`,
              ...(b.affectedServices.length > 0 ? { detail: b.affectedServices.join(", ") } : {}),
            },
            {
              label: "Leaves alone",
              value:
                role === "proxy"
                  ? "Route files infra-plane does not manage"
                  : "Records infra-plane does not manage",
            },
            { label: "Done when", value: "Everything reads back as declared" },
          ],
        },
        expectedResult:
          role === "proxy"
            ? `The managed route files of proxy ${instance} are written to match the declarations (${counts}). ` +
              `Traffic to a changed or removed route follows the new file as soon as the proxy reloads it. ` +
              `The files are read back afterwards; the plan succeeds only if every one reads as declared.`
            : `The managed DNS records of ${instance} are written to match the declarations (${counts}). ` +
              `Clients see a changed or removed name once their cache expires. Records infra-plane does not manage are not touched. ` +
              `The records are read back afterwards; the plan succeeds only if every one reads as declared.`,
        previews,
        blastEntities: b.affectedServices.map((s) => `service:${s}`),
      };
    },

    counterOf(plan) {
      const t = targetOf(plan);
      return counterRef(t.role, t.instance);
    },

    async currentFingerprint(plan): Promise<PlanFingerprint | null> {
      const t = targetOf(plan);
      const n = need();
      try {
        const b = await basisOf(n, t.role, t.instance, true);
        return fingerprintOf(
          t.role,
          t.instance,
          b,
          await kit.readCounter(counterRef(t.role, t.instance)),
        );
      } catch (e) {
        if (e instanceof GateError && e.code === "network.unknown_instance") return null;
        throw e;
      }
    },

    driftFields: (planned, current) =>
      networkDriftFields(planned as NetworkFingerprint, current as NetworkFingerprint | null),

    async runStep(plan, step: PlanStep) {
      const t = targetOf(plan);
      const taskRef = `network:${t.role}:${t.instance}`;
      await kit.setStep(plan.id, step.index, { status: "running", startedAt: kit.iso() });
      const finish = async (
        status: PlanStep["status"],
        text: string,
      ): Promise<PlanStep["status"]> => {
        const line = redactSecrets(text).slice(0, 500);
        await storeResultLine(kit, plan, step, taskRef, line);
        await kit.setStep(plan.id, step.index, {
          status,
          taskRef,
          endedAt: kit.iso(),
          message: line,
        });
        return status;
      };
      const items = (step.params as { items?: readonly PlannedItem[] }).items ?? [];
      try {
        const r = await need().runSync({
          planId: plan.id,
          role: t.role,
          instance: t.instance,
          planned: items,
          deadline: new Date(Date.now() + kit.stepDeadlineMs),
        });
        return finish(r.outcome, r.message);
      } catch (e) {
        return finish("unknown", `the sync did not finish: ${kit.errText(e)}`);
      }
    },
  };
};
