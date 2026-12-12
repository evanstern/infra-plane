// The provisioning service (spec 076, ADR-0064). A provisioning profile turns a validated form
// into a rendered file and a speculative plan; a proposal opens that file as a draft pull request;
// once the pull request merges, an apply basis plans the workspace at the merge revision for the
// `iac.apply` gate family. Two stored records: `vm-proposal` (the form's result and its pull
// request) and `iac-apply` (one per apply: outcome, addresses and counts, never a value).
//
// Nothing here applies: `applySavedPlan` is called only by the gate family, after the operator
// approved the plan. A saved plan is held by the runner; the service keeps only its handle (an id,
// the plan hash and an expiry), which carries no plan content.

import { createHash } from "node:crypto";
import {
  describeIacCounts,
  type FieldValue,
  type IacApplyView,
  type IacPlanSummary,
  outsideChanges,
  type ProvisioningProfile,
  type ProvisioningProfilesResponse,
  type ProvisioningProfileView,
  type VmPreview,
  type VmProposalState,
  type VmProposalView,
} from "@infra-plane/contracts";
import { type Actor, actorKeyOf } from "../../domain/audit.js";
import { newId } from "../../domain/ids.js";
import { GateError } from "../../domain/plan.js";
import { redactSecrets } from "../../domain/redact.js";
import { isPortError, PortError } from "../../ports/errors.js";
import type { ForgeChangePort } from "../../ports/forge-change.js";
import { type ForgeHistoryPort, isForgeRateLimited } from "../../ports/forge-history.js";
import type { HypervisorPort } from "../../ports/hypervisor.js";
import type {
  IacApplyResult,
  IacPlanHandle,
  IacProgressEvent,
  IacRunnerPort,
} from "../../ports/iac-runner.js";
import type { RecordStorePort, StoredRecord } from "../../ports/record-store.js";
import {
  type EnumOptions,
  filePathFor,
  normalizeValues,
  PROVISIONING_DOC,
  ProvisioningError,
  renderCloudInit,
  renderProposalFile,
} from "./render.js";

/** The page section that says how to keep the checkout current. */
export const KEEP_CURRENT_DOC = "docs/iac-runners.md#keeping-the-checkout-current";

export interface ProvisioningForge {
  readonly port: ForgeChangePort;
  /** `owner/name` of every repository a proposal may target. */
  readonly repos: readonly string[];
}

export interface ProvisioningServiceOptions {
  readonly store: RecordStorePort;
  readonly clock: () => Date;
  readonly profiles: readonly ProvisioningProfile[];
  /** The IaC runners; each serves its own workspaces. */
  readonly iac: readonly IacRunnerPort[];
  /** Where a proposal's draft pull request opens; absent: nothing can be proposed. */
  readonly forge?: ProvisioningForge;
  /** Pull request states, for the refresh; absent: proposals never leave `open` on their own. */
  readonly history?: ForgeHistoryPort;
  readonly hypervisor: HypervisorPort;
  /** The longest a plan or a forge read may take. Default 120 s. */
  readonly stepTimeoutMs?: number;
}

export interface ProposeInput {
  readonly profile: string;
  readonly values: Readonly<Record<string, unknown>>;
}

/** What an apply plan is asked for: a proposal, or a workspace at a revision. */
export interface ApplyAsk {
  readonly proposal?: string;
  readonly workspace?: string;
  readonly revision?: string;
}

export interface ApplyBasis {
  readonly workspace: string;
  /** The revision the plan was asked for: the proposal's merge commit. */
  readonly targetRevision: string;
  /** The checkout's HEAD when the plan was saved. */
  readonly head: string;
  readonly proposal: VmProposalView | null;
  readonly handle: IacPlanHandle;
  readonly summary: IacPlanSummary;
}

export interface RecordApplyInput {
  readonly planId: string;
  readonly workspace: string;
  readonly revision: string;
  readonly planHash: string;
  readonly proposalId: string | null;
  readonly result: IacApplyResult;
}

