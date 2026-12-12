// Demo data for the fake host-facts adapter, placed on the fake hypervisor's VMs:
//   vm:9001 demo-web  security updates pending
//   vm:9002 demo-db   reboot required
//   vm:9003 demo-ci   clean
//   vm:9004 demo-off  unreachable
// Keys are shared across hosts so the key table has something to show.
import type { HostFacts } from "@infra-plane/core";
import { createFakeHostActions, type FakeHostActions } from "./actions.js";
import { createFakeHostCommand, type FakeHostCommand } from "./command.js";
import {
  createFakeHostFacts,
  demoFingerprint,
  type FakeHostFacts,
  type FakeHostSeed,
} from "./fake.js";

export const DEMO_HOST_ENTITIES = ["vm:9001", "vm:9002", "vm:9003", "vm:9004"] as const;

const ADMIN = demoFingerprint("admin");
const DEPLOY = demoFingerprint("deploy");
const BACKUP = demoFingerprint("backup");

const ubuntu: NonNullable<HostFacts["os"]> = {
  family: "ubuntu",
  version: "22.04",
  name: "Ubuntu 22.04.4 LTS",
};

const accounts = (extra: string[] = []): NonNullable<HostFacts["accounts"]> => [
  { name: "root", uid: 0, shell: "/bin/bash", passwordSet: false },
  { name: "opsuser", uid: 1000, shell: "/bin/bash", passwordSet: true },
  ...extra.map((name, i) => ({
    name,
    uid: 1001 + i,
    shell: "/bin/sh",
    passwordSet: false as boolean | null,
  })),
];

const demoHosts: FakeHostSeed[] = [
  {
    entity: "vm:9001",
    os: ubuntu,
    packageManager: "apt",
    updates: {
      pending: 12,
      security: 3,
      items: [
        { name: "openssl", version: "3.0.2-0ubuntu1.15", security: true },
        { name: "libssl3", version: "3.0.2-0ubuntu1.15", security: true },
        { name: "tzdata", version: "2024a-0ubuntu0.22.04.1", security: true },
        { name: "curl", version: "7.81.0-1ubuntu1.16", security: false },
        { name: "vim", version: "2:8.2.3995-1ubuntu2.17", security: false },
      ],
      truncated: false,
    },
    reboot: { required: false, reason: null },
    accounts: accounts(),
    keys: [
      {
        fingerprint: ADMIN,
        type: "ssh-ed25519",
        comment: "admin@example.internal",
        accounts: ["opsuser", "root"],
      },
      {
        fingerprint: DEPLOY,
        type: "ssh-ed25519",
        comment: "deploy@example.internal",
        accounts: ["opsuser"],
      },
    ],
    unreadable: [],
  },
  {
    entity: "vm:9002",
    os: ubuntu,
    packageManager: "apt",
    updates: {
      pending: 2,
      security: 0,
      items: [
        { name: "curl", version: "7.81.0-1ubuntu1.16", security: false },
        { name: "vim", version: "2:8.2.3995-1ubuntu2.17", security: false },
      ],
      truncated: false,
    },
    reboot: { required: true, reason: "new kernel" },
    accounts: accounts(["svc-backup"]),
    keys: [
      {
        fingerprint: ADMIN,
        type: "ssh-ed25519",
        comment: "admin@example.internal",
        accounts: ["opsuser"],
      },
      {
        fingerprint: BACKUP,
        type: "ssh-ed25519",
        comment: "backup@example.internal",
        accounts: ["svc-backup"],
      },
    ],
    unreadable: [],
  },
  {
    entity: "vm:9003",
    os: { family: "debian", version: "12", name: "Debian GNU/Linux 12 (bookworm)" },
    packageManager: "apt",
    updates: { pending: 0, security: 0, items: [], truncated: false },
    reboot: { required: false, reason: null },
    accounts: accounts(),
    keys: [
      {
        fingerprint: ADMIN,
        type: "ssh-ed25519",
        comment: "admin@example.internal",
        accounts: ["opsuser"],
      },
      {
        fingerprint: DEPLOY,
        type: "ssh-ed25519",
        comment: "deploy@example.internal",
        accounts: ["opsuser"],
      },
    ],
    unreadable: [],
  },
  {
    entity: "vm:9004",
    os: null,
    packageManager: "unknown",
    updates: null,
    reboot: null,
    accounts: null,
    keys: null,
    unreadable: [],
  },
];

/** The demo adapter; `vm:9004` always fails as unreachable. */
export const createDemoHostFacts = (opts: { clock?: () => Date } = {}): FakeHostFacts => {
  const fake = createFakeHostFacts({
    hosts: demoHosts,
    ...(opts.clock ? { clock: opts.clock } : {}),
  });
  fake.setError("vm:9004", "unreachable");
  return fake;
};

/**
 * The demo patching (ADR-0042) over the same fake hosts: `vm:9001` patches cleanly, `vm:9002` then
 * needs a reboot, `vm:9003`'s package manager fails, and `vm:9004` is unreachable. A successful patch
 * changes what the facts report, so the hygiene view shows "up to date" after a re-collect.
 */
export const createDemoHostActions = (opts: {
  readonly facts: FakeHostFacts;
  readonly clock?: () => Date;
}): FakeHostActions => {
  const fake = createFakeHostActions({
    facts: opts.facts,
    behaviours: { "vm:9001": "clean", "vm:9002": "reboot", "vm:9003": "fails" },
    ...(opts.clock ? { clock: opts.clock } : {}),
  });
  fake.setError("vm:9004", "unreachable");
  return fake;
};

/** The demo runbook account's user name (spec 119); a placeholder, like every demo value. */
export const DEMO_RUNBOOK_ACCOUNT = "ip-runbook";

/**
 * The demo host commands (ADR-0075, spec 119): `vm:9004` has a runbook account, and the one command
 * the demo runbook runs there returns a fixed output. Any other command prints `ok`.
 */
export const DEMO_RUNBOOK_COMMAND = "uptime";
export const createDemoHostCommand = (opts: { clock?: () => Date } = {}): FakeHostCommand =>
  createFakeHostCommand({
    targets: [{ entity: "vm:9004", account: DEMO_RUNBOOK_ACCOUNT }],
    outputs: {
      [DEMO_RUNBOOK_COMMAND]: {
        stdout: " 10:04:12 up 3 days,  4:21,  0 users,  load average: 0.01, 0.02, 0.00\n",
      },
    },
    ...(opts.clock ? { clock: opts.clock } : {}),
  });
