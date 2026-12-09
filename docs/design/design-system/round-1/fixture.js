/* TASK-9 round 1 — shared fixture. Every option renders from this object.
   Data and copy are identical across options; only presentation differs.
   Public repo (ADR-0002): placeholder names and RFC 5737 addresses only. */
window.FIXTURE = {
  product: "infra-plane",
  now: "14:05:14",

  options: {
    a: {
      key: "A",
      name: "Graphite",
      thesis: "Linear-faithful calm: neutral cool greys, one indigo accent, and state carried by icon shape (ring, half-fill, full-fill, dashed circle), with colour as a secondary cue.",
      risk: "So quiet that a destructive plan does not feel different enough from a reboot."
    },
    b: {
      key: "B",
      name: "Signal",
      thesis: "State legible from across the room: tinted pills on a strong lightness ladder, pale for passive states and solid for states that demand action, with warm amber and red reserved for destructive and failure.",
      risk: "Dense tables of pills get busy, and colour does more work than Linear allows."
    },
    c: {
      key: "C",
      name: "Console",
      thesis: "The raw text is the product: mono-forward, hairline grid, uppercase mono micro-labels, and states as bracketed mono tags with a leading glyph; Inter for prose only.",
      risk: "Reads as a terminal skin: less approachable for non-technical readers and furthest from Linear's softness."
    }
  },

  shell: {
    nav: [
      { id: "inventory", label: "Inventory", key: "G I", active: true },
      { id: "plans", label: "Plans", key: "G P", count: 2 },
      { id: "audit", label: "Audit", key: "G A" },
      { id: "ask", label: "Ask", key: "G Q" }
    ],
    search: "Search VMs, plans, audit…",
    pendingPlans: 2,
    operator: "operator@example.internal"
  },

  nodes: [
    { id: "node-a", host: "pve-a.example.internal", reachable: true, liveLabel: "live", lastRead: "14:05:09" },
    { id: "node-b", host: "pve-b.example.internal", reachable: false, lastConfirmed: "14:02:11", ago: "3 min ago" }
  ],

  columns: ["Name", "VMID", "State", "CPU", "Memory", "Disk", "Uptime", "IP"],

  vms: [
    { node: "node-a", name: "demo-web",   vmid: 9001, state: "running", cpu: "23.4%", mem: "3.1 / 8 GiB",  disk: "41 / 64 GiB",  uptime: "12d 4h", ip: "192.0.2.11" },
    { node: "node-a", name: "demo-db",    vmid: 9002, state: "stopped", cpu: "—",     mem: "— / 16 GiB",  disk: "88 / 128 GiB", uptime: "—",      ip: "192.0.2.12" },
    { node: "node-a", name: "demo-ci",    vmid: 9003, state: "paused",  cpu: "0.0%",  mem: "5.8 / 8 GiB",  disk: "52 / 96 GiB",  uptime: "3d 7h",  ip: "192.0.2.13" },
    { node: "node-a", name: "demo-cache", vmid: 9005, state: "running", cpu: "4.1%",  mem: "1.7 / 4 GiB",  disk: "9 / 32 GiB",   uptime: "1m",     ip: "192.0.2.15" },
    { node: "node-a", name: "demo-queue", vmid: 9006, state: "running", cpu: "11.8%", mem: "2.2 / 4 GiB",  disk: "14 / 32 GiB",  uptime: "12d 4h", ip: "192.0.2.16" },
    { node: "node-a", name: "demo-mon",   vmid: 9008, state: "unknown", cpu: "—",     mem: "— / 2 GiB",   disk: "6 / 16 GiB",   uptime: "—",      ip: "192.0.2.18" },
    { node: "node-b", name: "demo-off",   vmid: 9004, state: "stopped", cpu: "—",     mem: "— / 4 GiB",   disk: "20 / 32 GiB",  uptime: "—",      ip: "198.51.100.4" },
    { node: "node-b", name: "demo-dns",   vmid: 9007, state: "running", cpu: "1.2%",  mem: "0.4 / 1 GiB",  disk: "3 / 8 GiB",    uptime: "40d 2h", ip: "198.51.100.7" }
  ],
  focusVmid: 9001,
  hoverVmid: 9005,
  staleNote: "last confirmed 14:02:11 · 3 min ago",
  unreachableNote: "Node unreachable. Showing last-known data; actions are disabled.",

  approval: {
    urn: "urn:infra-plane:plan:0193f2a4-7c1e-7b3a-9d2e-4f6a8c0b1e57",
    shortId: "plan:0193f2a4…1e57",
    title: "Roll back demo-web to snapshot before-test",
    action: "snapshot.rollback",
    target: { adapter: "proxmox", node: "node-a", vmid: 9001, name: "demo-web" },
    params: { snapshot: "before-test" },
    requestedBy: { kind: "agent", name: "demo-agent", urn: "urn:infra-plane:agent-key:0193f1c0-2b4d-7e8f-a1b2-c3d4e5f60718" },
    created: "14:05:02",
    expires: "14:20:02",
    countdown: "14:48",
    countdownLabel: "expires in 14:48 · at 14:20:02",
    status: "pending",
    destructive: true,
    snapshot: { name: "before-test", taken: "2026-12-09 13:20:04", age: "45 min ago", description: "before schema test" },
    lostHeading: "What will be lost",
    lost: [
      "Every disk change on demo-web since 13:20:04 — 45 minutes of writes.",
      "The VM's running memory state: open connections, caches and in-flight work."
    ],
    keptNote: "The safety snapshot keeps disk state only. It does not save memory, so the running state cannot be recovered after approval.",
    steps: [
      { n: 1, title: "Take safety snapshot", detail: "ip-safety-3f9a1c0e · disk only, no memory", code: "ip-safety-3f9a1c0e", state: "pending" },
      { n: 2, title: "Roll back to before-test", detail: "snapshot taken 2026-12-09 13:20:04 · “before schema test”", code: "before-test", state: "pending" }
    ],
    fingerprintHeading: "Drift fingerprint · captured at plan time 14:05:02",
    fingerprint: [
      ["status", "running"],
      ["node", "node-a"],
      ["name", "demo-web"],
      ["lock", "none"],
      ["configDigest", "9c1e4b7a…"],
      ["targetCounter", "17"],
      ["snapshotPresent", "true"]
    ],
    fingerprintNote: "Re-checked before apply. Any difference invalidates the plan.",
    approver: "operator@example.internal",
    approverNote: "Only an operator can approve. Agents can request, never approve."
  },

  taskLog: {
    planUrn: "urn:infra-plane:plan:0193f29e-1b2c-7d4e-8f60-a1b2c3d4e5f6",
    shortId: "plan:0193f29e…e5f6",
    title: "Reboot demo-cache",
    vmid: 9005,
    status: "applying",
    step: "step 2 of 2 · verify postcondition",
    lines: [
      ["14:03:41", "UPID:node-a:0002A1F3:…:qmreboot:9005:  starting reboot"],
      ["14:03:41", "requesting guest shutdown (timeout 180s)"],
      ["14:03:44", "guest agent acknowledged shutdown"],
      ["14:03:58", "VM 9005 stopped"],
      ["14:03:59", "starting VM 9005"],
      ["14:04:00", "scsi0: attached disk 32 GiB"],
      ["14:04:02", "VM 9005 started"],
      ["14:04:03", "waiting for guest agent"],
      ["14:04:31", "guest agent responding"],
      ["14:04:32", "verifying postcondition: status running"],
      ["14:05:12", "postcondition pending: uptime 70s, need 90s"]
    ],
    tail: "following · 11 lines"
  },

  audit: {
    entries: "1,284",
    brokenSeq: 1042,
    intact: { call: "verify_audit", result: "{ intact: true }", text: "Chain intact · 1,284 entries verified", at: "14:05:12" },
    broken: { call: "verify_audit", result: "{ intact: false, firstBrokenSeq: 1042 }", text: "Chain broken at seq 1042 · entries from 1042 onward cannot be trusted", at: "14:05:12" },
    filters: [
      { label: "Time", value: "Last 15 min" },
      { label: "Actor", value: "Any" },
      { label: "VM", value: "Any" },
      { label: "Outcome", value: "Any" }
    ],
    columns: ["Seq", "Time", "Actor", "Surface", "Tool", "Target", "Outcome", "Plan", "Hash"],
    rows: [
      { seq: 1035, time: "13:58:02", actor: "operator",  who: "operator@example.internal", surface: "ui",  tool: "vm.list",       target: "node-a",      outcome: "allowed",   plan: "",                    hash: "a3f19c07" },
      { seq: 1036, time: "13:58:40", actor: "agent",     who: "demo-agent",                surface: "mcp", tool: "vm.list",       target: "node-a",      outcome: "allowed",   plan: "",                    hash: "5e2d8b14" },
      { seq: 1037, time: "13:59:12", actor: "agent",     who: "demo-agent",                surface: "mcp", tool: "get_task_log",  target: "9005",        outcome: "succeeded", plan: "",                    hash: "c07a3e91" },
      { seq: 1038, time: "14:00:05", actor: "agent",     who: "demo-agent",                surface: "mcp", tool: "plan_change",   target: "9005",        outcome: "allowed",   plan: "plan:0193f29e…e5f6",  hash: "1b9f6d22" },
      { seq: 1039, time: "14:01:30", actor: "anonymous", who: "anonymous",                 surface: "mcp", tool: "approve_plan",  target: "9005",        outcome: "refused",   plan: "plan:0193f29e…e5f6",  hash: "e48c0a5f" },
      { seq: 1040, time: "14:02:44", actor: "operator",  who: "operator@example.internal", surface: "ui",  tool: "approve_plan",  target: "9005",        outcome: "allowed",   plan: "plan:0193f29e…e5f6",  hash: "7d31b6e0" },
      { seq: 1041, time: "14:03:39", actor: "operator",  who: "operator@example.internal", surface: "ui",  tool: "apply_change",  target: "9005",        outcome: "allowed",   plan: "plan:0193f29e…e5f6",  hash: "92ae4c18" },
      { seq: 1042, time: "14:04:10", actor: "agent",     who: "demo-agent",                surface: "mcp", tool: "get_task_log",  target: "9005",        outcome: "succeeded", plan: "plan:0193f29e…e5f6",  hash: "0f6e2a9d" },
      { seq: 1043, time: "14:04:31", actor: "operator",  who: "operator@example.internal", surface: "ui",  tool: "verify_audit",  target: "audit",       outcome: "succeeded", plan: "",                    hash: "b52c97f3" },
      { seq: 1044, time: "14:04:58", actor: "agent",     who: "demo-agent",                surface: "mcp", tool: "vm.list",       target: "node-b",      outcome: "failed",    plan: "",                    hash: "6a0d1e84" },
      { seq: 1045, time: "14:05:02", actor: "agent",     who: "demo-agent",                surface: "mcp", tool: "plan_change",   target: "9001",        outcome: "allowed",   plan: "plan:0193f2a4…1e57",  hash: "3c8b5f60" },
      { seq: 1046, time: "14:05:05", actor: "operator",  who: "operator@example.internal", surface: "ui",  tool: "vm.list",       target: "node-a",      outcome: "allowed",   plan: "",                    hash: "f19e7a2b" },
      { seq: 1047, time: "14:05:09", actor: "agent",     who: "demo-agent",                surface: "mcp", tool: "get_task_log",  target: "9005",        outcome: "unknown",   plan: "plan:0193f29e…e5f6",  hash: "8d4a03c6" },
      { seq: 1048, time: "14:05:12", actor: "operator",  who: "operator@example.internal", surface: "ui",  tool: "verify_audit",  target: "audit",       outcome: "succeeded", plan: "",                    hash: "2e7f91bd" }
    ]
  },

  answer: {
    question: "Is demo-db safe to roll back before tonight's schema migration?",
    status: "Answering · 4 sources · 1 still checking",
    // Each sentence: text plus citation ids. "uncited" marks a factual sentence with no source.
    sentences: [
      { text: "demo-db (9002) is stopped on node-a, so a rollback will not interrupt live connections.", cites: ["S1"] },
      { text: "The backup role dumps the database to the backup volume every night before it changes anything.", cites: ["S2"] },
      { text: "The restore runbook says to take a fresh snapshot before any rollback and to verify the dump afterwards.", cites: ["S3"] },
      { text: "Tonight's migration can be reversed without a restore.", cites: ["S4"] },
      { text: "demo-db has two snapshots, and the newest is from yesterday.", cites: [], uncited: true }
    ],
    uncitedFlag: "No source supports this sentence.",
    streaming: true,
    openCite: "S2",
    sources: [
      { id: "S1", state: "supported", kind: "live hypervisor", source: "hypervisor:node-a/9002", version: "hypervisor:node-a/9002 @ live read 14:05:09", updated: "14:05:09 · live", snippet: "status: stopped · lock: none · node: node-a", stale: false },
      { id: "S2", state: "supported", kind: "repository file", source: "infra/ansible/roles/postgres/tasks/backup.yml", version: "infra/ansible/roles/postgres/tasks/backup.yml @ 4e1c9a2", updated: "2026-12-02 · 7 days ago", snippet: "- name: Dump database before changes\n  command: pg_dump --format=custom --file=/backup/nightly.dump", stale: true, head: "b7d0f31", staleNote: "Source changed since the cited version. HEAD is now b7d0f31." },
      { id: "S3", state: "checking", kind: "repository file", source: "docs/runbooks/db-restore.md", version: "docs/runbooks/db-restore.md @ 4e1c9a2", updated: "2026-11-27 · 12 days ago", snippet: "Take a fresh snapshot before any rollback.", stale: false },
      { id: "S4", state: "unsupported", kind: "repository file", source: "infra/notes/migrations.md", version: "infra/notes/migrations.md @ 4e1c9a2", updated: "2026-11-20 · 19 days ago", snippet: "Migrations are applied in order. No rollback scripts exist yet.", stale: false }
    ]
  },

  // State vocabulary. Labels are the copy; each option supplies icon and styling.
  states: [
    { family: "VM", items: ["running", "stopped", "paused", "unknown"] },
    { family: "Plan", items: ["pending", "approved", "rejected", "expired", "invalid", "applying", "applied"] },
    { family: "Outcome", items: ["succeeded", "failed", "unknown"] },
    { family: "Audit outcome", items: ["allowed", "refused"], note: "succeeded, failed and unknown reuse the Outcome badges" },
    { family: "Step", items: ["pending", "running", "succeeded", "failed", "skipped", "unknown"] },
    { family: "Citation", items: ["supported", "unsupported", "checking", "stale"] },
    { family: "Marker", items: ["stale-data", "destructive"] },
    { family: "Actor", items: ["operator", "agent", "anonymous"] }
  ],

  mono: {
    urn: "urn:infra-plane:plan:0193f2a4-7c1e-7b3a-9d2e-4f6a8c0b1e57",
    sha256: "sha256:3f9a1c0e7b2d4a6f8e1c5b9d0a3e7f2c4b8d6a1e9f0c3b5d7a2e4f6c8b0d1e3a",
    logLine: "14:03:41  UPID:node-a:0002A1F3:…:qmreboot:9005:  starting reboot",
    toolCall: "plan_change {\"action\":\"snapshot.rollback\",\"vmid\":9001,\"params\":{\"snapshot\":\"before-test\"}}",
    digits: ["0.00", "1.11", "88.88"],
    disambiguation: "0O1lI|"
  },

  // Six sample badges shown on the overview card, in this order.
  sampleBadges: [["VM", "running"], ["Plan", "pending"], ["Outcome", "failed"], ["Marker", "destructive"], ["Actor", "operator"], ["Actor", "agent"]]
};
