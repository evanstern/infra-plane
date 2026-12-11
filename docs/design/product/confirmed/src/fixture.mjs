// The round-1 fixture with the round-2 changes. Placeholders only: nothing here is site data.
// Times are relative to a fixed "now" of 14:20.

export const NOW = "14:20";
export const REALM = "example.internal";
export const OPERATOR = "demo-operator";
export const NODE = { name: "pve-example-01", state: "online" };

/** Screens of the hybrid, as [fragment token, label]. */
export const SCREENS = [
  ["inbox", "Inbox"],
  ["inbox-incident", "Inbox, incident"],
  ["coverage", "Estate: coverage"],
  ["service", "Service: photos"],
  ["service-backups", "Service: Backups tab"],
  ["backups", "Backups report"],
  ["plan", "Plan"],
  ["timeline", "Timeline"],
  ["run", "Agent run"],
  ["ask", "Ask"],
];

export const VMS = [
  { name: "vm-example-01", state: "running", services: ["reverse-proxy", "dns"] },
  { name: "vm-example-02", state: "running", services: ["photos", "media-server"] },
  { name: "vm-example-03", state: "running", services: ["wiki", "monitoring"] },
  { name: "vm-example-04", state: "stopped", services: ["home-automation"] },
];

/** A flag is [family, state, detail?]. Flags are ordered by the inbox ranking. */
export const SERVICES = {
  "media-server": {
    vm: "vm-example-02",
    state: "running",
    flags: [["Plan", "pending"]],
    coverage: [
      "up",
      "Verification:verified",
      "Restore proof:passed",
      "valid",
      "covered",
      "covered",
      "covered",
      "in-sync",
    ],
  },
  wiki: {
    vm: "vm-example-03",
    state: "running",
    flags: [
      ["Incident", "open"],
      ["Backup flag", "no-backup"],
      ["Expiry", "expiring", "6 d"],
    ],
    coverage: [
      "flapping",
      "Backup flag:no-backup",
      "Backup flag:unproven",
      "expiring",
      "covered",
      "covered",
      "gap",
      "in-sync",
    ],
  },
  monitoring: {
    vm: "vm-example-03",
    state: "running",
    flags: [["Backup flag", "verification-failed"]],
    coverage: [
      "up",
      "Backup flag:verification-failed",
      "Restore proof:passed",
      "valid",
      "covered",
      "covered",
      "covered",
      "in-sync",
    ],
  },
  photos: {
    vm: "vm-example-02",
    state: "running",
    flags: [
      ["Backup flag", "proof-stale", "194 d"],
      ["Run", "input-required"],
    ],
    coverage: [
      "up",
      "Verification:verified",
      "Backup flag:proof-stale",
      "valid",
      "covered",
      "covered",
      "covered",
      "in-sync",
    ],
  },
  "reverse-proxy": {
    vm: "vm-example-01",
    state: "running",
    flags: [["Drift", "drifted"]],
    coverage: [
      "up",
      "Verification:verified",
      "Restore proof:passed",
      "valid",
      "covered",
      "covered",
      "covered",
      "drifted",
    ],
  },
  dns: {
    vm: "vm-example-01",
    state: "running",
    flags: [],
    coverage: [
      "up",
      "Verification:verified",
      "Restore proof:passed",
      "valid",
      "covered",
      "covered",
      "covered",
      "in-sync",
    ],
  },
  "home-automation": {
    vm: "vm-example-04",
    state: "stopped",
    flags: [],
    coverage: [
      "silent",
      "Backup flag:overdue",
      "Backup flag:unproven",
      "valid",
      "gap",
      "gap",
      "gap",
      "unchecked",
    ],
  },
};

/** The coverage matrix columns, the state family of each cell, and the report its heading opens. */
export const REPORTS = ["Backups", "Health", "Expiry", "Drift", "Updates", "Hygiene"];

export const COVERAGE_COLS = [
  { key: "monitored", label: "Monitored", family: "Check", report: "Health" },
  { key: "backed-up", label: "Backed up", family: "Verification", report: "Backups" },
  { key: "restore-tested", label: "Restore-tested", family: "Restore proof", report: "Backups" },
  { key: "expiry", label: "Expiry", family: "Expiry", report: "Expiry" },
  { key: "documented", label: "Documented", family: "Coverage", report: "Hygiene" },
  { key: "image-pinned", label: "Image-pinned", family: "Coverage", report: "Updates" },
  { key: "log-capped", label: "Log-capped", family: "Coverage", report: "Hygiene" },
  { key: "in-sync", label: "In sync", family: "Drift", report: "Drift" },
];

/** A cell is a state of the column's family, or "Family:state" where the built backup states apply. */
export const cellOf = (col, st) => (st.includes(":") ? st.split(":") : [col.family, st]);

/**
 * Backup subjects, as the built /backups page shows them (spec 030): every VM and every declared
 * service, ordered by flags, most severe first. Sizes are GiB, oldest first. The proof-age limit
 * is the built default, 180 days.
 */
