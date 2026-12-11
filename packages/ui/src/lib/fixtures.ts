// Fixture data for the gallery and the component tests. Fixtures only: hosts use
// example.internal, addresses come from RFC 5737 ranges, names start with demo-.
import type {
  AuditEntryView as AuditEntry,
  PlanDetailView as PlanDetail,
  SentenceView,
} from "@infra-plane/contracts";
import type { RailItem } from "../components/ds/conversation-rail";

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
  expectedResult: "The VM restarts and is running again.",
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
    id: "approval-demo-0001",
    version: 1,
    createdAt: "2026-12-09T12:02:00Z",
    planId: "plan-demo-0003",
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
    version: 1,
    seq: 41,
    at: "2026-12-09T12:00:00Z",
    createdAt: "2026-12-09T12:00:00Z",
    actor: { kind: "agent", keyId: "demo-agent" },
    actorKey: "agent:demo-agent",
    surface: "mcp",
    tool: "plan_change",
    target: { vmid: 9001 },
    args: { action: "vm.reboot", vmid: 9001 },
    planId: "plan-demo-0001",
    outcome: "allowed",
    reason: null,
    prevHash: hash(40),
    hash: hash(41),
  },
  {
    id: "a2",
    version: 1,
    seq: 42,
    at: "2026-12-09T12:02:00Z",
    createdAt: "2026-12-09T12:02:00Z",
    actor: {
      kind: "operator",
      subject: "demo-operator",
      issuer: "https://issuer.example.internal",
    },
    actorKey: "operator:demo-operator",
    surface: "ui",
    tool: "approve_plan",
    target: { vmid: 9001 },
    args: { planVersion: 3 },
    planId: "plan-demo-0001",
    outcome: "succeeded",
    reason: null,
    prevHash: hash(41),
    hash: hash(42),
  },
  {
    id: "a3",
    version: 1,
    seq: 43,
    at: "2026-12-09T12:03:00Z",
    createdAt: "2026-12-09T12:03:00Z",
    actor: { kind: "agent", keyId: "demo-agent" },
    actorKey: "agent:demo-agent",
    surface: "mcp",
    tool: "apply_change",
    target: { vmid: 9002 },
    args: { planId: "plan-demo-0002" },
    planId: "plan-demo-0002",
    outcome: "refused",
    reason: "not approved",
    prevHash: hash(42),
    hash: hash(43),
  },
  {
    id: "a4",
    version: 1,
    seq: 44,
    at: "2026-12-09T12:04:00Z",
    createdAt: "2026-12-09T12:04:00Z",
    actor: { kind: "anonymous" },
    actorKey: "anonymous",
    surface: "ui",
    tool: "list_inventory",
    target: null,
    args: {},
    planId: null,
    outcome: "refused",
    reason: "unauthenticated",
    prevHash: hash(43),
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

// ---- Chat patterns (spec 029): the History rail and an answer, for the gallery. Placeholders only.

const chatCitation = (
  n: number,
  title: string,
  level3: SentenceView["citations"][number]["level3"],
  snippet: string,
): SentenceView["citations"][number] => ({
  handle: `S${n}`,
  source: "docs",
  title,
  snippet,
  ref: {
    locator: `demo-${n}`,
    version: `v${n}`,
    url: "https://docs.example.internal/runbooks/demo",
  },
  updatedAt: "2026-12-08T09:00:00Z",
  kind: "document",
  level1: "pass",
  level2: "pass",
  level3,
  level3Reason: null,
});

const chatSentence = (
  index: number,
  text: string,
  citations: SentenceView["citations"],
): SentenceView => ({ index, text, citations, uncited: false, heading: false });

/** The conversations the rail lists: ages and turn counts are written out, not computed. */
export const chatRailItems: RailItem[] = [
  {
    id: "c1",
    href: "#chat",
    title: "Why did vm-example-01 restart last night?",
    age: "Today",
    turns: "1 turn",
  },
  {
    id: "c2",
    href: "#chat",
    title: "Backup schedule for node-example-01",
    age: "Yesterday",
    turns: "3 turns",
  },
  {
    id: "c3",
    href: "#chat",
    title: "Restoring a snapshot of vm-example-02",
    age: "Yesterday",
    turns: "5 turns",
  },
  { id: "c4", href: "#chat", title: "Maintenance window changes", age: "Mon", turns: "2 turns" },
  {
    id: "c5",
    href: "#chat",
    title: "Certificate renewal runbook",
    age: "Last week",
    turns: "1 turn",
  },
];

export const chatQuestion = "Why did vm-example-01 restart last night?";

/** An answer whose verdicts have settled, except one citation still being checked. */
export const chatAnswered: SentenceView[] = [
  chatSentence(
    0,
    "vm-example-01 restarted at 02:14 because the nightly backup job shut the guest down to take a snapshot. [S1]",
    [
      chatCitation(
        1,
        "node-example-01 event log",
        "supported",
        "02:14 guest shutdown requested by backup job.",
      ),
    ],
  ),
  chatSentence(
    1,
    "The job is scheduled for 02:00 every night and stops any guest that has no quiesce agent installed. [S2]",
    [
      chatCitation(
        2,
        "backups.md",
        "supported",
        "Backups run at 02:00. Guests without a quiesce agent are stopped.",
      ),
    ],
  ),
  chatSentence(2, "Guests are expected to come back within ten minutes. [S3]", [
    chatCitation(
      3,
      "vm-restarts.md",
      "checking",
      "Guests return within ten minutes of a backup stop.",
    ),
  ]),
  chatSentence(
    3,
    "The maintenance calendar moved the backup window to 03:00 for this month. [S4]",
    [chatCitation(4, "maintenance-windows.md", "unsupported", "Window: 02:00 to 03:00.")],
  ),
];

/** The same answer part-way through: two sentences released, the second still being checked. */
export const chatStreaming: SentenceView[] = [
  chatSentence(
    0,
    "vm-example-01 restarted at 02:14 because the nightly backup job shut the guest down. [S1]",
    [
      chatCitation(
        1,
        "node-example-01 event log",
        "supported",
        "02:14 guest shutdown requested by backup job.",
      ),
    ],
  ),
  chatSentence(1, "The job stops any guest that has no quiesce agent installed. [S2]", [
    chatCitation(2, "backups.md", "checking", "Guests without a quiesce agent are stopped."),
  ]),
];
