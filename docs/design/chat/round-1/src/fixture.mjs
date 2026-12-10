// The one fixture conversation shared by all three options. Placeholders only: no site data.

export const STATE_KEYS = [
  "empty",
  "streaming",
  "answered",
  "abstained",
  "retracted",
  "error",
  "second-turn",
];

export const STATE_LABELS = {
  empty: "Empty",
  streaming: "Streaming",
  answered: "Answered",
  abstained: "Abstained",
  retracted: "Retracted + cut off",
  error: "Error + interrupted",
  "second-turn": "Second turn",
};

const EVENT_LOG = {
  label: "node-example-01 event log",
  short: "node-example-01 event log",
  kind: "live",
  version: null,
  current: null,
  updated: "as of 2026-12-10 02:31 UTC",
};
const BACKUPS = {
  label: "docs/runbooks/backups.md",
  short: "backups.md",
  kind: "document",
  version: "v9",
  current: "v10",
  updated: "as indexed 2026-12-09 21:40 UTC",
};
const BACKUPS_V10 = { ...BACKUPS, version: "v10", current: "v10" };
const RESTARTS = {
  label: "docs/runbooks/vm-restarts.md",
  short: "vm-restarts.md",
  kind: "document",
  version: "v14",
  current: "v14",
  updated: "as indexed 2026-12-07 09:12 UTC",
};
const WINDOWS = {
  label: "docs/changes/maintenance-windows.md",
  short: "maintenance-windows.md",
  kind: "document",
  version: "v6",
  current: "v6",
  updated: "as indexed 2026-12-09 16:05 UTC",
};
const AGENTS = {
  label: "docs/runbooks/guest-agents.md",
  short: "guest-agents.md",
  kind: "document",
  version: "v3",
  current: "v3",
  updated: "as indexed 2026-12-05 11:30 UTC",
};

const cite = (handle, source, loc, state, snippet, extra = {}) => ({
  handle,
  source,
  loc,
  state,
  snippet,
  ...extra,
});

const FIRST_QUESTION = "Why did vm-example-01 restart last night?";

const S1_TEXT =
  "vm-example-01 restarted at 02:14 because the nightly backup job shut the guest down to take a snapshot.";
const S2_TEXT =
  "The job is scheduled for 02:00 every night and stops any guest that has no quiesce agent installed.";
const S3_TEXT =
  "Guests are expected to come back within ten minutes, and vm-example-01 was running again at 02:21.";
const S4_TEXT = "The maintenance calendar moved the backup window to 03:00 for this month.";
const S5_TEXT =
  "If the restart is unwanted, install the quiesce agent on the guest so the job can snapshot it while it runs.";

const T1_CITES = {
  S1: cite(
    "S1",
    EVENT_LOG,
    "",
    "supported",
    "02:14:07 vm-example-01 guest shutdown requested by backup-agent (job backup-nightly)\n02:14:31 vm-example-01 guest powered off",
  ),
  S2: cite(
    "S2",
    BACKUPS,
    "#schedule",
    "stale",
    "backup-nightly runs at 02:00 every night. Guests are snapshotted one at a time.",
  ),
  S3: cite(
    "S3",
    RESTARTS,
    "#quiesce",
    "supported",
    "A guest without a quiesce agent is stopped for the snapshot, then started again.",
  ),
  S4: cite("S4", EVENT_LOG, "", "checking", "02:21:44 vm-example-01 guest running, uptime 3s"),
  S5: cite(
    "S5",
    RESTARTS,
    "#expected",
    "supported",
    "A restart inside the backup window is expected and needs no action if the guest is running again within ten minutes.",
  ),
  S6: cite(
    "S6",
    WINDOWS,
    "#backup-nightly",
    "unsupported",
    "Window change: backup-nightly moves from 02:00 to 03:00 starting next month.",
    { reason: "the excerpt says the window moves next month, not this month" },
  ),
  S7: cite(
    "S7",
    RESTARTS,
    "#agent",
    "supported",
    "Install the quiesce agent package so the job can snapshot a running guest.",
  ),
};

