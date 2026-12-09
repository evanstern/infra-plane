// Fixture data for the gallery and the component tests. Fixtures only: hosts use
// example.internal, addresses come from RFC 5737 ranges, names start with demo-.
import type { AuditEntry, PlanDetail } from "~/lib/api";

const base: PlanDetail = {
  id: "plan-demo-0001",
  version: 3,
  createdAt: "2026-12-09T12:00:00Z",
  action: "vm.reboot",
  target: { adapter: "fake", node: "node-a", vmid: 9001, name: "demo-web" },
  vmid: 9001,
  params: {},
  requestedBy: { kind: "agent", keyId: "demo-agent" },
  fingerprint: {
    status: "running",
    node: "node-a",
    name: "demo-web",
    lock: null,
    configDigest: "9f2c41ab77d0e1c3",
    targetCounter: 12,
    snapshotPresent: null,
  },
  steps: [
    {
      index: 0,
      kind: "vm.reboot",
      params: {},
      status: "pending",
      taskRef: null,
      startedAt: null,
      endedAt: null,
      message: null,
    },
  ],
  destructive: false,
  status: "pending",
  expiresAt: "2026-12-09T12:15:00Z",
  updatedAt: "2026-12-09T12:00:00Z",
  approvalId: null,
  outcome: null,
  outcomeMessage: null,
  approval: null,
  trail: [],
};

export const planReboot: PlanDetail = base;

export const planRollback: PlanDetail = {
  ...base,
  id: "plan-demo-0002",
  action: "snapshot.rollback",
  target: { adapter: "fake", node: "node-a", vmid: 9002, name: "demo-db" },
  vmid: 9002,
  params: { name: "before-upgrade" },
  requestedBy: { kind: "agent", keyId: "demo-agent" },
  destructive: true,
  fingerprint: {
    status: "running",
    node: "node-a",
    name: "demo-db",
    lock: null,
    configDigest: "5a10c6e2b9d34f81",
    targetCounter: 31,
    snapshotPresent: true,
  },
  steps: [
    {
      index: 0,
      kind: "snapshot.create",
      params: { name: "ip-safety-3f9a12bc" },
      status: "pending",
      taskRef: null,
      startedAt: null,
      endedAt: null,
      message: null,
    },
    {
      index: 1,
      kind: "snapshot.rollback",
      params: { name: "before-upgrade" },
      status: "pending",
      taskRef: null,
      startedAt: null,
      endedAt: null,
      message: null,
    },
  ],
};

export const planApplied: PlanDetail = {
  ...base,
  id: "plan-demo-0003",
  status: "applied",
  outcome: "succeeded",
  approval: {
    decision: "approve",
    operator: {
      subject: "demo-operator",
      issuer: "https://issuer.example.internal",
      displayName: "demo-operator",
    },
    planVersion: 3,
    decidedAt: "2026-12-09T12:02:00Z",
  },
  steps: [{ ...(base.steps[0] as PlanDetail["steps"][number]), status: "succeeded" }],
};

const hash = (n: number) => `${n.toString(16).padStart(2, "0")}c4a9e07b31d5f268a0b9c7d1e3f45a6b`;

export const auditEntries: AuditEntry[] = [
  {
    id: "a1",
    seq: 41,
    at: "2026-12-09T12:00:00Z",
    actor: { kind: "agent", keyId: "demo-agent" },
    actorKey: "agent:demo-agent",
    surface: "mcp",
    tool: "plan_change",
    target: { vmid: 9001 },
    args: { action: "vm.reboot", vmid: 9001 },
    planId: "plan-demo-0001",
    outcome: "allowed",
    reason: null,
    hash: hash(41),
  },
  {
    id: "a2",
    seq: 42,
    at: "2026-12-09T12:02:00Z",
    actor: {
      kind: "operator",
      subject: "demo-operator",
      issuer: "https://issuer.example.internal",
    },
    actorKey: "operator:demo-operator",
    surface: "web",
    tool: "approve_plan",
    target: { vmid: 9001 },
    args: { planVersion: 3 },
    planId: "plan-demo-0001",
    outcome: "succeeded",
    reason: null,
    hash: hash(42),
  },
  {
    id: "a3",
    seq: 43,
    at: "2026-12-09T12:03:00Z",
    actor: { kind: "agent", keyId: "demo-agent" },
    actorKey: "agent:demo-agent",
    surface: "mcp",
    tool: "apply_change",
    target: { vmid: 9002 },
    args: { planId: "plan-demo-0002" },
    planId: "plan-demo-0002",
    outcome: "refused",
    reason: "not approved",
    hash: hash(43),
  },
  {
    id: "a4",
    seq: 44,
    at: "2026-12-09T12:04:00Z",
    actor: { kind: "anonymous" },
    actorKey: "anonymous",
    surface: "api",
    tool: "list_inventory",
    target: null,
    args: {},
    planId: null,
    outcome: "refused",
    reason: "unauthenticated",
    hash: hash(44),
  },
];

export const logLines = [
  { step: 0, n: 0, text: "starting task UPID:node-a:00001A2B:snapshot" },
  { step: 0, n: 1, text: "creating snapshot ip-safety-3f9a12bc on vm 9002" },
  { step: 0, n: 2, text: "snapshot ip-safety-3f9a12bc created" },
  { step: 1, n: 3, text: "starting task UPID:node-a:00001A2C:rollback" },
  { step: 1, n: 4, text: "stopping vm 9002 for 203.0.113.17 maintenance" },
  { step: 1, n: 5, text: "rolling back to before-upgrade" },
];
