// One fixture for all three options. Placeholders only: nothing here is site data.
// Times are relative to a fixed "now" of 14:20.

export const NOW = "14:20";
export const REALM = "example.internal";
export const OPERATOR = "demo-operator";
export const NODE = { name: "pve-example-01", state: "online" };

export const SCREENS = [
  ["home", "Home"],
  ["service", "Service"],
  ["backups", "Backups"],
  ["approve", "Approve"],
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
    flags: [
      ["Plan", "pending"],
      ["Update", "available"],
    ],
    coverage: ["up", "verified", "fresh", "covered", "covered", "covered", "in-sync"],
  },
  wiki: {
    vm: "vm-example-03",
    state: "running",
    flags: [
      ["Incident", "open"],
      ["Backup", "missing"],
      ["Expiry", "expiring", "6 d"],
    ],
    coverage: ["flapping", "missing", "none", "covered", "covered", "gap", "in-sync"],
  },
  monitoring: {
    vm: "vm-example-03",
    state: "running",
    flags: [["Backup", "failed"]],
    coverage: ["up", "failed", "due", "covered", "covered", "covered", "in-sync"],
  },
  photos: {
    vm: "vm-example-02",
    state: "running",
    flags: [
      ["Proof age", "overdue", "94 d"],
      ["Run", "input-required"],
    ],
    coverage: ["up", "verified", "overdue", "covered", "covered", "covered", "in-sync"],
  },
  "reverse-proxy": {
    vm: "vm-example-01",
    state: "running",
    flags: [["Drift", "drifted"]],
    coverage: ["up", "verified", "fresh", "covered", "covered", "covered", "drifted"],
  },
  dns: {
    vm: "vm-example-01",
    state: "running",
    flags: [],
    coverage: ["up", "verified", "fresh", "covered", "covered", "covered", "in-sync"],
  },
  "home-automation": {
    vm: "vm-example-04",
    state: "stopped",
    flags: [],
    coverage: ["silent", "unverified", "none", "gap", "gap", "gap", "unchecked"],
  },
};

/** The coverage matrix columns (TASK-46, B7) and the state family each cell is drawn from. */
export const COVERAGE_COLS = [
  { key: "monitored", label: "Monitored", family: "Check" },
  { key: "backed-up", label: "Backed up", family: "Backup" },
  { key: "restore-tested", label: "Restore-tested", family: "Proof age" },
  { key: "documented", label: "Documented", family: "Coverage" },
  { key: "image-pinned", label: "Image-pinned", family: "Coverage" },
  { key: "log-capped", label: "Log-capped", family: "Coverage" },
  { key: "in-sync", label: "In sync", family: "Drift" },
];

const grow = (from, to, n) =>
  Array.from({ length: n }, (_, i) => +(from + ((to - from) * i) / (n - 1)).toFixed(1));

/** Backups across the estate, ordered by the inbox ranking: failed, missing, overdue, then fine. */
export const BACKUPS = [
  {
    service: "monitoring",
    last: "6 h ago",
    state: "failed",
    note: "Repository refused the upload: lock held by another run.",
    spark: { values: [8.6, 8.7, 8.9, 9.0, 9.1, 9.2, 9.3, 9.4], last: "9.4 GB" },
    proof: { age: 82, limit: 90, state: "due" },
  },
  {
    service: "wiki",
    gap: true,
    state: "missing",
    note: "Volume wiki-db is not in any backup job.",
    proof: { state: "none" },
  },
  {
    service: "photos",
    last: "1 d ago",
    state: "verified",
    spark: {
      values: grow(188, 212, 10),
      forecast: [212, 221, 232],
      threshold: 250,
      last: "212 GB",
      note: "reaches the 250 GB quota in about 5 weeks",
    },
    proof: { age: 94, limit: 90, state: "overdue" },
  },
  {
    service: "media-server",
    last: "12 h ago",
    state: "verified",
    spark: { values: [37.6, 37.8, 37.7, 37.9, 38, 38, 38.1, 38], last: "38 GB" },
    proof: { age: 12, limit: 90, state: "fresh" },
  },
  {
    service: "reverse-proxy",
    last: "12 h ago",
    state: "verified",
    spark: { values: [0.4, 0.4, 0.4, 0.4, 0.4, 0.4, 0.4, 0.4], last: "0.4 GB" },
    proof: { age: 5, limit: 90, state: "fresh" },
  },
  {
    service: "dns",
    last: "12 h ago",
    state: "verified",
    spark: { values: [0.2, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2], last: "0.2 GB" },
    proof: { age: 5, limit: 90, state: "fresh" },
  },
  {
    service: "home-automation",
    last: "9 d ago",
    state: "unverified",
    note: "VM stopped; last run was not verified.",
    spark: { values: [3, 3, 3.1, 3.1, 3.1, 3.1, 3.1, 3.1], last: "3.1 GB" },
    proof: { state: "none" },
  },
];