const answeredTurn = {
  id: "t1",
  n: 1,
  status: "answered",
  question: FIRST_QUESTION,
  sentences: [
    { text: S1_TEXT, cites: ["S1", "S2"] },
    { text: S2_TEXT, cites: ["S3"] },
    { text: S3_TEXT, cites: ["S4", "S5"] },
    { text: S4_TEXT, cites: ["S6"] },
    { text: S5_TEXT, cites: ["S7"] },
  ],
  cites: T1_CITES,
  searched: [EVENT_LOG.label, BACKUPS.label, RESTARTS.label, WINDOWS.label],
};

// Streaming: the same sources found, the first sentences in, every verdict still checking.
const checking = (c) => ({ ...c, state: "checking" });
const streamingTurn = {
  id: "t1",
  n: 1,
  status: "streaming",
  question: FIRST_QUESTION,
  sentences: [
    { text: S1_TEXT, cites: ["S1", "S2"] },
    { text: S2_TEXT, cites: ["S3"] },
    {
      text: "Guests are expected to come back within ten minutes, and vm-example-01 was running again at",
      cites: [],
      partial: true,
    },
  ],
  cites: { S1: checking(T1_CITES.S1), S2: checking(T1_CITES.S2), S3: checking(T1_CITES.S3) },
  foundSources: [EVENT_LOG, BACKUPS, RESTARTS, WINDOWS],
  searched: [EVENT_LOG.label, BACKUPS.label, RESTARTS.label, WINDOWS.label],
  streaming: true,
};

const abstainTurn = {
  id: "t1",
  n: 1,
  status: "abstained",
  question: "What is the snapshot retention period for vm-example-09?",
  sentences: [],
  cites: {},
  abstain: "The sources searched do not support an answer.",
  searched: [EVENT_LOG.label, BACKUPS.label, RESTARTS.label],
  timedOut: [WINDOWS.label],
  failed: [],
};

const retractedTurn = {
  id: "t1",
  n: 1,
  status: "retracted",
  question: "Which backup target holds the snapshots of vm-example-01?",
  sentences: [
    {
      text: "Snapshots of vm-example-01 are written to the backup target named in the nightly job definition.",
      cites: ["S1"],
    },
  ],
  cites: {
    S1: cite(
      "S1",
      BACKUPS_V10,
      "#target",
      "supported",
      "backup-nightly writes snapshots to the target set in its job definition.",
    ),
  },
  retracted: 2,
  searched: [BACKUPS.label, RESTARTS.label],
};

const cutOffTurn = {
  id: "t2",
  n: 2,
  status: "cut-off",
  question: "List every restart of vm-example-01 this month.",
  sentences: [
    {
      text: "vm-example-01 restarted on 2026-12-03, 2026-12-06 and 2026-12-10, each time shortly after 02:00.",
      cites: ["S1"],
    },
    {
      text: "Each restart matches a run of backup-nightly in the event log, and none was followed by a failed start.",
      cites: ["S2"],
    },
    {
      text: "The earlier restarts on 2026-12-03 and 2026-12-06 were also expected, because the guest has no quiesce agent and the job stops it for the",
      cites: [],
      partial: false,
      truncated: true,
    },
  ],
  cites: {
    S1: cite(
      "S1",
      EVENT_LOG,
      "",
      "supported",
      "2026-12-03 02:13 guest shutdown (backup-agent)\n2026-12-06 02:14 guest shutdown (backup-agent)\n2026-12-10 02:14 guest shutdown (backup-agent)",
    ),
    S2: cite(
      "S2",
      EVENT_LOG,
      "",
      "supported",
      "backup-nightly completed on 2026-12-03, 2026-12-06 and 2026-12-10; guest start ok each time.",
    ),
  },
  cutOff: true,
  searched: [EVENT_LOG.label, RESTARTS.label],
};

