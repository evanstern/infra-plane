// Provisioning wiring (spec 076, docs/provisioning.md): builds the provisioning service over the
// IaC runners, the forge change and history ports, and the hypervisor, plus the
// `vm-proposals.read` job kind. The core sees only ports. No profile builds nothing and the
// feature is absent everywhere (the routes answer empty, vm_preview is left out of every tool set,
// the Inbox kind collects nothing). No forge, repository or IaC tool is contacted here.
//
// The demo (`IP_IAC=fake`) builds one profile, its templates seeded in the demo forge, a fake IaC
// runner whose apply adds the VM to the shared fake hypervisor, and a demo handle that merges a
// fake pull request (the quickstart and e2e control). A deployment's profiles come from the IaC
// file; its forge is the change side of IP_CHANGE_REPOS, and merges are read with the same token.

import { type ProvisioningProfile, provisioningProfileSchema } from "@infra-plane/contracts";
import {
  createProvisioningService,
  createVmProposalsReadJob,
  type ForgeHistoryPort,
  type HypervisorPort,
  type IacRunnerPort,
  type JobKind,
  type ProvisioningForge,
  type ProvisioningService,
  type RecordStorePort,
} from "@infra-plane/core";
import {
  createDemoForgeChange,
  createFakeForge,
  DEMO_CLOUD_INIT_PATH,
  DEMO_FORGE_REPO,
  DEMO_VM_TEMPLATE_PATH,
  type FakeForgeChange,
} from "@infra-plane/forge-fake";
import { createGithubChange, createGithubForge } from "@infra-plane/forge-github";
import {
  createDemoIacRunner,
  type FakeApplyEvent,
  type FakeIacRunner,
} from "@infra-plane/iac-fake";
import type { Config } from "./config.js";
import { buildIacRunners, type IacWiringOptions } from "./iac-wiring.js";

/** The id of the demo profile (quickstart). */
export const DEMO_PROFILE_ID = "demo-vm";

/** The demo's workspace: the demo runner's second workspace. */
const DEMO_WORKSPACE = "compute";

const MIB = 1024 * 1024;

/** The demo profile: a placeholder template, no real provider. */
export const demoProfile = (): ProvisioningProfile =>
  provisioningProfileSchema.parse({
    id: DEMO_PROFILE_ID,
    label: "Demo VM",
    workspace: DEMO_WORKSPACE,
    repo: DEMO_FORGE_REPO,
    base: "main",
    path: "vms/{name}.tf",
    template: DEMO_VM_TEMPLATE_PATH,
    format: "hcl",
    cloudInit: DEMO_CLOUD_INIT_PATH,
    fields: [
      {
        name: "name",
        type: "string",
        label: "Name",
        help: "Lower-case letters, digits and dashes.",
        pattern: "[a-z][a-z0-9-]{1,30}",
      },
      { name: "node", type: "enum", label: "Node", enum: { source: "hv:nodes" } },
      {
        name: "template",
        type: "enum",
        label: "Template",
        help: "The VM template to clone.",
        enum: { source: "hv:templates" },
      },
      { name: "cores", type: "int", label: "Cores", min: 1, max: 8, default: 2 },
      {
        name: "memory",
        type: "int",
        label: "Memory (MiB)",
        min: 512,
        max: 16384,
        default: 2048,
      },
    ],
  });

/** The demo's control: what the forge's merge button does, and a close. */
export interface ProvisioningDemo {
  /** Marks the pull request merged and commits its file into the demo checkout. Throws when unknown. */
  merge(number: number): { readonly number: number; readonly revision: string };
  /** Marks the pull request closed without merging. Throws when unknown. */
  close(number: number): void;
  readonly forge: FakeForgeChange;
  readonly iac: FakeIacRunner;
}

export interface ProvisioningWiringOptions extends IacWiringOptions {
  readonly store: RecordStorePort;
  readonly clock: () => Date;
  readonly hypervisor: HypervisorPort;
  /** Runners built elsewhere (the drift checks share them); omitted: built from the configuration. */
  readonly runners?: readonly IacRunnerPort[];
}

export interface ProvisioningWiring {
  readonly service: ProvisioningService;
  /** The `vm-proposals.read` job kind the scheduler offers. */
  readonly job: JobKind;
  /** The IaC runners the service plans and applies through; the drift checks share them. */
  readonly runners: readonly IacRunnerPort[];
  /** The demo's handle; null outside `IP_IAC=fake`. */
  readonly demo: ProvisioningDemo | null;
}

/** Reads a resource's attribute from a rendered demo file: `key = "value"` or `key = 12`. */
const attr = (text: string, key: string): string | null => {
  const m = new RegExp(`^\\s*${key}\\s*=\\s*"?([^"\\n]*)"?\\s*$`, "m").exec(text);
  return m?.[1] ?? null;
};