export const PROOF_LIMIT = 180;
export const BACKUP_SOURCES = [
  { name: "pbs-example-01", reachable: true },
  { name: "archive-example-01", reachable: true },
];
export const SUBJECTS = [
  {
    key: "service:wiki",
    name: "wiki",
    kind: "service",
    newest: null,
    sizes: [],
    flags: ["no-backup", "unproven"],
    proof: null,
  },
  {
    key: "service:monitoring",
    name: "monitoring",
    kind: "service",
    newest: {
      ago: "6 h ago",
      outcome: "ok",
      verification: "failed",
      reason: "Checksum does not match the manifest.",
    },
    sizes: [8.6, 8.7, 8.9, 9.0, 9.1, 9.2, 9.3, 9.4],
    flags: ["verification-failed"],
    proof: { passed: true, ageDays: 82 },
  },
  {
    key: "service:home-automation",
    name: "home-automation",
    kind: "service",
    newest: { ago: "9 d ago", outcome: "ok", verification: "unverified" },
    sizes: [3, 3, 3.1, 3.1, 3.1, 3.1, 3.1, 3.1],
    flags: ["overdue", "unproven"],
    proof: null,
  },
  {
    key: "vm:104",
    name: "vm-example-04",
    kind: "vm",
    newest: { ago: "9 d ago", outcome: "ok", verification: "verified" },
    sizes: [21.8, 21.8, 21.9, 21.9, 21.9],
    flags: ["overdue"],
    proof: { passed: true, ageDays: 40 },
  },
  {
    key: "service:photos",
    name: "photos",
    kind: "service",
    newest: { ago: "1 d ago", outcome: "ok", verification: "verified" },
    sizes: [202, 204, 207, 209, 212],
    flags: ["proof-stale"],
    proof: { passed: true, ageDays: 194 },
  },
  ...[
    ["service:media-server", "media-server", "service", 38.0, 12],
    ["service:reverse-proxy", "reverse-proxy", "service", 0.4, 5],
    ["service:dns", "dns", "service", 0.2, 5],
    ["vm:101", "vm-example-01", "vm", 18.2, 30],
    ["vm:102", "vm-example-02", "vm", 64.5, 30],
    ["vm:103", "vm-example-03", "vm", 41.3, 30],
  ].map(([key, name, kind, size, age]) => ({
    key,
    name,
    kind,
    newest: { ago: "12 h ago", outcome: "ok", verification: "verified" },
    sizes: [size, size, size, size, size],
    flags: [],
    proof: { passed: true, ageDays: age },
  })),
];

/**
 * The inbox: eight items, one per decision, in three groups. The id is the fragment token. The
 * image update is evidence of the deploy plan, not an item; `cluster` is what the assistant's
 * "Group related items" groups by.
 */
export const INBOX_GROUPS = [
  ["now", "Cannot wait"],
  ["week", "This week"],
  ["later", "When you can"],
];
export const INBOX_CLUSTERS = [
  [
    "vm-example-03 and wiki",
    "One host: the disk alert, and two gaps on the service that fills it.",
  ],
  ["photos", "One service: a stale restore proof and a run that waits."],
  ["media-server", ""],
  ["monitoring", ""],
  ["reverse-proxy", ""],
];
export const INBOX = [
  {
    id: "deploy",
    group: "now",
    cluster: "media-server",
    pill: ["Plan", "pending"],
    title: "Deploy media-server 1.43.0",
    entity: "media-server",
    since: "1 h 15 m",
    sinceLabel: "waiting",
    action: "Review and approve",
    domain: "changes",
  },
  {
    id: "incident",
    group: "now",
    cluster: "vm-example-03 and wiki",
    pill: ["Incident", "open"],
    title: "Disk pressure on vm-example-03",
    entity: "vm-example-03",
    since: "40 m",
    sinceLabel: "firing",
    action: "Acknowledge",
    domain: "incidents",
  },
  {
    id: "failed",
    group: "now",
    cluster: "monitoring",
    pill: ["Backup flag", "verification-failed"],
    title: "Newest backup of monitoring failed verification",
    entity: "monitoring",
    since: "6 h",
    sinceLabel: "ago",
    action: "Open a plan: back up now",
    domain: "reliability",
  },
  {
    id: "missing",
    group: "week",
    cluster: "vm-example-03 and wiki",
    pill: ["Backup flag", "no-backup"],
    title: "wiki database volume has no backup",
    entity: "wiki",
    since: "3 d",
    sinceLabel: "since found",
    action: "Open a plan to add it",
    domain: "reliability",
  },
  {
    id: "cert",
    group: "week",
    cluster: "vm-example-03 and wiki",
    pill: ["Expiry", "expiring", "6 d"],
    title: "Certificate for wiki.example.internal expires",
    entity: "wiki",
    since: "6 d",
    sinceLabel: "left",
    action: "Open a renewal plan",
    domain: "reliability",
  },
  {
    id: "proof",
    group: "week",
    cluster: "photos",
    pill: ["Backup flag", "proof-stale", "194 d"],
    title: "Restore of photos last proven 194 days ago",
    entity: "photos",
    since: "14 d",
    sinceLabel: "past the limit",
    action: "Record a restore proof",
    domain: "reliability",
  },
  {
    id: "agent",
    group: "week",
    cluster: "photos",
    pill: ["Run", "input-required"],
    title: "Investigator waits on a plan: photos is slow",
    entity: "photos",
    since: "2 m",
    sinceLabel: "waiting",
    action: "Review the proposed plan",
    domain: "agents",
  },
  {
    id: "drift",
    group: "later",
    cluster: "reverse-proxy",
    pill: ["Drift", "drifted"],
    title: "reverse-proxy compose file differs from the repo",
    entity: "reverse-proxy",
    since: "1 h 50 m",
    sinceLabel: "since found",
    action: "Review the diff",
    domain: "changes",
  },
];