export interface ProvisioningService {
  /** Whether any profile is configured. */
  configured(): boolean;
  profiles(): Promise<ProvisioningProfilesResponse>;
  preview(profile: string, values: Readonly<Record<string, unknown>>): Promise<VmPreview>;
  propose(
    actor: Actor,
    input: ProposeInput,
  ): Promise<{ readonly proposal: VmProposalView; readonly preview: VmPreview }>;
  list(): Promise<VmProposalView[]>;
  get(id: string): Promise<VmProposalView | null>;
  /** Reads the state of every open proposal's pull request. */
  refresh(deadline?: Date): Promise<{ readonly checked: number; readonly changed: number }>;
  applyBasis(ask: ApplyAsk, deadline: Date): Promise<ApplyBasis>;
  /** Runs a saved plan. Only the gate family calls this, for an approved plan. */
  applySavedPlan(
    workspace: string,
    handle: IacPlanHandle,
    deadline: Date,
    onProgress?: (e: IacProgressEvent) => void,
  ): Promise<IacApplyResult>;
  discardPlan(workspace: string, handle: IacPlanHandle): Promise<void>;
  /** The checkout's HEAD, or null when the runner cannot say. Never throws for a runner failure. */
  headOf(workspace: string): Promise<string | null>;
  recordApply(input: RecordApplyInput): Promise<IacApplyView>;
  listApplies(limit?: number): Promise<IacApplyView[]>;
}

// ---- stored records -------------------------------------------------------------------------

interface ProposalRecord extends StoredRecord {
  readonly updatedAt: string;
  readonly profile: string;
  readonly name: string;
  readonly values: Readonly<Record<string, FieldValue>>;
  readonly file: { readonly path: string; readonly sha256: string };
  readonly pr: VmProposalView["pr"];
  readonly speculative: IacPlanSummary;
  readonly state: VmProposalState;
  readonly applyPlanId: string | null;
  readonly createdBy: string;
}

interface ApplyRecord extends StoredRecord {
  readonly workspace: string;
  readonly revision: string;
  readonly planHash: string;
  readonly planId: string;
  readonly outcome: IacApplyView["outcome"];
  readonly counts: IacApplyView["counts"];
  readonly addresses: IacApplyView["addresses"];
  readonly errorWord: IacApplyView["errorWord"];
  readonly durationMs: number;
  readonly proposalId: string | null;
}

const proposalView = (r: ProposalRecord): VmProposalView => ({
  id: r.id,
  createdAt: r.createdAt.toISOString(),
  updatedAt: r.updatedAt,
  profile: r.profile,
  name: r.name,
  values: { ...r.values },
  file: { ...r.file },
  pr: { ...r.pr },
  speculative: r.speculative,
  state: r.state,
  applyPlanId: r.applyPlanId,
  createdBy: r.createdBy,
});

const applyView = (r: ApplyRecord): IacApplyView => ({
  id: r.id,
  createdAt: r.createdAt.toISOString(),
  workspace: r.workspace,
  revision: r.revision,
  planHash: r.planHash,
  planId: r.planId,
  outcome: r.outcome,
  counts: r.counts,
  addresses: r.addresses,
  errorWord: r.errorWord,
  durationMs: r.durationMs,
  proposalId: r.proposalId,
});

const TEMPLATE_TTL_MS = 60_000;
const DEFAULT_STEP_MS = 120_000;
const LIST_LIMIT = 200;
/** States that keep a VM name reserved before the hypervisor lists the VM. */
const RESERVING: readonly VmProposalState[] = ["open", "merged", "failed"];

const refuse = (code: ProvisioningError["code"], message: string): never => {
  throw new ProvisioningError(code, message);
};

const sha10 = (s: string): string => createHash("sha256").update(s).digest("hex").slice(0, 10);

