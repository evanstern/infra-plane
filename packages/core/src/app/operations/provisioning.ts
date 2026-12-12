// Provisioning operations (spec 076, ADR-0064). `vm_preview` renders a new VM's file and runs a
// speculative plan (read; agents may call it), `list_vm_proposals` lists the proposals and their
// pull request states (read), and `vm_propose` opens the draft pull request after the operator
// confirms the diff (record; operator-only, like forge_open_runbook_change). The apply is never
// here: after the merge it is an `iac.apply` plan through plan_change and the gate.
import { VM_PROPOSAL_STATES, vmPreviewRequestSchema } from "@infra-plane/contracts";
import { z } from "zod";
import { isGateError } from "../../domain/plan.js";
import { isPortError } from "../../ports/errors.js";
import { ProvisioningError } from "../provisioning/render.js";
import { fileDiffPayload } from "../text-diff.js";
import { defineOperation } from "./registry.js";
import {
  type OperationContext,
  OperationRefusal,
  type OperationServices,
  type RecordPreview,
  refusalOf,
} from "./types.js";

export const VM_PREVIEW_OPERATION_ID = "vm_preview";
export const VM_PROPOSE_OPERATION_ID = "vm_propose";
export const LIST_VM_PROPOSALS_OPERATION_ID = "list_vm_proposals";

const REQUIRES = { port: "provisioning", feature: "configured" } as const;
const READ_ONLY = { readOnly: true, destructive: false, idempotent: true } as const;

const provisioningOf = (services: OperationServices) => {
  if (!services.provisioning) {
    throw new OperationRefusal("provisioning is not configured", "unsupported");
  }
  return services.provisioning;
};

/** Turns the service's refusals into operation refusals with the same registry code. */
const guarded = async <T>(fn: () => Promise<T>): Promise<T> => {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof ProvisioningError) throw refusalOf(err);
    if (isGateError(err)) throw refusalOf(err);
    if (isPortError(err, "Unreachable")) {
      throw new OperationRefusal(
        "the hypervisor, the forge or the IaC tool is unreachable",
        "unreachable",
      );
    }
    throw err;
  }
};

const profileValues = z.object({
  profile: vmPreviewRequestSchema.shape.profile.describe("The provisioning profile id."),
  values: vmPreviewRequestSchema.shape.values.describe(
    "The field values of the profile (name, sizes, and so on). Never a credential.",
  ),
});

export const vmPreview = defineOperation({
  id: VM_PREVIEW_OPERATION_ID,
  description:
    "Previews a new VM through a provisioning profile without changing anything: validates the " +
    "values, renders the IaC file and the cloud-init preview (secrets only as references), and " +
    "runs the IaC tool's speculative plan of the workspace with the file added, summarised as " +
    "counts and resource addresses with actions. Anything the plan would change or destroy " +
    "outside the new file is listed in `outside`. Opening the pull request is the operator's " +
    "(vm_propose).",
  input: profileValues,
  effect: "read",
  requires: REQUIRES,
  hints: READ_ONLY,
  audit: { target: (a) => ({ profile: a.profile }) },
  evidence: { target: (a) => `new VM through profile ${a.profile}` },
  run: async ({ services }, a) =>
    guarded(async () => ({ ...(await provisioningOf(services).preview(a.profile, a.values)) })),
});

export const listVmProposals = defineOperation({
  id: LIST_VM_PROPOSALS_OPERATION_ID,
  description:
    "Lists the proposals to add a VM: each one's profile, name, pull request (number, url, state, " +
    "merge commit), the speculative plan at proposal time and its state (open, merged, closed, " +
    "provisioned, failed). When a proposal is merged, plan_change with action iac.apply and " +
    "params {proposal} plans the apply; an operator approves and applies it.",
  input: z.object({
    state: z.enum(VM_PROPOSAL_STATES).optional().describe("Only proposals in this state."),
  }),
  effect: "read",
  requires: REQUIRES,
  hints: READ_ONLY,
  audit: { target: (a) => ({ state: a.state ?? null }) },
  evidence: { target: (a) => (a.state ? `${a.state} VM proposals` : "VM proposals") },
  run: async ({ services }, a) =>
    guarded(async () => {
      const all = await provisioningOf(services).list();
      return { proposals: a.state ? all.filter((p) => p.state === a.state) : all };
    }),
});