/** The inbox ranking (B), also the order of A's Overview items and C's matrix flags. */
export const INBOX = [
  {
    id: "plan",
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
    pill: ["Incident", "open"],
    title: "Disk pressure on vm-example-03",
    entity: "vm-example-03",
    since: "40 m",
    sinceLabel: "firing",
    action: "Acknowledge",
    domain: "incidents",
  },
  {
    id: "backup-failed",
    pill: ["Backup", "failed"],
    title: "Backup of monitoring failed",
    entity: "monitoring",
    since: "6 h",
    sinceLabel: "ago",
    action: "Open a retry plan",
    domain: "reliability",
  },
  {
    id: "backup-missing",
    pill: ["Backup", "missing"],
    title: "wiki database volume has no backup",
    entity: "wiki",
    since: "3 d",
    sinceLabel: "since found",
    action: "Open a plan to add it",
    domain: "reliability",
  },
  {
    id: "cert",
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
    pill: ["Proof age", "overdue", "94 d"],
    title: "Restore of photos not proven for 94 days",
    entity: "photos",
    since: "4 d",
    sinceLabel: "overdue",
    action: "Schedule a restore test",
    domain: "reliability",
  },
  {
    id: "run",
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
    pill: ["Drift", "drifted"],
    title: "reverse-proxy compose file differs from the repo",
    entity: "reverse-proxy",
    since: "1 h 50 m",
    sinceLabel: "since found",
    action: "Review the diff",
    domain: "changes",
  },
  {
    id: "update",
    pill: ["Update", "available"],
    title: "media-server 1.42.1 to 1.43.0",
    entity: "media-server",
    since: "5 h",
    sinceLabel: "since found",
    action: "Open the deploy plan",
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
          kind: "restart",
          actor: ["system", "docker"],
          text: "Container wiki restarted (second time)",
        },
        {
          time: "13:47",
          kind: "restart",
          actor: ["system", "docker"],
          text: "Container wiki restarted",
        },
        {
          time: "13:40",
          kind: "bell",
          actor: ["system", "alerts"],
          text: "Alert firing: disk 87 percent on vm-example-03",
        },
      ],
    },
  },
  {
    time: "13:05",
    kind: "plan",
    actor: ["agent", "agent-updater"],
    text: "Proposed plan-0041: deploy media-server 1.43.0",
    go: "approve",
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
    go: "backups",
    pill: ["Backup", "failed"],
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
    pill: ["Backup", "verified"],
  },
  {
    day: "Yesterday",
    time: "16:45",
    kind: "commit",
    actor: ["operator", OPERATOR],
    text: "Commit d4e5f6a: wiki: update the theme",
  },
  {
    time: "14:40",
    kind: "backup",
    actor: ["system", "backup job"],
    text: "Backup run: photos",
    go: "backups",
    pill: ["Backup", "verified"],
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
      tool: "runbook.load",
      args: '{"name":"slow-service"}',
      ms: "0.2 s",
      result: "Loaded docs/runbooks/slow-service.md v2: 6 steps.",
      raw: '{"path":"docs/runbooks/slow-service.md","version":2,"steps":6}',
    },
    {
      tool: "inventory.get_service",
      args: '{"service":"photos"}',
      ms: "0.3 s",
      result: "Running on vm-example-02, stack photos, 2 containers.",
      raw: '{"service":"photos","vm":"vm-example-02","stack":"photos","containers":["photos-server","photos-db"],"state":"running"}',
    },
    {
      tool: "checks.query",
      args: '{"service":"photos","window":"1h"}',
      ms: "0.6 s",
      result: "All 4 checks up. Response time p95 is 2.4 s; it was 0.4 s yesterday.",
      raw: '{"checks":4,"up":4,"p95_ms":2400,"p95_ms_yesterday":400}',
    },
    {
      tool: "metrics.query",
      args: '{"vm":"vm-example-02","metric":"memory","window":"6h"}',
      ms: "0.9 s",
      result: "Memory at 97 percent of 4 GB. Swap in use since 11:50.",
      raw: '{"memory_mb":4096,"used_pct":97,"swap_used_mb":612,"swap_since":"11:50"}',
    },
    {
      tool: "metrics.query",
      args: '{"target":"share-example-01","metric":"read_latency","window":"6h"}',
      ms: "0.7 s",
      result: "Read latency 4 ms. Normal.",
      raw: '{"read_latency_ms":4,"baseline_ms":4}',
    },
    {
      tool: "logs.search",
      args: '{"service":"reverse-proxy","query":"upstream photos","window":"1h"}',
      ms: "1.4 s",
      result: "No 5xx. Upstream time matches the photos response time.",
      raw: '{"lines":1284,"status_5xx":0,"upstream_p95_ms":2390}',
    },
    {
      tool: "plans.propose",
      args: '{"action":"vm.set_memory","vm":"vm-example-02","memory_mb":8192}',
      ms: "0.5 s",
      write: true,
      result: "Proposed plan-0042: raise memory of vm-example-02 from 4 GB to 8 GB.",
      raw: '{"plan":"plan-0042","status":"pending","destructive":false}',
    },
  ],
};