export const CHANGELOG = [
  "Fixes a library scan that stalled on files with long names.",
  "Hardware transcoding falls back to software when the device is busy.",
  "Database schema moves from 41 to 42 on first start; not reversible without a restore.",
];

export const PLAN = {
  id: "plan-0041",
  title: "Deploy media-server 1.43.0",
  status: "pending",
  requestedBy: { kind: "agent", name: "agent-updater" },
  createdAt: "13:05",
  expires: "15:05",
  left: "44m 40s",
  target: "media-server",
  vm: "vm-example-02",
  action: 'stack.deploy {"stack":"media-server","image":"media-server:1.43.0"}',
  expected: "media-server runs image 1.43.0 and its health check is up.",
  steps: [
    ["snapshot.create", '{"vm":"vm-example-02","name":"pre-deploy-plan-0041"}'],
    ["image.pull", '{"image":"registry.example.internal/media-server:1.43.0"}'],
    ["compose.up", '{"stack":"media-server"}'],
    ["health.wait", '{"check":"media-server http","timeout_s":120}'],
  ],
  fingerprint: [
    ["Stack", "media-server"],
    ["Image now", "registry.example.internal/media-server:1.42.1"],
    ["Compose file", "sha256:9f2c41d0 (repo a1b2c3d)"],
    ["VM", "vm-example-02, running"],
    ["Lock", "none"],
  ],
  command:
    "docker compose -f /opt/stacks/media-server/compose.yaml up -d --pull always media-server",
  diff: {
    file: "stacks/media-server/compose.yaml",
    lines: [
      ["h", "@@ -3,7 +3,7 @@ services:"],
      [" ", "  media-server:"],
      ["-", "    image: registry.example.internal/media-server:1.42.1"],
      ["+", "    image: registry.example.internal/media-server:1.43.0"],
      [" ", "    restart: unless-stopped"],
      [" ", "    volumes:"],
      [" ", "      - /mnt/share-example-01/media:/media:ro"],
    ],
  },
  blast: [
    {
      kind: "service",
      name: "reverse-proxy",
      relation: "routes to",
      effect: "media.example.internal answers 502 while the container restarts, about 40 s.",
    },
    {
      kind: "service",
      name: "photos",
      relation: "calls API of",
      effect: "Album sync pauses and retries; no data is written during the restart.",
    },
  ],
  untouched: {
    kind: "share",
    name: "share-example-01",
    relation: "read by",
    effect: "Mounted read-only; not changed.",
  },
};

export const DRIFT = {
  file: "stacks/reverse-proxy/compose.yaml",
  lines: [
    ["h", "@@ -11,5 +11,5 @@ services:"],
    [" ", "    ports:"],
    [" ", '      - "443:443"'],
    ["-", '      - "80:80"'],
    ["+", '      - "8080:80"'],
    [" ", "    restart: unless-stopped"],
  ],
};

/** The last 24 hours, newest first. Rows with `incident` are drawn inside the incident group. */
export const TIMELINE = [
  {
    time: "14:18",
    kind: "run",
    actor: ["agent", "agent-investigator"],
    text: "Run paused: input required on plan-0042 (raise memory of vm-example-02)",
    go: "run",
    pill: ["Run", "input-required"],
  },
  {
    time: "14:08",
    kind: "run",
    actor: ["operator", OPERATOR],
    text: 'Started the investigator on "photos is slow"',
    go: "run",
  },
  {
    incident: {
      title: "Disk pressure on vm-example-03",
      state: "open",
      since: "13:40",
      duration: "40 m",
      rows: [
        {
          time: "13:58",
          on: "vm-example-03",
          kind: "restart",
          actor: ["system", "docker"],
          text: "Container wiki restarted (second time)",
        },
        {
          time: "13:47",
          on: "vm-example-03",
          kind: "restart",
          actor: ["system", "docker"],
          text: "Container wiki restarted",
        },
        {
          time: "13:40",
          on: "vm-example-03",
          kind: "bell",
          actor: ["system", "alerts"],
          text: "Alert firing: disk 87 percent on vm-example-03",
        },
      ],
    },
  },
  {
    time: "13:52",
    kind: "bell",
    actor: ["operator", OPERATOR, "assistant"],
    text: 'Labelled the incident "wiki logs" (record write, confirmed in chat)',
  },
  {
    time: "13:05",
    kind: "plan",
    actor: ["agent", "agent-updater"],
    text: "Proposed plan-0041: deploy media-server 1.43.0",
    go: "plan",
    pill: ["Plan", "pending"],
  },
  {
    time: "12:30",
    kind: "GitCompare",
    actor: ["system", "drift check"],
    text: "Drift found: reverse-proxy compose file differs from the repo (1 line)",
    pill: ["Drift", "drifted"],
  },
  {
    time: "11:12",
    kind: "merge",
    actor: ["operator", OPERATOR],
    text: "Merged #212: cap container logs for dns at 50 MB",
  },
  {
    time: "11:02",
    kind: "commit",
    actor: ["operator", OPERATOR],
    text: "Commit a1b2c3d: dns: cap container logs at 50 MB",
  },
  {
    time: "09:30",
    kind: "deploy",
    actor: ["operator", OPERATOR],
    text: "Deployed dns from a1b2c3d (plan-0040)",
    pill: ["Outcome", "succeeded"],
  },
  {
    time: "08:20",
    kind: "backup",
    actor: ["system", "backup job"],
    text: "Backup run: monitoring",
    on: "vm-example-03",
    go: "backups",
    pill: ["Verification", "failed"],
  },
  {
    time: "03:10",
    kind: "host",
    actor: ["system", "pve-example-01"],
    text: "Hypervisor task: snapshot of vm-example-02 for the nightly job, OK",
  },
  {
    time: "02:16",
    kind: "backup",
    actor: ["system", "backup job"],
    text: "Backup runs: media-server, reverse-proxy, dns",
    go: "backups",
    pill: ["Verification", "verified"],
  },
  {
    day: "Yesterday",
    time: "16:45",
    kind: "commit",
    actor: ["operator", OPERATOR],
    text: "Commit d4e5f6a: wiki: update the theme",
    on: "vm-example-03",
  },
  {
    time: "14:40",
    kind: "backup",
    actor: ["system", "backup job"],
    text: "Backup run: photos",
    go: "backups",
    pill: ["Verification", "verified"],
  },
];

