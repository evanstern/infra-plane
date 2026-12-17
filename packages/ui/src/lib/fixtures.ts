// Fixture data for the gallery and the component tests. Fixtures only: hosts use
// example.internal, addresses come from RFC 5737 ranges, names start with demo-.
import type {
  AuditEntryView as AuditEntry,
  BackupJobView,
  BackupStateView,
  BackupView,
  BlastRadiusView,
  ConfirmationView,
  PlanBrief,
  PlanDetailView as PlanDetail,
  PlanPayload,
  PlanStepView,
  SentenceView,
  SubjectStateView,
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

const patchStep = (
  packages: { name: string; version: string; security: boolean }[],
  count: number,
  message: string | null,
  status: PlanDetail["steps"][number]["status"] = "pending",
): PlanDetail["steps"] => [
  {
    index: 0,
    kind: "host.patch",
    params: {
      entity: "vm:9001",
      scope: "security",
      count,
      packages,
      truncated: count > packages.length,
    },
    status,
    taskRef: null,
    startedAt: null,
    endedAt: null,
    message,
  },
  {
    index: 1,
    kind: "hygiene.recollect",
    params: { entity: "vm:9001" },
    status,
    taskRef: null,
    startedAt: null,
    endedAt: null,
    message: null,
  },
];

const patchPackages = [
  { name: "openssl", version: "3.0.15-1", security: true },
  { name: "libssl3", version: "3.0.15-1", security: true },
  { name: "tzdata", version: "2025b-1", security: false },
];

/** A pending `host.patch` plan (spec 063) with three packages in scope. */
export const planPatch: PlanDetail = {
  ...base,
  id: "plan-demo-0010",
  action: "host.patch",
  params: { scope: "security" },
  fingerprint: { pendingHash: "ab12cd34ef56ab12cd34ef56", pending: 3, targetCounter: 4 },
  steps: patchStep(patchPackages, 3, null),
  expectedResult:
    "3 security updates on demo-web (VM 9001) are installed by the fixed patch script.",
};

/** The same plan after it ran: the result sits in the patch step's message. */
export const planPatchDone = (rebootRequired: boolean): PlanDetail => ({
  ...planPatch,
  status: "applied",
  outcome: "succeeded",
  steps: patchStep(
    patchPackages,
    3,
    JSON.stringify({
      outcome: "succeeded",
      scope: "security",
      packageManager: "apt",
      exitStatus: 0,
      changed: [
        { name: "openssl", from: "3.0.11-1", to: "3.0.15-1" },
        { name: "libssl3", from: "3.0.11-1", to: "3.0.15-1" },
        { name: "tzdata", from: "2024a-1", to: "2025b-1" },
      ],
      changedCount: 3,
      rebootRequired,
      output: [],
    }),
    "succeeded",
  ),
});

export const planBackup: PlanDetail = {
  ...base,
  id: "plan-demo-0004",
  action: "vm.backup",
  params: { storage: "demo-backup-store", mode: "snapshot", compress: "zstd" },
  requestedBy: {
    kind: "operator",
    subject: "demo-operator",
    issuer: "https://idp.example.internal",
  },
  expectedResult:
    "VM demo-web (9001) will be backed up to storage demo-backup-store in snapshot mode, compressed with zstd; the VM keeps running. The newest backup is 12.4 GiB.",
  steps: [
    {
      index: 0,
      kind: "vm.backup",
      params: { storage: "demo-backup-store", mode: "snapshot", compress: "zstd" },
      status: "pending",
      taskRef: null,
      startedAt: null,
      endedAt: null,
      message: null,
    },
  ],
};

export const planRemount: PlanDetail = {
  ...base,
  id: "plan-demo-0005",
  action: "storage.remount",
  target: {
    kind: "mount",
    host: "app-01.example.internal",
    mountPoint: "/mnt/media",
    share: "nas-a/media",
    name: "app-01.example.internal:/mnt/media",
    vmid: 9001,
  },
  vmid: null,
  params: { host: "app-01.example.internal", mountPoint: "/mnt/media", share: "nas-a/media" },
  requestedBy: {
    kind: "operator",
    subject: "demo-operator",
    issuer: "https://idp.example.internal",
  },
  fingerprint: {
    host: "app-01.example.internal",
    mountPoint: "/mnt/media",
    share: "nas-a/media",
    source: "nas-a.example.internal:/volume1/media",
    state: "stale",
    targetCounter: 0,
  },
  steps: [
    {
      index: 0,
      kind: "storage.remount",
      params: { host: "app-01.example.internal", mountPoint: "/mnt/media", share: "nas-a/media" },
      status: "pending",
      taskRef: null,
      startedAt: null,
      endedAt: null,
      message: null,
    },
  ],
  expectedResult: "",
};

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

/** A stack deploy plan (spec 058): the revision pair, three previews and the runner's command. */
export const planStackDeploy: PlanDetail = {
  ...base,
  id: "plan-demo-0010",
  action: "stack.deploy",
  target: {
    kind: "stack",
    host: "demo-docker-01",
    stack: "shop",
    revision: "3c7d09e8f1a24b56",
    previousRevision: "9f2c41ab77d0e1c3",
    vmid: null,
  },
  vmid: null,
  params: { revision: "3c7d09e8f1a24b56" },
  requestedBy: {
    kind: "operator",
    subject: "demo-operator",
    issuer: "https://idp.example.internal",
  },
  fingerprint: {
    host: "demo-docker-01",
    stack: "shop",
    revision: "3c7d09e8f1a24b56",
    images: ["registry.example.internal/shop/web:4.1.0"],
    targetCounter: 3,
  },
  steps: [
    {
      index: 0,
      kind: "stack.deploy",
      params: { revision: "3c7d09e8f1a24b56", runnerId: "demo-runner" },
      status: "pending",
      taskRef: null,
      startedAt: null,
      endedAt: null,
      message: null,
    },
  ],
  expectedResult: "Stack shop on demo-docker-01 is deployed at revision 3c7d09e8f1a24b56.",
  rawChange: {
    action: "stack.deploy",
    params: { revision: "3c7d09e8f1a24b56" },
    steps: [{ index: 0, kind: "stack.deploy", params: { revision: "3c7d09e8f1a24b56" } }],
    command: "demo-runner deploy demo-docker-01/shop at 3c7d09e8f1a24b56",
  },
  previews: [
    {
      kind: "compose-diff",
      ok: true,
      text: [
        "--- a/shop/compose.yaml",
        "+++ b/shop/compose.yaml",
        "@@ -1,3 +1,3 @@",
        " services:",
        "   web:",
        "-    image: registry.example.internal/shop/web:4.1.0",
        "+    image: registry.example.internal/shop/web:4.2.0",
      ].join("\n"),
      error: null,
      truncated: false,
    },
    {
      kind: "check-diff",
      ok: false,
      text: "",
      error: "the check mode exited with status 2",
      truncated: false,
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
): SentenceView => ({ index, text, citations, uncited: false, heading: false, provenance: null });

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

// ---- Backups (spec 030) ----

const GiB = 1024 ** 3;

const demoBackup = (
  subject: BackupView["subject"],
  n: number,
  at: string,
  sizeGiB: number,
  verification: BackupView["verification"],
): BackupView => ({
  id: `demo-backup-${subject.replace(":", "-")}-${n}`,
  sourceName: "hypervisor",
  subject,
  at,
  outcome: "ok",
  sizeBytes: Math.round(sizeGiB * GiB),
  verification,
});

const verifiedOk = { state: "verified", reason: null, checkedAt: "2026-12-09T03:30:00Z" } as const;
const noProof = { newestPassed: null, newest: null, ageDays: null };

export const backupRecent: BackupView[] = [
  demoBackup("vm:9001", 3, "2026-12-09T03:00:00Z", 12.4, verifiedOk),
  demoBackup("vm:9001", 2, "2026-12-08T03:00:00Z", 12.3, verifiedOk),
  demoBackup("vm:9001", 1, "2026-12-07T03:00:00Z", 12.1, verifiedOk),
];

/** A scheduled job that lists the demo VMs web and db (spec 109); demo-cache has none. */
const demoJob: BackupJobView = {
  id: "demo-nightly",
  sourceName: "hypervisor",
  enabled: true,
  schedule: "02:00",
  storage: "backups",
  retention: "keep-daily=7, keep-weekly=4",
  selection: "list",
};

export const backupSubjects: SubjectStateView[] = [
  {
    subject: {
      key: "vm:9004",
      kind: "vm",
      name: "demo-cache",
      intervalHours: 24,
      graceRatio: 1.5,
      notBackedUp: null,
      origin: "inventory",
    },
    newest: null,
    recent: [],
    sizeTrend: [],
    proof: noProof,
    jobs: [],
    flags: ["no-backup", "unscheduled"],
    stale: false,
  },
  {
    subject: {
      key: "vm:9002",
      kind: "vm",
      name: "demo-db",
      intervalHours: 24,
      graceRatio: 1.5,
      notBackedUp: null,
      origin: "inventory",
    },
    newest: demoBackup("vm:9002", 2, "2026-12-09T03:00:00Z", 3.1, {
      state: "failed",
      reason: "the archive failed its integrity check",
      checkedAt: "2026-12-09T03:30:00Z",
    }),
    recent: [],
    sizeTrend: [14, 14.2, 14.1, 3.1].map((g) => Math.round(g * GiB)),
    proof: noProof,
    jobs: [demoJob],
    flags: ["verification-failed", "size-drop", "unproven"],
    stale: false,
  },
  {
    subject: {
      key: "vm:9001",
      kind: "vm",
      name: "demo-web",
      intervalHours: 24,
      graceRatio: 1.5,
      notBackedUp: null,
      origin: "inventory",
    },
    newest: backupRecent[0] ?? null,
    recent: backupRecent,
    sizeTrend: [12.1, 12.3, 12.4].map((g) => Math.round(g * GiB)),
    proof: {
      newestPassed: {
        id: "demo-proof-1",
        version: 1,
        createdAt: "2026-12-05T10:05:00Z",
        subject: "vm:9001",
        backupSourceName: "hypervisor",
        backupId: "demo-backup-vm-9001-1",
        backupAt: "2026-12-07T03:00:00Z",
        performedAt: "2026-12-05T10:00:00Z",
        restoredTo: "demo-restore-scratch",
        checks: "Booted the restore and loaded the home page.",
        outcome: "passed",
        evidence: "HTTP 200 from the restored VM.",
        author: { kind: "operator", actor: "demo-operator" },
      },
      newest: null,
      ageDays: 4,
    },
    jobs: [demoJob],
    flags: [],
    stale: false,
  },
];

export const backupState: BackupStateView = {
  sources: [
    {
      name: "hypervisor",
      kind: "hypervisor",
      reachable: true,
      lastReadAt: "2026-12-09T12:00:00Z",
      error: null,
      schedules: true,
    },
    {
      name: "archive",
      kind: "archive",
      reachable: false,
      lastReadAt: "2026-12-09T11:30:00Z",
      error: "the archive folder is not readable",
    },
  ],
  subjects: backupSubjects,
  readAt: "2026-12-09T12:00:00Z",
};

// ---- Plans and records in chat (spec 040) ----

type Variant<V extends PlanPayload["variant"]> = Extract<PlanPayload, { variant: V }>;

/** The first plan of a turn, as the assistant proposed it. */
export const chatPlanFull: Variant<"full"> = {
  variant: "full",
  planId: "plan-demo-0041",
  version: 1,
  status: "pending",
  action: "vm.reboot",
  title: "Reboot demo-web",
  target: { vmid: 9001, name: "demo-web", node: "node-a" },
  destructive: false,
  planPath: "/plans/plan-demo-0041",
  expectedResult: "The VM restarts and is running again.",
  steps: [{ index: 0, kind: "vm.reboot" }],
  expiresAt: "2026-12-09T12:15:00Z",
  proposedBy: {
    kind: "operator",
    subject: "demo-operator",
    issuer: "https://idp.example.internal",
  },
  via: "assistant",
  rawChange: {
    action: "vm.reboot",
    params: {},
    steps: [{ index: 0, kind: "vm.reboot", params: {} }],
    command: "qm reboot 9001",
  },
};

/** A drill plan's brief: five facts, so the block shows three and "2 more facts". */
export const chatDrillBrief: PlanBrief = {
  title: "Restore drill: demo-web",
  sentence:
    "Restores last night's backup into a temporary VM, checks that it boots, then removes it.",
  facts: [
    { label: "Backup", value: "Tue 15 Dec, 11:18 PM · 38 GB", detail: "vzdump-qemu-9001.vma.zst" },
    { label: "Into", value: "Temporary VM 9901 · network off" },
    { label: "Touches", value: "Nothing on demo-web" },
    { label: "Takes", value: "About 12 min" },
    { label: "Leaves", value: "A restore proof; the temporary VM is removed at the end" },
  ],
};

const DRILL_KINDS = [
  "drill.restore",
  "drill.start",
  "drill.check",
  "drill.record",
  "drill.teardown",
] as const;

/** The five steps of a drill, the first `done` succeeded and the next one running (when `running`). */
export const chatDrillSteps = (done: number, running = false): PlanStepView[] =>
  DRILL_KINDS.map((kind, index) => ({
    index,
    kind,
    params: {},
    status: index < done ? "succeeded" : index === done && running ? "running" : "pending",
    taskRef: null,
    startedAt: index < done || (index === done && running) ? `2026-12-09T12:0${index}:00Z` : null,
    endedAt: index < done ? `2026-12-09T12:0${index}:50Z` : null,
    message: null,
  }));

/** A drill plan as the block's first plan of a turn, with its brief. */
export const chatPlanDrill: Variant<"full"> = {
  ...chatPlanFull,
  planId: "plan-demo-0051",
  action: "drill.run",
  title: "Restore drill of demo-web",
  expectedResult: "The backup restores and boots.",
  steps: DRILL_KINDS.map((kind, index) => ({ index, kind })),
  rawChange: {
    action: "drill.run",
    params: {},
    steps: DRILL_KINDS.map((kind, index) => ({ index, kind, params: {} })),
  },
  brief: chatDrillBrief,
};

/** A further plan of the same turn, folded to a row. */
export const chatPlanRow: Variant<"row"> = {
  variant: "row",
  planId: "plan-demo-0042",
  version: 1,
  status: "pending",
  action: "snapshot.create",
  title: "Create a snapshot of demo-db",
  target: { vmid: 9002, name: "demo-db", node: "node-a" },
  destructive: false,
  planPath: "/plans/plan-demo-0042",
};

/** A destructive plan, compact wherever it falls. */
export const chatPlanCompact: Variant<"compact"> = {
  variant: "compact",
  planId: "plan-demo-0043",
  version: 1,
  status: "pending",
  action: "snapshot.rollback",
  title: "Roll back demo-db",
  target: { vmid: 9002, name: "demo-db", node: "node-a" },
  destructive: true,
  planPath: "/plans/plan-demo-0043",
  loss: "Everything since snapshot before-upgrade is lost, except the safety snapshot taken first.",
};

/** A record write the assistant asked for, waiting for one confirm. */
export const confirmationPending: ConfirmationView = {
  id: "confirmation-demo-1",
  operation: "snooze_item",
  summary: "Snooze 2 inbox items until Monday 09:00?",
  records: [
    {
      kind: "inbox-item",
      id: "item:drift",
      label: "reverse-proxy compose file differs from the repo",
      state: "drifted",
    },
    { kind: "inbox-item", id: "item:cert", label: "certificate expires in 12 days" },
  ],
  reasonRequired: true,
  state: "pending",
  expiresAt: "2026-12-09T12:15:00Z",
  reason: null,
  canUndo: false,
  settledAt: null,
};

// ---- Blast radius (spec 055) ----

const radiusEntry = (
  key: string,
  kind: string,
  name: string,
  relation: BlastRadiusView["entries"][number]["relation"],
  via: string | null,
  hop: number,
  sentence: string,
): BlastRadiusView["entries"][number] =>
  ({ key, kind, name, relation, via, hop, sentence }) as BlastRadiusView["entries"][number];

/** A reboot of VM 9001: six entities, so the chat block collapses after five. */
export const blastRadiusSix: BlastRadiusView = {
  target: "vm:9001",
  effect: "unavailable",
  entries: [
    radiusEntry(
      "host:demo-docker-01",
      "host",
      "demo-docker-01",
      "runs-on",
      null,
      1,
      "Unavailable while demo-web restarts.",
    ),
    radiusEntry(
      "stack:demo-docker-01/shop",
      "stack",
      "shop",
      "runs-on",
      null,
      2,
      "Unavailable while demo-web restarts.",
    ),
    radiusEntry(
      "stack:demo-docker-01/proxy",
      "stack",
      "proxy",
      "runs-on",
      null,
      2,
      "Unavailable while demo-web restarts.",
    ),
    radiusEntry(
      "workload:demo-docker-01/web",
      "workload",
      "demo-shop-web",
      "runs-on",
      null,
      3,
      "Unavailable while demo-web restarts.",
    ),
    radiusEntry(
      "service:shop",
      "service",
      "Shop",
      "placed-on",
      null,
      3,
      "Unavailable while demo-web restarts.",
    ),
    radiusEntry(
      "service:proxy",
      "service",
      "Proxy",
      "depends-on",
      "routes to",
      4,
      "routes to Shop; loses it while it restarts.",
    ),
  ],
  untouched: 4,
  truncated: false,
  complete: true,
  missing: [],
  computedAt: "2026-12-09T12:00:00Z",
};

/** A snapshot: nothing goes down. */
export const blastRadiusNone: BlastRadiusView = {
  target: "vm:9001",
  effect: "none",
  entries: [],
  untouched: 10,
  truncated: false,
  complete: true,
  missing: [],
  computedAt: "2026-12-09T12:00:00Z",
};

/** A runtime that could not be read: the list says so instead of claiming it is complete. */
export const blastRadiusIncomplete: BlastRadiusView = {
  ...blastRadiusSix,
  entries: blastRadiusSix.entries.slice(0, 1),
  complete: false,
  missing: [
    {
      source: "runtime",
      reason: "Runtime host demo-docker-01 unreachable: stacks may be missing.",
    },
  ],
};