export const createProvisioningService = (
  opts: ProvisioningServiceOptions,
): ProvisioningService => {
  const { store, clock, hypervisor } = opts;
  const stepMs = opts.stepTimeoutMs ?? DEFAULT_STEP_MS;
  const deadline = (): Date => new Date(clock().getTime() + stepMs);
  const byId = new Map(opts.profiles.map((p) => [p.id, p]));

  const runnerFor = (workspace: string): IacRunnerPort | null =>
    opts.iac.find((r) => r.describe().workspaces.some((w) => w.id === workspace)) ?? null;
  const capsOf = (r: IacRunnerPort) =>
    r.describe().capabilities ?? { plan: false, apply: false, revision: false };

  const profileOf = (id: string): ProvisioningProfile => {
    const p = byId.get(id);
    if (!p) {
      return refuse("vm.field_invalid", `no provisioning profile ${id} (see ${PROVISIONING_DOC})`);
    }
    return p;
  };

  const forgeFor = (repo: string): ProvisioningForge => {
    const f = opts.forge;
    if (!f) {
      return refuse(
        "iac.apply_unsupported",
        `no forge is configured for changes, so a VM cannot be proposed (see ${PROVISIONING_DOC})`,
      );
    }
    if (!f.repos.includes(repo)) {
      return refuse(
        "iac.apply_unsupported",
        `repository ${repo} is not in the configured list of repositories (see ${PROVISIONING_DOC})`,
      );
    }
    return f;
  };

  const planningRunner = (profile: ProvisioningProfile): IacRunnerPort => {
    const r = runnerFor(profile.workspace);
    if (!r) {
      return refuse(
        "iac.apply_unsupported",
        `workspace ${profile.workspace} of profile ${profile.id} is not served by any IaC runner (see ${PROVISIONING_DOC})`,
      );
    }
    if (!capsOf(r).plan || r.speculativePlan === undefined) {
      return refuse(
        "iac.apply_unsupported",
        `the IaC runner for workspace ${profile.workspace} cannot plan (see ${PROVISIONING_DOC})`,
      );
    }
    return r;
  };

  // ---- template cache -----------------------------------------------------------------------

  const templates = new Map<string, { at: number; text: string | null }>();
  const readTemplate = async (
    forge: ProvisioningForge,
    repo: string,
    ref: string,
    path: string,
  ): Promise<string | null> => {
    const key = `${repo}@${ref}:${path}`;
    const hit = templates.get(key);
    const now = clock().getTime();
    if (hit && now - hit.at < TEMPLATE_TTL_MS) return hit.text;
    const text = await forge.port.readFile({ repo, ref, path }, deadline());
    templates.set(key, { at: now, text });
    return text;
  };

  // ---- options and names --------------------------------------------------------------------

  /** Resolves the options of every `hv:*` enum field; a source that cannot answer has none. */
  const enumOptions = async (profile: ProvisioningProfile): Promise<Record<string, string[]>> => {
    const out: Record<string, string[]> = {};
    const caps = hypervisor.capabilities();
    const cache = new Map<string, string[] | null>();
    const source = async (s: string): Promise<string[] | null> => {
      const hit = cache.get(s);
      if (hit !== undefined) return hit;
      let v: string[] | null = null;
      try {
        if (s === "hv:nodes") {
          v = (await hypervisor.listNodes())
            .filter((n) => n.status !== "offline")
            .map((n) => n.name);
        } else if (s === "hv:templates" && caps.templates === true && hypervisor.listTemplates) {
          v = (await hypervisor.listTemplates()).map((t) => t.name);
        } else if (s === "hv:storages" && caps.storages === true && hypervisor.listStorages) {
          const all = await hypervisor.listStorages();
          const images = all.filter((x) => x.content.includes("images"));
          v = (images.length > 0 ? images : all).map((x) => x.id);
        } else if (s === "hv:bridges" && caps.bridges === true && hypervisor.listBridges) {
          v = (await hypervisor.listBridges()).map((b) => b.name);
        }
      } catch (e) {
        if (!isPortError(e, "Unreachable")) throw e;
      }
      const unique = v === null ? null : [...new Set(v)].sort();
      cache.set(s, unique);
      return unique;
    };
    for (const f of profile.fields) {
      if (f.type !== "enum" || !f.enum || f.enum.source === "static") continue;
      const o = await source(f.enum.source);
      if (o !== null) out[f.name] = o;
    }
    return out;
  };

  const allProposals = async (): Promise<ProposalRecord[]> => {
    const page = await store.query<ProposalRecord>("vm-proposal", {}, { limit: LIST_LIMIT });
    return page.items.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  };

  const checkName = async (name: string): Promise<void> => {
    const lower = name.toLowerCase();
    const vms = await hypervisor.listVms();
    if (vms.some((v) => v.name.toLowerCase() === lower)) {
      refuse("vm.name_taken", `a VM named ${name} already exists`);
    }
    const taken = (await allProposals()).find(
      (p) => RESERVING.includes(p.state) && p.name.toLowerCase() === lower,
    );
    if (taken) refuse("vm.name_taken", `proposal ${taken.id} already uses the name ${name}`);
  };

  // ---- profiles -----------------------------------------------------------------------------

  const unavailable = async (p: ProvisioningProfile): Promise<string | null> => {
    const f = opts.forge;
    if (!f || !f.repos.includes(p.repo)) {
      return `repository ${p.repo} is not in the configured list of repositories`;
    }
    const r = runnerFor(p.workspace);
    if (!r) return `workspace ${p.workspace} is not served by any IaC runner`;
    if (!capsOf(r).plan) return `the IaC runner for workspace ${p.workspace} cannot plan`;
    try {
      if ((await readTemplate(f, p.repo, p.base, p.template)) === null) {
        return `the template ${p.template} is missing on ${p.base} of ${p.repo}`;
      }
      if (p.cloudInit && (await readTemplate(f, p.repo, p.base, p.cloudInit)) === null) {
        return `the cloud-init template ${p.cloudInit} is missing on ${p.base} of ${p.repo}`;
      }
    } catch {
      return `the template could not be read from ${p.repo}`;
    }
    return null;
  };

  const profileView = async (p: ProvisioningProfile): Promise<ProvisioningProfileView> => {
    const options = await enumOptions(p);
    const reason = await unavailable(p);
    return {
      id: p.id,
      label: p.label,
      workspace: p.workspace,
      repo: p.repo,
      base: p.base,
      path: p.path,
      format: p.format,
      hasCloudInit: p.cloudInit !== undefined,
      fields: p.fields.map((field) => ({
        field,
        options:
          field.type !== "enum" || !field.enum
            ? null
            : field.enum.source === "static"
              ? [...field.enum.values]
              : (options[field.name] ?? null),
      })),
      available: reason === null,
      unavailableReason: reason,
    };
  };

  // ---- preview ------------------------------------------------------------------------------

  const previewOf = async (
    p: ProvisioningProfile,
    raw: Readonly<Record<string, unknown>>,
  ): Promise<{ preview: VmPreview; values: Record<string, FieldValue> }> => {
    const runner = planningRunner(p);
    const forge = forgeFor(p.repo);
    const values = normalizeValues(p, raw, (await enumOptions(p)) as EnumOptions);
    const name = String(values.name);
    await checkName(name);
    const tmpl = await readTemplate(forge, p.repo, p.base, p.template);
    if (tmpl === null) {
      return refuse(
        "vm.template_missing",
        `profile ${p.id}: the template ${p.template} is missing on ${p.base} of ${p.repo} (see ${PROVISIONING_DOC})`,
      );
    }
    const file = renderProposalFile(p, tmpl, values);
    let cloudInit: VmPreview["cloudInit"] = null;
    if (p.cloudInit !== undefined) {
      const ci = await readTemplate(forge, p.repo, p.base, p.cloudInit);
      if (ci === null) {
        return refuse(
          "vm.template_missing",
          `profile ${p.id}: the cloud-init template ${p.cloudInit} is missing on ${p.base} of ${p.repo} (see ${PROVISIONING_DOC})`,
        );
      }
      cloudInit = renderCloudInit(p, ci, values);
    }
    const planned = await (runner.speculativePlan as NonNullable<typeof runner.speculativePlan>)(
      p.workspace,
      [{ path: filePathFor(p, name), content: file.content }],
      deadline(),
    );
    const speculative: VmPreview["speculative"] =
      planned.state === "planned"
        ? { state: "planned", summary: planned.summary }
        : { state: "failed", errorWord: planned.errorWord };
    return {
      preview: {
        profile: p.id,
        name,
        file,
        cloudInit,
        speculative,
        outside: planned.state === "planned" ? outsideChanges(planned.summary) : [],
      },
      values,
    };
  };

  // ---- records ------------------------------------------------------------------------------

  const updateProposal = async (
    id: string,
    change: (r: ProposalRecord) => ProposalRecord | null,
  ): Promise<ProposalRecord | null> => {
    for (let attempt = 0; attempt < 3; attempt++) {
      const cur = await store.get<ProposalRecord>("vm-proposal", id);
      if (!cur) return null;
      const next = change(cur);
      if (next === null) return cur;
      const stamped: ProposalRecord = {
        ...next,
        version: cur.version + 1,
        updatedAt: clock().toISOString(),
      };
      try {
        await store.compareAndSet("vm-proposal", id, cur.version, stamped);
        return stamped;
      } catch (e) {
        if (!isPortError(e, "VersionConflict")) throw e;
      }
    }
    throw new PortError("VersionConflict", `proposal ${id} kept changing`);
  };

  const readPr = async (rec: ProposalRecord, at: Date): Promise<ProposalRecord> => {
    if (!opts.history) return rec;
    let pr: Awaited<ReturnType<ForgeHistoryPort["getPullRequest"]>>;
    try {
      pr = await opts.history.getPullRequest(rec.pr.repo, rec.pr.number, at);
    } catch (e) {
      if (isForgeRateLimited(e) || e instanceof PortError) return rec;
      throw e;
    }
    if (pr === null || pr.state === rec.pr.state) return rec;
    const next = await updateProposal(rec.id, (cur) =>
      cur.state !== "open"
        ? null
        : {
            ...cur,
            pr: { ...cur.pr, state: pr.state, mergeCommit: pr.mergeCommitSha },
            state: pr.state === "merged" ? "merged" : pr.state === "closed" ? "closed" : cur.state,
          },
    );
    return next ?? rec;
  };

  // ---- proposals ----------------------------------------------------------------------------

  const prBody = (p: ProvisioningProfile, preview: VmPreview): string => {
    const lines: string[] = [
      `Adds the VM \`${preview.name}\` through the profile \`${p.id}\` (${p.label}).`,
      "",
    ];
    if (preview.speculative.state === "planned") {
      const s = preview.speculative.summary;
      lines.push(`Plan: ${describeIacCounts(s.counts)}.`, "");
      for (const c of s.changes) lines.push(`- ${c.action} ${redactSecrets(c.addr)}`);
    }
    lines.push(
      "",
      "Drafted by infra-plane. The plan above is a speculative plan of the workspace with this file added. " +
        "Review it here; merging is yours. After the merge, an apply plan in infra-plane runs the change once you approve it.",
    );
    return lines.join("\n");
  };

  const requireOperator = (actor: Actor): void => {
    if (actor.kind !== "operator") {
      throw new GateError("not-operator", "only an operator can propose a VM");
    }
  };

  const service: ProvisioningService = {
    configured: () => opts.profiles.length > 0,

    async profiles() {
      return { profiles: await Promise.all(opts.profiles.map(profileView)) };
    },

    async preview(profile, raw) {
      return (await previewOf(profileOf(profile), raw)).preview;
    },

    async propose(actor, input) {
      requireOperator(actor);
      const p = profileOf(input.profile);
      const { preview, values } = await previewOf(p, input.values);
      if (preview.speculative.state === "failed") {
        return refuse(
          "iac.plan_failed",
          `the speculative plan failed (${preview.speculative.errorWord}); fix that before opening a pull request`,
        );
      }
      const forge = forgeFor(p.repo);
      let opened: Awaited<ReturnType<ForgeChangePort["openPullRequest"]>>;
      try {
        opened = await forge.port.openPullRequest(
          {
            repo: p.repo,
            base: p.base,
            branch: `infra-plane/vm-${preview.name}-${sha10(`${p.id}\n${preview.file.sha256}`)}`,
            title: `Add VM ${preview.name} (${p.label})`,
            body: prBody(p, preview),
            files: [{ path: preview.file.path, content: preview.file.content }],
            draft: true,
          },
          deadline(),
        );
      } catch (e) {
        if (isPortError(e, "Exists")) {
          return refuse(
            "vm.name_taken",
            `a branch for ${preview.name} already exists in ${p.repo}; close or merge that pull request first`,
          );
        }
        throw e;
      }
      const now = clock();
      const rec: ProposalRecord = {
        id: newId("vm-proposal"),
        version: 1,
        createdAt: now,
        updatedAt: now.toISOString(),
        profile: p.id,
        name: preview.name,
        values,
        file: { path: preview.file.path, sha256: preview.file.sha256 },
        pr: {
          repo: p.repo,
          number: opened.number,
          url: opened.url,
          state: "open",
          mergeCommit: null,
        },
        speculative: preview.speculative.summary,
        state: "open",
        applyPlanId: null,
        createdBy: actorKeyOf(actor),
      };
      await store.put("vm-proposal", rec);
      return { proposal: proposalView(rec), preview };
    },

    async list() {
      return (await allProposals()).map(proposalView);
    },

    async get(id) {
      const r = await store.get<ProposalRecord>("vm-proposal", id);
      return r ? proposalView(r) : null;
    },

    async refresh(at = deadline()) {
      const open = (await allProposals()).filter((p) => p.state === "open");
      let changed = 0;
      for (const rec of open) {
        const next = await readPr(rec, at);
        if (next.state !== rec.state) changed += 1;
      }
      return { checked: open.length, changed };
    },

    // ---- apply ----------------------------------------------------------------------------

    async applyBasis(ask, at) {
      let proposal: ProposalRecord | null = null;
      let workspace: string;
      let target: string;
      if (ask.proposal !== undefined) {
        const rec = await store.get<ProposalRecord>("vm-proposal", ask.proposal);
        if (!rec) throw new GateError("not-found", `no VM proposal ${ask.proposal}`);
        proposal = rec.state === "open" ? await readPr(rec, at) : rec;
        if (proposal.state === "open") {
          throw new GateError(
            "precheck-failed",
            `the pull request for ${proposal.name} is not merged yet`,
          );
        }
        if (proposal.state === "closed") {
          throw new GateError(
            "precheck-failed",
            `the pull request for ${proposal.name} was closed`,
          );
        }
        if (proposal.state === "provisioned") {
          throw new GateError("precheck-failed", `${proposal.name} is already provisioned`);
        }
        if (proposal.pr.mergeCommit === null) {
          throw new GateError(
            "precheck-failed",
            `the forge gave no merge commit for the pull request of ${proposal.name}`,
          );
        }
        target = proposal.pr.mergeCommit;
        workspace = profileOf(proposal.profile).workspace;
      } else {
        if (!ask.workspace || !ask.revision) {
          throw new GateError(
            "bad-input",
            "an apply takes a proposal, or a workspace and a revision",
          );
        }
        workspace = ask.workspace;
        target = ask.revision;
      }
      const runner = runnerFor(workspace);
      if (!runner) {
        throw new GateError("not-found", `no IaC runner serves workspace ${workspace}`);
      }
      const caps = capsOf(runner);
      if (!caps.plan || !caps.apply || !caps.revision || !runner.plan || !runner.revision) {
        return refuse(
          "iac.apply_unsupported",
          `the IaC runner for workspace ${workspace} cannot plan, apply and name revisions (see docs/iac-runners.md)`,
        );
      }
      const rev = await runner.revision(workspace, target);
      if (rev.head === null) {
        return refuse(
          "iac.apply_unsupported",
          `workspace ${workspace} is not a git checkout, so its revision cannot be checked (see ${KEEP_CURRENT_DOC})`,
        );
      }
      if (rev.containsSince !== true) {
        return refuse(
          "iac.behind",
          `the checkout of workspace ${workspace} is at ${rev.head} and does not contain the merge revision ${target}; bring it up to date (see ${KEEP_CURRENT_DOC})`,
        );
      }
      const planned = await runner.plan(workspace, at);
      if (planned.state === "failed") {
        return refuse(
          "iac.plan_failed",
          `the plan of workspace ${workspace} failed (${planned.errorWord})`,
        );
      }
      const s = planned.summary;
      if (s.changes.length === 0 && Object.values(s.counts).every((n) => n === 0)) {
        await runner.discard?.(planned.handle);
        throw new GateError(
          "precheck-failed",
          `nothing to apply: workspace ${workspace} already matches its configuration at ${rev.head}`,
        );
      }
      return {
        workspace,
        targetRevision: target,
        head: planned.revision ?? rev.head,
        proposal: proposal ? proposalView(proposal) : null,
        handle: planned.handle,
        summary: {
          ...s,
          changes: s.changes.map((c) => ({ ...c, addr: redactSecrets(c.addr) })),
        },
      };
    },

    async applySavedPlan(workspace, handle, at, onProgress) {
      const runner = runnerFor(workspace);
      if (!runner?.apply) {
        throw new GateError(
          "unsupported",
          `the IaC runner for workspace ${workspace} cannot apply`,
        );
      }
      return runner.apply(handle, at, onProgress);
    },

    async discardPlan(workspace, handle) {
      try {
        await runnerFor(workspace)?.discard?.(handle);
      } catch {
        // a plan that cannot be discarded expires on its own
      }
    },

    async headOf(workspace) {
      const runner = runnerFor(workspace);
      if (!runner?.revision) return null;
      try {
        return (await runner.revision(workspace)).head;
      } catch {
        return null;
      }
    },

    async recordApply(input) {
      const r = input.result;
      const outcome: ApplyRecord["outcome"] =
        r.state === "applied" ? "applied" : r.errorWord === "stale" ? "stale" : "failed";
      const rec: ApplyRecord = {
        id: newId("iac-apply"),
        version: 1,
        createdAt: clock(),
        workspace: input.workspace,
        revision: input.revision,
        planHash: input.planHash,
        planId: input.planId,
        outcome,
        counts: r.counts,
        addresses: r.addresses.map((a) => ({ addr: redactSecrets(a.addr), action: a.action })),
        errorWord: r.state === "failed" ? r.errorWord : null,
        durationMs: Math.max(0, Math.round(r.durationMs)),
        proposalId: input.proposalId,
      };
      await store.put("iac-apply", rec);
      if (input.proposalId !== null && outcome !== "stale") {
        await updateProposal(input.proposalId, (cur) => ({
          ...cur,
          state: outcome === "applied" ? "provisioned" : "failed",
          applyPlanId: input.planId,
        }));
      }
      return applyView(rec);
    },

    async listApplies(limit = 50) {
      const page = await store.query<ApplyRecord>("iac-apply", {}, { limit: LIST_LIMIT });
      return page.items
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
        .slice(0, limit)
        .map(applyView);
    },
  };
  return service;
};