export const RUN = {
  id: "run-0117",
  agent: "agent-investigator",
  goal: "photos is slow",
  started: "12 min ago",
  startedBy: OPERATOR,
  runbook: { path: "docs/runbooks/slow-service.md", version: "v2", steps: 6 },
  hypotheses: [
    {
      state: "leading",
      text: "vm-example-02 is short of memory and is swapping.",
      why: "Calls 4 and 3: memory at 97 percent, swap in use since 11:50, response time rose at the same time.",
    },
    {
      state: "ruled out",
      text: "share-example-01 is slow to read.",
      why: "Call 5: read latency 4 ms, normal.",
    },
    {
      state: "ruled out",
      text: "reverse-proxy adds the delay.",
      why: "Call 6: upstream time equals the photos response time; no 5xx.",
    },
  ],
  calls: [
    {
      tool: "knowledge.fetch",
      args: '{"name":"slow-service"}',
      ms: "0.2 s",
      result: "Loaded docs/runbooks/slow-service.md v2: 6 steps.",
      raw: '{"path":"docs/runbooks/slow-service.md","version":2,"steps":6}',
    },
    {
      tool: "estate.get_entity",
      args: '{"service":"photos"}',
      ms: "0.3 s",
      result: "Running on vm-example-02, stack photos, 2 containers.",
      raw: '{"service":"photos","vm":"vm-example-02","stack":"photos","containers":["photos-server","photos-db"],"state":"running"}',
    },
    {
      tool: "health.checks",
      args: '{"service":"photos","window":"1h"}',
      ms: "0.6 s",
      result: "All 4 checks up. Response time p95 is 2.4 s; it was 0.4 s yesterday.",
      raw: '{"checks":4,"up":4,"p95_ms":2400,"p95_ms_yesterday":400}',
    },
    {
      tool: "hypervisor.vm_metrics",
      args: '{"vm":"vm-example-02","metric":"memory","window":"6h"}',
      ms: "0.9 s",
      result: "Memory at 97 percent of 4 GB. Swap in use since 11:50.",
      raw: '{"memory_mb":4096,"used_pct":97,"swap_used_mb":612,"swap_since":"11:50"}',
    },
    {
      tool: "hypervisor.vm_metrics",
      args: '{"target":"share-example-01","metric":"read_latency","window":"6h"}',
      ms: "0.7 s",
      result: "Read latency 4 ms. Normal.",
      raw: '{"read_latency_ms":4,"baseline_ms":4}',
    },
    {
      tool: "logs.query",
      args: '{"service":"reverse-proxy","query":"upstream photos","window":"1h"}',
      ms: "1.4 s",
      result: "No 5xx. Upstream time matches the photos response time.",
      raw: '{"lines":1284,"status_5xx":0,"upstream_p95_ms":2390}',
    },
    {
      tool: "plan_change",
      args: '{"kind":"vm.set_memory","vm":"vm-example-02","memory_mb":8192}',
      ms: "0.5 s",
      write: true,
      result: "Proposed plan-0042: raise memory of vm-example-02 from 4 GB to 8 GB.",
      raw: '{"plan":"plan-0042","status":"pending","destructive":false}',
    },
  ],
};

// ---- Cited answers -----------------------------------------------------------------------------

/** A live source is a tool result: the capability, its target and its age. */
export const live = (tool, target, updated) => ({
  label: `${tool}: ${target}`,
  kind: "live",
  tool,
  target,
  updated,
});
export const doc = (label, version, updated, current) => ({
  label,
  kind: "document",
  version,
  updated,
  current: current ?? version,
});