const operatorOnly = (ctx: OperationContext): void => {
  if (ctx.actor.kind !== "operator") {
    throw new OperationRefusal("only an operator can propose a VM", "forbidden");
  }
};

export const vmPropose = defineOperation({
  id: VM_PROPOSE_OPERATION_ID,
  description:
    "Opens a draft pull request that adds a new VM through a provisioning profile, after the " +
    "operator confirms the file diff, the cloud-init preview and the speculative plan. Refused " +
    "when the plan fails or the name is taken. The review on the forge is the gate; merging is " +
    "the operator's, and after it an iac.apply plan runs the change. Operator-only.",
  input: profileValues.extend({
    conversationId: z.string().trim().min(1).max(200).describe("The conversation it came from."),
  }),
  effect: "record",
  requires: REQUIRES,
  hints: { readOnly: false, destructive: false, idempotent: false },
  audit: {
    target: (a) => ({ conversationId: a.conversationId, profile: a.profile }),
    resultTarget: (r) => ({
      conversationId: r.conversationId,
      proposalId: r.proposalId,
      prUrl: r.url,
      prNumber: r.number,
    }),
  },
  settledLink: (r) =>
    typeof r.url === "string" ? { href: r.url, label: `Pull request #${String(r.number)}` } : null,
  preview: async ({ services }, a): Promise<RecordPreview> =>
    guarded(async () => {
      const svc = provisioningOf(services);
      const p = await svc.preview(a.profile, a.values);
      if (p.speculative.state === "failed") {
        throw new OperationRefusal(
          `the speculative plan failed (${p.speculative.errorWord}); nothing can be opened`,
          "iac.plan_failed",
        );
      }
      const { payload, cut } = fileDiffPayload({
        path: p.file.path,
        before: null,
        after: p.file.content,
        leftLabel: "base",
        rightLabel: "proposed",
        asOf: services.clock().toISOString(),
      });
      const s = p.speculative.summary;
      const lines = [
        `Speculative plan: ${s.counts.add} to add, ${s.counts.change} to change, ${s.counts.destroy} to destroy` +
          (s.counts.replace > 0 ? `, ${s.counts.replace} to replace` : "") +
          ".",
        ...s.changes.map((c) => `  ${c.action} ${c.addr}`),
      ];
      if (p.outside.length > 0) {
        lines.push(
          `The plan also changes ${p.outside.length} resource(s) outside the new file: ` +
            `${p.outside.map((c) => `${c.action} ${c.addr}`).join(", ")}. A reason is required.`,
        );
      }
      if (p.cloudInit)
        lines.push("", "Cloud-init preview (read only):", p.cloudInit.content.trimEnd());
      lines.push(
        "",
        "A draft pull request is opened and the forge's review decides it. Undo is not offered: " +
          "to withdraw it, close the pull request on the forge." +
          (cut ? " The diff is cut; the full file is in the pull request." : ""),
      );
      return {
        summary: `Open a draft pull request that adds the VM ${p.name} (profile ${a.profile}) at ${p.file.path}`,
        reasonRequired: p.outside.length > 0,
        records: [
          {
            kind: "pull-request",
            id: `${a.profile}#new`,
            label: `Add VM ${p.name}`,
            state: "draft",
          },
        ],
        diff: payload,
        note: lines.join("\n"),
      };
    }),
  run: async ({ services, actor }, a) => {
    operatorOnly({ services, actor });
    return guarded(async () => {
      const out = await provisioningOf(services).propose(actor, {
        profile: a.profile,
        values: a.values,
      });
      return {
        conversationId: a.conversationId,
        proposalId: out.proposal.id,
        number: out.proposal.pr.number,
        url: out.proposal.pr.url,
        name: out.proposal.name,
        proposal: out.proposal as unknown as Record<string, unknown>,
      };
    });
  },
});