/** The demo's apply: each created file becomes a VM on the shared fake hypervisor. */
const applyToHypervisor =
  (hypervisor: HypervisorPort) =>
  async (event: FakeApplyEvent): Promise<void> => {
    const add = (hypervisor as { addVm?: (s: unknown) => unknown }).addVm;
    if (typeof add !== "function") throw new Error("the demo hypervisor cannot add a VM");
    for (const c of event.changes) {
      if (c.action !== "create" || !c.file) continue;
      const name = attr(c.file.content, "name");
      const node = attr(c.file.content, "node");
      if (name === null || node === null) throw new Error("the demo file has no name or node");
      const cores = Number(attr(c.file.content, "cores") ?? 2);
      const memory = Number(attr(c.file.content, "memory") ?? 2048);
      add.call(hypervisor, {
        name,
        node,
        // Stopped, so a VM the e2e walk adds to the shared demo hypervisor never changes what other
        // walks see as running (the Q&A walks ask which VMs run on a node).
        status: "stopped",
        cpuCount: cores,
        memoryMax: memory * MIB,
        diskMax: 20 * 1024 * MIB,
        usage: { cpuPct: 5, memPct: 20 },
      });
    }
  };

const demoWiring = (
  options: ProvisioningWiringOptions,
): {
  runner: FakeIacRunner;
  forge: FakeForgeChange;
  history: ReturnType<typeof createFakeForge>;
  demo: ProvisioningDemo;
} => {
  const runner = createDemoIacRunner({ onApply: applyToHypervisor(options.hypervisor) });
  const forge = createDemoForgeChange();
  // Only the pull requests this demo opens: the demo history's own are about other entities.
  const history = createFakeForge({ commits: [], pullRequests: [] });
  const find = (number: number) => {
    const pr = forge.pullRequests().find((p) => p.repo === DEMO_FORGE_REPO && p.number === number);
    if (!pr) throw new Error(`no pull request ${number}`);
    return pr;
  };
  const record = (
    pr: ReturnType<typeof find>,
    state: "merged" | "closed",
    mergeCommit: string | null,
  ) => {
    const at = options.clock();
    history.putPullRequest({
      repo: pr.repo,
      number: pr.number,
      title: pr.title,
      body: pr.body,
      state,
      headSha: `demo-head-${pr.number}`,
      mergeCommitSha: mergeCommit,
      createdAt: at,
      updatedAt: at,
      mergedAt: state === "merged" ? at : null,
      author: "demo-operator",
      labels: [],
      paths: pr.files.map((f) => f.path),
      url: `https://forge.example.internal/${pr.repo}/pull/${pr.number}`,
    });
  };
  const demo: ProvisioningDemo = {
    forge,
    iac: runner,
    merge(number) {
      const pr = find(number);
      const revision = `demo-merge-${number}`;
      runner.commit(
        DEMO_WORKSPACE,
        revision,
        pr.files.map((f) => ({ path: f.path, content: f.content })),
      );
      record(pr, "merged", revision);
      return { number, revision };
    },
    close(number) {
      record(find(number), "closed", null);
    },
  };
  return { runner, forge, history, demo };
};

/** The provisioning wiring for the configuration, or null when no profile is configured. */
export const buildProvisioningWiring = (
  config: Config,
  options: ProvisioningWiringOptions,
): ProvisioningWiring | null => {
  const ic = config.iac;
  if (ic === null) return null;
  let profiles: readonly ProvisioningProfile[];
  let runners: readonly IacRunnerPort[];
  let forge: ProvisioningForge | undefined;
  let history: ForgeHistoryPort | undefined;
  let demo: ProvisioningDemo | null = null;
  if (ic.source === "fake") {
    const d = demoWiring(options);
    demo = d.demo;
    profiles = [demoProfile()];
    runners = [d.runner];
    forge = { port: d.forge, repos: [DEMO_FORGE_REPO] };
    history = d.history;
  } else {
    if (ic.profiles.length === 0) return null;
    profiles = ic.profiles;
    runners = options.runners ?? buildIacRunners(config, options);
    const change = config.change;
    if (change) {
      forge = {
        port: createGithubChange({ baseUrl: change.apiUrl, token: change.token }),
        repos: change.repos,
      };
      const read = config.history ?? change;
      history = createGithubForge({ baseUrl: read.apiUrl, token: read.token });
    }
  }
  const service = createProvisioningService({
    store: options.store,
    clock: options.clock,
    profiles,
    iac: runners,
    hypervisor: options.hypervisor,
    ...(forge ? { forge } : {}),
    ...(history ? { history } : {}),
  });
  return { service, job: createVmProposalsReadJob(service), runners, demo };
};