/** The Ask answer. The same text and chips in all three options; only the scope differs. */
export const ASK = {
  question: "Why is vm-example-03 short on disk, and is photos affected?",
  sentences: [
    {
      text: "Disk use on vm-example-03 reached 87 percent 40 minutes ago and the alert is still firing.",
      cites: ["c1"],
    },
    {
      text: "Most of the growth is container logs from wiki, which has no log cap.",
      cites: ["c2"],
    },
    { text: "wiki has restarted twice since the alert fired.", cites: ["c3"] },
    {
      text: "photos is not affected: it runs on vm-example-02 and shares only share-example-01 and reverse-proxy with other services.",
      cites: ["c4"],
    },
    {
      text: "The runbook for disk pressure says to prune container logs first, then to add a cap.",
      cites: ["c5"],
    },
  ],
  cites: {
    c1: {
      state: "supported",
      source: live("health.alerts", "vm-example-03", "20 s ago"),
      loc: "",
      snippet: 'disk_used_pct{vm="vm-example-03"} 87 firing since 13:40',
    },
    c2: {
      state: "supported",
      source: live("containers.logs", "vm-example-03", "1 min ago"),
      loc: "",
      snippet: "wiki-server json-file log 11.8 GB, max-size not set",
    },
    c3: {
      state: "supported",
      source: live("containers.list", "vm-example-03", "1 min ago"),
      loc: "",
      snippet: "wiki-server restarts: 2 (13:47, 13:58)",
    },
    c4: {
      state: "supported",
      source: doc("docs/services/photos.md", "v7", "9 days ago"),
      loc: " §Placement",
      snippet:
        "photos runs on vm-example-02. It reads share-example-01 and is published by reverse-proxy.",
    },
    c5: {
      state: "stale",
      source: doc("docs/runbooks/disk-pressure.md", "v3", "2 days ago", "v4"),
      loc: " §Steps",
      snippet: "1. Prune container logs. 2. Add a log cap to the stack.",
    },
  },
};

/** The "Explain this" panel on the photos page. */
export const EXPLAIN = {
  sentences: [
    { text: "photos is running on vm-example-02 in the stack photos.", cites: ["e1"] },
    {
      text: "It reads its library from share-example-01, calls media-server and is published through reverse-proxy.",
      cites: ["e2"],
    },
    {
      text: "The last backup was verified 1 day ago, but the last passed restore proof is 194 days old; the limit is 180.",
      cites: ["e3"],
    },
    {
      text: "An investigator run is looking at slow responses and waits on a plan to raise the VM's memory.",
      cites: ["e4"],
    },
  ],
  cites: {
    e1: {
      state: "supported",
      source: live("containers.list", "vm-example-02", "40 s ago"),
      loc: "",
      snippet: "photos-server Up 3 days; photos-db Up 3 days",
    },
    e2: {
      state: "supported",
      source: doc("docs/services/photos.md", "v7", "9 days ago"),
      loc: " §Dependencies",
      snippet: "Reads share-example-01. Calls media-server. Published by reverse-proxy.",
    },
    e3: {
      state: "supported",
      source: live("backups.subjects", "service:photos", "2 min ago"),
      loc: "",
      snippet: "service:photos newest 1 d ago verified; proof passed 194 d ago; flags: proof-stale",
    },
    e4: {
      state: "supported",
      source: live("runs.get", "run-0117", "now"),
      loc: "",
      snippet: "run-0117 input-required: plan-0042 vm.set_memory 8192",
    },
  },
};

export const HISTORY = [
  { title: "How are backups scheduled?", when: "Yesterday", turns: 2 },
  { title: "Which runbook covers a restore of photos?", when: "2 days ago", turns: 1 },
  { title: "Why did vm-example-01 restart last week?", when: "5 days ago", turns: 3 },
  { title: "What depends on share-example-01?", when: "8 days ago", turns: 1 },
];

/** The photos service page. */
export const PHOTOS = {
  recent: [
    {
      taken: "Yesterday 14:40",
      source: "archive-example-01",
      id: "photos-1207",
      outcome: "ok",
      size: "212.0 GiB",
      verification: "verified",
    },
    {
      taken: "2 d ago 14:40",
      source: "archive-example-01",
      id: "photos-1206",
      outcome: "ok",
      size: "209.0 GiB",
      verification: "verified",
    },
    {
      taken: "3 d ago 14:40",
      source: "archive-example-01",
      id: "photos-1205",
      outcome: "ok",
      size: "207.0 GiB",
      verification: "verified",
    },
    {
      taken: "4 d ago 14:41",
      source: "archive-example-01",
      id: "photos-1204",
      outcome: "ok",
      size: "204.0 GiB",
      verification: "verified",
    },
    {
      taken: "5 d ago 14:40",
      source: "archive-example-01",
      id: "photos-1203",
      outcome: "ok",
      size: "202.0 GiB",
      verification: "verified",
    },
  ],
  proofs: [
    {
      restored: "194 d ago",
      outcome: "passed",
      backup: "photos-1014",
      backupAt: "195 d ago",
      gone: true,
      to: "scratch VM on pve-example-01",
      checks: "Asset count matches. Opened 20 albums.",
      by: OPERATOR,
    },
    {
      restored: "371 d ago",
      outcome: "failed",
      backup: "photos-0837",
      backupAt: "372 d ago",
      gone: true,
      to: "scratch VM on pve-example-01",
      checks: "Database dump would not load.",
      by: OPERATOR,
    },
  ],
  checks: [
    {
      name: "https://photos.example.internal/api/health",
      kind: "http",
      state: "up",
      detail: "200 in 2.4 s",
      age: "20 s ago",
    },
    {
      name: "container photos-server",
      kind: "container",
      state: "up",
      detail: "up 3 d",
      age: "40 s ago",
    },
    {
      name: "container photos-db",
      kind: "container",
      state: "up",
      detail: "up 3 d",
      age: "40 s ago",
    },
    {
      name: "mount /mnt/share-example-01",
      kind: "mount",
      state: "up",
      detail: "mounted",
      age: "40 s ago",
    },
  ],
  dependsOn: [
    { kind: "share", name: "share-example-01", relation: "reads share" },
    { kind: "service", name: "media-server", relation: "calls API of" },
    { kind: "service", name: "reverse-proxy", relation: "published by" },
  ],
  secrets: [
    { name: "PHOTOS_DB_PASSWORD", used: "photos-server, photos-db", rotated: "210 d ago" },
    { name: "PHOTOS_JWT_SECRET", used: "photos-server", rotated: "210 d ago" },
    { name: "SMTP_PASSWORD", used: "photos-server", rotated: "38 d ago" },
  ],
  docs: [
    { path: "docs/services/photos.md", version: "v7", updated: "9 days ago" },
    { path: "docs/runbooks/restore-photos.md", version: "v3", updated: "194 days ago" },
    { path: "docs/runbooks/slow-service.md", version: "v2", updated: "31 days ago" },
  ],
  changes: [
    {
      time: "14:18",
      kind: "run",
      actor: ["agent", "agent-investigator"],
      text: "Run paused: input required on plan-0042",
      go: "run",
    },
    {
      time: "14:08",
      kind: "run",
      actor: ["operator", OPERATOR],
      text: 'Started the investigator on "photos is slow"',
      go: "run",
    },
    {
      time: "Yesterday 14:40",
      kind: "backup",
      actor: ["system", "backup job"],
      text: "Backup taken, verified",
      go: "backups",
    },
    {
      time: "3 d ago",
      kind: "deploy",
      actor: ["operator", OPERATOR],
      text: "Deployed photos 1.118.2 (plan-0036)",
    },
  ],
  logs: [
    "14:19:52 photos-server  GET /api/assets 200 2412ms",
    "14:19:50 photos-server  GET /api/albums 200 1987ms",
    "14:19:41 photos-db      checkpoint complete: wrote 412 buffers",
    "14:19:33 photos-server  GET /api/health 200 2390ms",
    "14:19:20 photos-server  job thumbnail-queue waiting: 14",
  ],
};