const errorTurn = {
  id: "t1",
  n: 1,
  status: "error",
  question: "Why is vm-example-01 slow after a restart?",
  sentences: [],
  cites: {},
  error: {
    lead: "The language model is unavailable.",
    message: "The model endpoint at llm.example.internal did not answer (503).",
  },
  searched: [],
};

const interruptedTurn = {
  id: "t2",
  n: 2,
  status: "interrupted",
  question: "Which guests share the 02:00 backup window with vm-example-01?",
  sentences: [
    {
      text: "The 02:00 window is shared by vm-example-01, vm-example-02 and vm-example-05.",
      cites: ["S1", "S2"],
    },
    {
      text: "Guests in the window are snapshotted one at a time, in the order of their names.",
      cites: ["S3"],
    },
  ],
  cites: {
    S1: cite(
      "S1",
      BACKUPS_V10,
      "#windows",
      "not-verified",
      "Window 02:00: vm-example-01, vm-example-02, vm-example-05.",
      { reason: "the answer stopped before it was checked" },
    ),
    S2: cite("S2", EVENT_LOG, "", "not-verified", "02:00:02 backup-nightly started for 3 guests", {
      reason: "the answer stopped before it was checked",
    }),
    S3: cite(
      "S3",
      BACKUPS_V10,
      "#order",
      "not-verified",
      "Guests are snapshotted one at a time in name order.",
      { reason: "the answer stopped before it was checked" },
    ),
  },
  interrupted: true,
  searched: [BACKUPS.label, EVENT_LOG.label],
};

const secondTurn = {
  id: "t2",
  n: 2,
  status: "answered",
  question: "How do I install the quiesce agent on vm-example-01?",
  sentences: [
    {
      text: "Install the quiesce agent package inside the guest from the internal package mirror, then enable its service.",
      cites: ["S1"],
    },
    {
      text: "No reboot is needed, and the agent registers itself with the hypervisor within a minute.",
      cites: ["S2"],
    },
    {
      text: "Once it is registered, backup-nightly snapshots the running guest and no longer stops it.",
      cites: ["S3", "S4"],
    },
  ],
  cites: {
    S1: cite(
      "S1",
      AGENTS,
      "#install",
      "supported",
      "Install quiesce-agent from the package mirror, then run: systemctl enable --now quiesce-agent",
    ),
    S2: cite(
      "S2",
      AGENTS,
      "#register",
      "supported",
      "The agent registers with the hypervisor on start. No reboot is required.",
    ),
    S3: cite(
      "S3",
      BACKUPS_V10,
      "#quiesce",
      "supported",
      "Guests with a registered quiesce agent are snapshotted while running.",
    ),
    S4: cite(
      "S4",
      RESTARTS,
      "#quiesce",
      "supported",
      "A guest without a quiesce agent is stopped for the snapshot, then started again.",
    ),
  },
  searched: [AGENTS.label, BACKUPS.label, RESTARTS.label],
};

export const STATE_TURNS = {
  empty: [],
  streaming: [streamingTurn],
  answered: [answeredTurn],
  abstained: [abstainTurn],
  retracted: [retractedTurn, cutOffTurn],
  error: [errorTurn, interruptedTurn],
  "second-turn": [answeredTurn, secondTurn],
};

export const CURRENT_TITLE = {
  empty: "New conversation",
  streaming: FIRST_QUESTION,
  answered: FIRST_QUESTION,
  abstained: abstainTurn.question,
  retracted: retractedTurn.question,
  error: errorTurn.question,
  "second-turn": FIRST_QUESTION,
};

export const HISTORY = [
  { title: "Backup schedule for node-example-02", when: "Yesterday", turns: 3 },
  { title: "Restoring a snapshot of vm-example-07", when: "Yesterday", turns: 5 },
  { title: "Maintenance window changes", when: "Mon", turns: 2 },
  { title: "Disk alerts on node-example-03", when: "Last week", turns: 4 },
  { title: "Certificate renewal runbook", when: "Last week", turns: 1 },
];