// ---- Cited answers -----------------------------------------------------------------------------

const live = (label, updated) => ({ label, kind: "live", updated });
const doc = (label, version, updated, current) => ({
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
      source: live("alerts: disk vm-example-03", "20 s ago"),
      loc: "",
      snippet: 'disk_used_pct{vm="vm-example-03"} 87 firing since 13:40',
    },
    c2: {
      state: "supported",
      source: live("docker: vm-example-03", "1 min ago"),
      loc: "",
      snippet: "wiki-server json-file log 11.8 GB, max-size not set",
    },
    c3: {
      state: "supported",
      source: live("docker: vm-example-03", "1 min ago"),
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
  sources: ["alerts", "docker: vm-example-03", "photos.md", "disk-pressure.md"],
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
      text: "The last backup was verified 1 day ago, but a restore has not been proven for 94 days; the limit is 90.",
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
      source: live("docker: vm-example-02", "40 s ago"),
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
      source: live("backup repository", "2 min ago"),
      loc: "",
      snippet: "photos: last snapshot verified 1 d ago; last restore test 94 d ago",
    },
    e4: {
      state: "supported",
      source: live("agent runs: run-0117", "now"),
      loc: "",
      snippet: "run-0117 input-required: plan-0042 vm.set_memory 8192",
    },
  },
  sources: ["docker: vm-example-02", "photos.md", "backup repository", "run-0117"],
};

export const HISTORY = [
  { title: "How are backups scheduled?", when: "Yesterday", turns: 2 },
  { title: "Which runbook covers a restore of photos?", when: "2 days ago", turns: 1 },
  { title: "Why did vm-example-01 restart last week?", when: "5 days ago", turns: 3 },
  { title: "What depends on share-example-01?", when: "8 days ago", turns: 1 },
];

/** The photos service page. */
export const PHOTOS = {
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
    { path: "docs/runbooks/restore-photos.md", version: "v3", updated: "94 days ago" },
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
      text: "Backup run, verified",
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