/** Disk use on vm-example-03, hourly, with the forecast. The chart block and the evidence view. */
export const DISK = {
  target: "vm-example-03",
  hours: ["07:20", "08:20", "09:20", "10:20", "11:20", "12:20", "13:20", "14:20"],
  values: [71, 72, 74, 76, 79, 82, 85, 87],
  forecast: [87, 91, 95],
  forecastHours: ["14:20", "15:50", "17:20"],
  threshold: 95,
  last: "87 %",
  note: "reaches 95 percent in about 3 hours",
};

// ---- The assistant: capabilities, assist profiles, plans in chat ---------------------------------
// Drawn from docs/design/assistant/capabilities.md, which is a proposal (TASK-89 decides it).

/**
 * The capability registry, as far as the mock-up needs it: id and effect class. `read` reads
 * through a port, `ui` acts on the operator's page, `record` writes infra-plane's own records
 * after one confirm in chat, `change` is an action kind of plan_change. Starting an agent run is
 * not classified by the proposal, so it carries `run` here and is an open question.
 */
export const CAPABILITIES = {
  "inbox.list": "read",
  "inbox.rank_reason": "read",
  "coverage.cells": "read",
  "estate.get_entity": "read",
  "estate.dependencies": "read",
  "hypervisor.vm_status": "read",
  "hypervisor.vm_metrics": "read",
  "hypervisor.snapshots": "read",
  "containers.list": "read",
  "containers.images": "read",
  "containers.logs": "read",
  "logs.query": "read",
  "health.checks": "read",
  "health.alerts": "read",
  "backups.subjects": "read",
  "backups.recent": "read",
  "backups.proofs": "read",
  "plans.get": "read",
  "runs.get": "read",
  "runs.tool_calls": "read",
  "history.events": "read",
  "knowledge.search": "read",
  "knowledge.fetch": "read",
  show: "read",
  "ui.select": "ui",
  "ui.filter": "ui",
  "ui.highlight": "ui",
  "ui.navigate": "ui",
  "ui.group": "ui",
  "ui.sort": "ui",
  "inbox.snooze": "record",
  "inbox.dismiss": "record",
  "inbox.label": "record",
  "health.acknowledge": "record",
  plan_change: "change",
  "runs.start": "run",
};

/** Every profile includes the base set: reads are prioritised by a view, never removed. */
export const BASE_TOOLS = [
  "knowledge.search",
  "knowledge.fetch",
  "estate.get_entity",
  "history.events",
  "show",
  "ui.navigate",
];

/**
 * One assist profile per view, as data: id, context (ids only), tools the view puts first (with
 * the plan kinds it may propose), the ui intents the page can perform, suggestions and preamble.
 * A suggestion is [turn id, label, effect class]. `primary` and `stub` are what the mock-up's
 * `answered` and `stub` tokens play; `limit` is a sentence the panel shows.
 */
export const ASSIST_PROFILES = {
  inbox: {
    id: "inbox",
    label: "Inbox",
    context: { view: "inbox", selection: null, filters: [] },
    tools: [
      "inbox.list",
      "inbox.rank_reason",
      "plans.get",
      "inbox.snooze",
      "inbox.dismiss",
      "inbox.label",
      "plan_change",
    ],
    planKinds: ["backup.run"],
    intents: ["ui.select", "ui.filter", "ui.group", "ui.sort"],
    suggestions: [
      ["in1", "Summarise what cannot wait", "read"],
      ["in2", "Group related items", "ui"],
      ["in3", "Snooze the drift item until Monday", "record"],
      ["in5", "Show the deploy plan here", "read"],
      ["in4", "Draft plans for the two backup items", "change"],
    ],
    preamble:
      "The inbox lists what needs the operator, one item per decision, ranked. Help the operator decide what to do first.",
    primary: "in1",
    stub: "in5",
  },
  incident: {
    id: "inbox.item",
    label: "the incident",
    context: { view: "inbox", selection: "item:incident", entity: "vm:103" },
    tools: [
      "hypervisor.vm_metrics",
      "containers.logs",
      "health.alerts",
      "health.acknowledge",
      "inbox.label",
      "plan_change",
    ],
    planKinds: ["logs.prune_and_cap"],
    intents: ["ui.select", "ui.navigate"],
    suggestions: [
      ["ic1", "Why is vm-example-03 short on disk?", "read"],
      ["ic2", "What changed before the alert?", "read"],
      ["ic3", "Draft a plan to prune the wiki logs", "change"],
    ],
    preamble:
      "One inbox item is selected: an open incident with its evidence. Explain the evidence and what would resolve it.",
    primary: "ic1",
    stub: "ic3",
  },
  coverage: {
    id: "estate.coverage",
    label: "Coverage",
    context: { view: "coverage", realm: "example.internal", visible: ["service:*"] },
    tools: ["coverage.cells", "backups.subjects", "health.checks", "plan_change"],
    planKinds: ["backup.run"],
    intents: ["ui.highlight", "ui.filter", "ui.sort", "ui.navigate"],
    suggestions: [
      ["cv1", "Where are the gaps in Restore-tested?", "ui"],
      ["cv2", "Compare wiki with dns", "read"],
      ["cv3", "Draft plans to close the backup gaps", "change"],
    ],
    preamble:
      "The coverage matrix shows each service against eight kinds of cover. Point at gaps; do not restate cells that are fine.",
    primary: "cv1",
    stub: "cv3",
  },
  service: {
    id: "estate.service",
    label: "photos",
    context: { view: "service", entity: "service:photos", tab: "overview" },
    tools: [
      "backups.recent",
      "backups.proofs",
      "health.checks",
      "containers.logs",
      "hypervisor.snapshots",
      "runs.start",
      "plan_change",
    ],
    planKinds: ["stack.restart", "backup.run", "snapshot.rollback"],
    intents: ["ui.navigate", "ui.select"],
    suggestions: [
      ["sv1", "Explain photos", "read"],
      ["sv2", "Why is it slow?", "run"],
      ["sv3", "Show the last 5 backups", "ui"],
      ["sv4", "Roll vm-example-02 back to last night's snapshot", "change"],
    ],
    preamble:
      "An entity page for one service, with tabs. Answer about this service first; say which tab holds the detail.",
    primary: "sv3",
    stub: "sv4",
    limit:
      "Only the operator records a restore proof (spec 030, FR-018). The assistant can open the form; it cannot fill it in.",
  },
  report: {
    id: "estate.report.backups",
    label: "the Backups report",
    context: { view: "report", report: "backups", sort: "flags" },
    tools: ["backups.subjects", "backups.recent", "backups.proofs", "plan_change"],
    planKinds: ["backup.run"],
    intents: ["ui.filter", "ui.sort", "ui.navigate"],
    suggestions: [
      ["rp1", "Which subjects have no passed restore proof?", "read"],
      ["rp2", "Draft plans to close the backup gaps", "change"],
    ],
    preamble:
      "The Backups page lists every backup subject with its newest backup, verification, flags and restore proof.",
    primary: "rp1",
    stub: "rp2",
  },
  plan: {
    id: "plans.plan",
    label: "plan-0041",
    context: { view: "plan", plan: "plan-0041", version: 1 },
    tools: ["plans.get", "estate.dependencies", "containers.images"],
    planKinds: [],
    intents: ["ui.navigate"],
    suggestions: [
      ["pl1", "Explain this diff", "read"],
      ["pl2", "What breaks if this fails?", "read"],
      ["pl3", "Has this image been deployed before?", "read"],
    ],
    preamble:
      "A plan waits for approval. Explain the change and its risk. Never suggest that it is safe to approve.",
    primary: "pl2",
    stub: "",
    limit:
      "On a plan page the assistant reads only. Writes are scoped to the view, and this view declares none.",
  },
  timeline: {
    id: "timeline",
    label: "Timeline",
    context: { view: "timeline", window: "24h", filters: [] },
    tools: ["history.events", "logs.query", "inbox.label"],
    planKinds: [],
    intents: ["ui.filter", "ui.select", "ui.navigate"],
    suggestions: [
      ["tl1", "What changed before the disk alert?", "read"],
      ["tl2", "Only show vm-example-03", "ui"],
    ],
    preamble:
      "The timeline lists what changed and who or what changed it. Relate events in time; do not infer cause without evidence.",
    primary: "tl1",
    stub: "",
  },
  run: {
    id: "agents.run",
    label: "run-0117",
    context: { view: "run", run: "run-0117" },
    tools: ["runs.get", "runs.tool_calls", "logs.query"],
    planKinds: [],
    intents: ["ui.select", "ui.navigate"],
    suggestions: [
      ["rn1", "Summarise the run so far", "read"],
      ["rn2", "Why hypothesis 2 was ruled out", "read"],
      ["rn3", "Show the proxy log lines behind call 6", "read"],
    ],
    preamble:
      "An agent run with its tool calls and hypotheses. Report what the agent did and found; do not continue its work.",
    primary: "rn1",
    stub: "",
    limit: "The assistant reads the run. Replying to the agent stays on the run page.",
  },
};

/** Plans the assistant shows or drafts in chat. plan-0041 is the plan page's plan. */
export const CHAT_PLANS = {
  "plan-0041": {
    id: "plan-0041",
    title: PLAN.title,
    by: ["agent", "agent-updater"],
    expires: "expires 15:05, 44 min left",
    target: "media-server on vm-example-02",
    action: PLAN.action,
    blast: PLAN.blast.map((b) => [b.name, b.effect]),
    guard: "Step 1 snapshots vm-example-02 before anything else runs.",
    diff: PLAN.diff,
    command: PLAN.command,
  },
  "plan-0043": {
    id: "plan-0043",
    title: "Back up vm-example-03 now",
    by: ["operator", OPERATOR, "assistant"],
    expires: "expires in 2 h",
    target: "vm-example-03 to pbs-example-01, mode snapshot (the VM keeps running)",
    action: 'backup.run {"vmid":103,"target":"pbs-example-01","mode":"snapshot"}',
    blast: [
      [
        "monitoring, wiki",
        "Keep running. Disk reads on vm-example-03 are slower for about 10 minutes.",
      ],
    ],
    diff: null,
    command: "vzdump 103 --storage pbs-example-01 --mode snapshot",
  },
  "plan-0044": {
    id: "plan-0044",
    title: "Declare the wiki database for backup and back up vm-example-03",
    by: ["operator", OPERATOR, "assistant"],
    expires: "expires in 2 h",
    target: "deployment configuration: declared services",
    action: 'config.pull_request {"file":"deploy/backups.yaml"}',
    blast: [
      ["wiki", "No effect until the pull request merges. Then wiki counts as a backup subject."],
    ],
    diff: {
      file: "deploy/backups.yaml",
      lines: [
        ["h", "@@ -14,3 +14,6 @@ services:"],
        [" ", "  - name: monitoring"],
        [" ", "    archive: monitoring-*"],
        ["+", "  - name: wiki"],
        ["+", "    archive: wiki-*"],
        ["+", "    volumes: [wiki-db]"],
      ],
    },
    command: "gh pr create --title 'backups: declare wiki' --body-file plan-0044.md",
  },
  "plan-0046": {
    id: "plan-0046",
    title: "Prune the container logs of wiki and cap them at 50 MB",
    by: ["operator", OPERATOR, "assistant"],
    expires: "expires in 2 h",
    target: "wiki on vm-example-03",
    action: 'logs.prune_and_cap {"stack":"wiki","max_size":"50m"}',
    blast: [
      [
        "wiki",
        "Restarts once, about 20 s. The container logs written before now are deleted from the host; the central log store keeps its copy.",
      ],
    ],
    diff: {
      file: "stacks/wiki/compose.yaml",
      lines: [
        ["h", "@@ -6,3 +6,8 @@ services:"],
        [" ", "  wiki-server:"],
        [" ", "    restart: unless-stopped"],
        ["+", "    logging:"],
        ["+", "      driver: json-file"],
        ["+", "      options:"],
        ["+", '        max-size: "50m"'],
        ["+", '        max-file: "3"'],
      ],
    },
    command:
      "truncate -s 0 $(docker inspect -f '{{.LogPath}}' wiki-server) && docker compose -f /opt/stacks/wiki/compose.yaml up -d",
  },
  "plan-0048": {
    id: "plan-0048",
    destructive: true,
    title: "Roll vm-example-02 back to the snapshot nightly-0310",
    by: ["operator", OPERATOR, "assistant"],
    expires: "expires in 2 h",
    target: "vm-example-02, snapshot nightly-0310 (taken 03:10, 11 h ago)",
    action: 'snapshot.rollback {"vmid":102,"snapshot":"nightly-0310"}',
    blast: [
      ["photos", "Stops, then starts as it was at 03:10."],
      ["media-server", "Stops, then starts as it was at 03:10."],
      ["reverse-proxy", "Answers 502 for both while the VM restarts, about 2 minutes."],
    ],
    loss: [
      "Everything written on vm-example-02 since 03:10: about 11 hours.",
      "photos: uploads and album edits since 03:10 (the library on share-example-01 is not rolled back, so the database and the files will disagree).",
      "The investigator run's findings stay; the state it measured does not.",
    ],
    diff: null,
    command: "qm rollback 102 nightly-0310",
  },
};

/** The first lines of the log result behind call 6 of run-0117 (1,284 lines; a block shows 500). */
export const PROXY_LOG = [
  "14:11:02 reverse-proxy  photos.example.internal GET /api/assets 200 upstream=2.41s",
  "14:11:02 reverse-proxy  photos.example.internal GET /api/albums 200 upstream=1.98s",
  "14:11:04 reverse-proxy  photos.example.internal GET /api/health 200 upstream=2.39s",
  "14:11:09 reverse-proxy  photos.example.internal GET /api/assets/thumb 200 upstream=2.52s",
  "14:11:15 reverse-proxy  photos.example.internal GET /api/assets 200 upstream=2.44s",
  "14:11:21 reverse-proxy  photos.example.internal POST /api/sync 200 upstream=2.87s",
  "14:11:30 reverse-proxy  photos.example.internal GET /api/albums 200 upstream=2.03s",
  "14:11:34 reverse-proxy  photos.example.internal GET /api/health 200 upstream=2.40s",
];
