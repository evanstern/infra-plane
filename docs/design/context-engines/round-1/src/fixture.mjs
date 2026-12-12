// Placeholder data for the round. Every name is an example: no real host, address or person.
import * as F from "../../../product/confirmed/src/fixture.mjs";

export const REALM = F.REALM;
export const NODE = F.NODE;
export const OPERATOR = F.OPERATOR;
export const COLS = F.COVERAGE_COLS;
export const cellOf = F.cellOf;

/** The confirmed estate, plus the stack that runs Akashic. */
export const VMS = F.VMS.map((v) =>
  v.name === "vm-example-03" ? { ...v, services: [...v.services, "akashic"] } : v,
);
export const SERVICES = {
  ...F.SERVICES,
  akashic: {
    vm: "vm-example-03",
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
};

/**
 * What an adapter can report. The first four are the port as built (ADR-0015); the rest are what
 * this round proposes, each optional. A page shows a section only when its capability is reported.
 */
export const CAPS = [
  ["search", "Search", "built", "Answers draw on it"],
  ["fetch", "Fetch", "built", "Citations can be opened and checked"],
  ["versions", "Versions", "built", "Citations can go stale"],
  ["corpus", "Corpus", "proposed", "The Corpus section lists what it indexes"],
  ["freshness", "Freshness", "proposed", "Sync state and the indexed commit of each repository"],
  ["reload", "Reload", "proposed", "Resync, as a plan"],
  ["metrics", "Metrics", "proposed", "Engine-side latency and queue depth on Health"],
  [
    "capture",
    "Capture",
    "proposed",
    "Captured lessons and decisions can be written to it (TASK-53)",
  ],
];

export const ENGINES = {
  akashic: {
    name: "akashic",
    adapter: "akashic",
    adapterNote: "Akashic's own adapter",
    personal: false,
    state: ["Engine", "reachable"],
    flags: [["Sync", "behind", "1 repo"]],
    kind: "documents and structure",
    basis: "As indexed",
    versionCell: "the indexed commit",
    latency: "182 ms",
    p95: "640 ms",
    lastSearch: "Answered, 14:18 (2 min ago)",
    citations7d: 212,
    share: 71,
    stale: 9,
    gone: 1,
    timeouts: 0,
    runsOn: { service: "akashic", vm: "vm-example-03", stack: "akashic" },
    caps: {
      search: "reported",
      fetch: "reported",
      versions: "partial",
      corpus: "reported",
      freshness: "reported",
      reload: "reported",
      metrics: "reported",
      capture: "reported",
    },
    capNotes: {
      versions: "As indexed: a change the engine has not indexed yet is not shown as stale",
      metrics: "Read from its Prometheus /metrics",
      capture: "add_knowledge, after approval",
    },
    daily: [22, 31, 27, 35, 18, 12, 29, 33, 38, 26, 30, 14, 19, 36],
    evals: { cases: 18, precision: "0.92", pass: 16, last: "today 06:00" },
    captureQueue: 2,
  },
  "akashic-lab": {
    name: "akashic-lab",
    adapter: "akashic",
    adapterNote: "Akashic's own adapter, second instance",
    personal: false,
    state: ["Engine", "reachable"],
    flags: [],
    kind: "documents and structure",
    basis: "As indexed",
    versionCell: "the indexed commit",
    latency: "240 ms",
    p95: "910 ms",
    lastSearch: "Answered, 14:18 (2 min ago)",
    citations7d: 17,
    share: 6,
    stale: 0,
    gone: 0,
    timeouts: 1,
    runsOn: null,
    caps: {
      search: "reported",
      fetch: "reported",
      versions: "partial",
      corpus: "reported",
      freshness: "reported",
      reload: "reported",
      metrics: "not-reported",
      capture: "not-reported",
    },
    capNotes: {},
    daily: [1, 0, 2, 3, 1, 0, 2, 1, 4, 2, 3, 1, 2, 4],
    evals: null,
    captureQueue: 0,
  },
  "open-brain": {
    name: "open-brain",
    adapter: "source-mcp",
    adapterNote: "Generic MCP search and fetch",
    personal: true,
    state: ["Engine", "reachable"],
    flags: [],
    kind: "documents",
    basis: "Exact",
    versionCell: "updated_at",
    latency: "410 ms",
    p95: "1.9 s",
    lastSearch: "Answered, 14:18 (2 min ago)",
    citations7d: 38,
    share: 19,
    stale: 2,
    gone: 0,
    timeouts: 3,
    runsOn: null,
    caps: {
      search: "reported",
      fetch: "reported",
      versions: "reported",
      corpus: "not-reported",
      freshness: "not-reported",
      reload: "not-reported",
      metrics: "not-reported",
      capture: "not-reported",
    },
    capNotes: {
      versions: "From metadata.updated_at on each fetched document",
      corpus: "The search and fetch convention has no call that lists a corpus",
    },
    daily: [3, 5, 2, 6, 4, 0, 1, 7, 5, 3, 6, 2, 8, 9],
    evals: { cases: 3, precision: "1.00", pass: 3, last: "today 06:00" },
    captureQueue: 0,
  },
  "team-wiki": {
    name: "team-wiki",
    adapter: "source-mcp",
    adapterNote: "Generic MCP search and fetch",
    personal: false,
    state: ["Engine", "unreachable"],
    flags: [["Engine", "unreachable"]],
    kind: "documents",
    basis: "Unknown",
    versionCell: "content hash",
    latency: "no answer",
    p95: "no answer",
    lastSearch: "Failed, 14:18 (2 min ago): connection refused",
    since: "yesterday 22:41",
    sinceAgo: "15 h 39 min",
    failures: 46,
    lastOk: "yesterday 22:36",
    citations7d: 11,
    share: 4,
    stale: 0,
    gone: 0,
    timeouts: 46,
    runsOn: null,
    caps: {
      search: "unknown",
      fetch: "unknown",
      versions: "unknown",
      corpus: "not-reported",
      freshness: "not-reported",
      reload: "not-reported",
      metrics: "not-reported",
      capture: "not-reported",
    },
    capNotes: {
      search: "Last answered yesterday 22:36",
      versions: "Was a hash of the text: the server gives no updated_at",
    },
    daily: [2, 1, 3, 0, 2, 1, 0, 1, 2, 3, 1, 2, 1, 0],
    evals: null,
    captureQueue: 0,
  },
};
export const ORDER = ["akashic", "akashic-lab", "open-brain", "team-wiki"];
/** The three engines with a page in the mock-up. akashic-lab only shows that a second instance fits. */
export const DRAWN = ["akashic", "open-brain", "team-wiki"];

// ---- Akashic's corpus, as list_repos and the knowledge layer report it ------------------------------
export const REPOS = [
  {
    name: "infra",
    source: "pull, every 1 h",
    parsers: ["terraform", "ansible", "compose", "markdown"],
    commit: "3a9f2c1",
    synced: "38 min ago",
    entries: 412,
    state: "synced",
  },
  {
    name: "homelab-docs",
    source: "pull, every 24 h",
    parsers: ["markdown"],
    commit: "77b0e4d",
    synced: "5 h ago",
    entries: 188,
    state: "synced",
  },
  {
    name: "partner-app",
    source: "push",
    parsers: ["code", "markdown"],
    commit: "9c41d07",
    synced: "9 d ago",
    entries: 96,
    state: "behind",
    note: "No push for 9 days; the limit set for this repo is 7",
  },
];
export const KNOWLEDGE = [
  ["decision", 21],
  ["runbook", 17],
  ["lesson", 14],
  ["reference", 12],
];
export const DOCUMENTS = { count: 12, size: "84 MB", store: "on a volume (fs)" };

// ---- A search of one engine alone -------------------------------------------------------------------
export const HITS = {
  akashic: {
    q: "vm-example-03 disk",
    ms: 176,
    hits: [
      ["runbooks/disk-pressure.md", "Disk pressure on a VM", "infra @ 3a9f2c1", "0.91"],
      [
        "knowledge/lesson-0031",
        "Wiki logs filled vm-example-03 in March",
        "knowledge, updated 41 d ago",
        "0.84",
      ],
      ["stacks/wiki/compose.yaml", "compose_service wiki", "infra @ 3a9f2c1", "0.77"],
      ["services/wiki.md", "wiki: service page", "homelab-docs @ 77b0e4d", "0.61"],
    ],
  },
  "open-brain": {
    q: "spare disk",
    ms: 402,
    hits: [
      ["note-2f81", "Spare disk for pve-example-01", "updated 12 d ago", "1"],
      ["note-19c4", "Things to buy before the next rebuild", "updated 40 d ago", "2"],
      ["note-0a37", "Disk shelf wiring", "updated 96 d ago", "3"],
    ],
  },
};

// ---- What infra-plane's own answer records say about an engine ---------------------------------------
export const TOP_CITED = {
  akashic: [
    ["runbooks/restore-photos.md", "infra @ 3a9f2c1", 31, "supported"],
    ["services/wiki.md", "homelab-docs @ 77b0e4d", 24, "stale"],
    ["knowledge/decision-0012", "knowledge", 19, "supported"],
    ["stacks/media-server/compose.yaml", "infra @ 3a9f2c1", 14, "supported"],
  ],
  "open-brain": [
    ["note-2f81", "updated 12 d ago", 12, "supported"],
    ["note-4d20", "updated 3 d ago", 9, "stale"],
    ["note-19c4", "updated 40 d ago", 6, "supported"],
  ],
  "team-wiki": [
    ["page-118", "content hash 5e01", 6, "supported"],
    ["page-044", "content hash a9c2", 5, "supported"],
  ],
};
export const MISSES = {
  akashic: [
    [
      "Is wiki backed up nightly?",
      "No hit names wiki's backup: the note is filed under vm-example-03 (TASK-114)",
      "yesterday",
    ],
    ["Who approved the firewall change?", "No document; answered from the audit log", "3 d ago"],
  ],
  "open-brain": [
    ["Where is the UPS manual?", "Did not respond in time (3000 ms)", "today 09:12"],
    ["What did I decide about the NAS fans?", "No hit", "2 d ago"],
  ],
  "team-wiki": [["How do I reset the guest network?", "Not searched: unreachable", "today 11:05"]],
};

// ---- Settings: each value and where it comes from ---------------------------------------------------
export const SETTINGS = {
  akashic: [
    ["Adapter", "akashic", "adapter", false],
    ["Endpoint", "http://akashic.example.internal:8080/mcp", "env", true, "IP_AKASHIC_URL"],
    ["Token", "secret reference IP_AKASHIC_TOKEN", "env", true, "IP_AKASHIC_TOKEN_FILE", "secret"],
    [
      "Metrics endpoint",
      "http://akashic.example.internal:8080/metrics",
      "default",
      true,
      "derived from the endpoint",
    ],
    ["Personal", "No", "default", true],
    ["Results kept from one search", "10", "default", true],
    ["Own deadline for one call", "2500 ms", "app", true, "was 3000 ms, the server-wide deadline"],
  ],
  "open-brain": [
    ["Adapter", "source-mcp", "adapter", false],
    ["Name", "open-brain", "file", false, "IP_MCP_SOURCES_FILE, entry 1"],
    [
      "Endpoint",
      "https://brain.example.internal/mcp",
      "file",
      true,
      "IP_MCP_SOURCES_FILE, entry 1, url",
    ],
    [
      "Token",
      "secret reference IP_OPEN_BRAIN_TOKEN",
      "file",
      true,
      "tokenEnv; read from IP_OPEN_BRAIN_TOKEN_FILE",
      "secret",
    ],
    ["Kind", "document", "file", false, "the only kind today"],
    ["Personal", "Yes", "file", true, "a label only: every question still searches it"],
    ["Results kept from one search", "8", "app", true, "the file says 10"],
    ["Own deadline for one call", "3000 ms", "file", true, "timeoutMs"],
  ],
  "team-wiki": [
    ["Adapter", "source-mcp", "adapter", false],
    ["Name", "team-wiki", "file", false, "IP_MCP_SOURCES_FILE, entry 2"],
    [
      "Endpoint",
      "https://wiki-mcp.example.internal/mcp",
      "file",
      true,
      "IP_MCP_SOURCES_FILE, entry 2, url",
    ],
    [
      "Token",
      "secret reference IP_TEAM_WIKI_TOKEN",
      "file",
      true,
      "tokenEnv; read from IP_TEAM_WIKI_TOKEN_FILE",
      "secret",
    ],
    ["Kind", "document", "file", false, "the only kind today"],
    ["Personal", "No", "file", true],
    ["Results kept from one search", "10", "default", true],
    ["Own deadline for one call", "3000 ms", "default", true, "the server-wide deadline"],
  ],
};

// ---- Which engine documents which service (the matrix's Documented column) --------------------------
export const DOCUMENTED = {
  "media-server": [["akashic", 3, "service page, compose file, 1 decision"]],
  wiki: [
    ["akashic", 2, "service page (stale), 1 lesson"],
    ["open-brain", 1, "1 note"],
    ["team-wiki", 1, "1 page, last known yesterday"],
  ],
  monitoring: [["akashic", 4, "service page, 2 runbooks, compose file"]],
  photos: [
    ["akashic", 3, "service page, restore runbook, compose file"],
    ["open-brain", 2, "2 notes"],
  ],
  "reverse-proxy": [["akashic", 5, "service page, 3 runbooks, compose file"]],
  dns: [["akashic", 2, "service page, compose file"]],
  "home-automation": [],
  akashic: [["akashic", 6, "service page, 2 runbooks, 3 decisions"]],
};

// ---- Capture (TASK-53): items waiting to be written to an engine ------------------------------------
export const CAPTURE = [
  [
    "lesson",
    "Wiki logs need a cap: disk filled twice",
    "from the incident on vm-example-03",
    "waits for approval",
    "today 13:58",
  ],
  [
    "decision",
    "Restore proofs are due every 180 days",
    "from a conversation",
    "waits for approval",
    "yesterday",
  ],
  [
    "runbook",
    "Renew a certificate by hand",
    "from plan-0038",
    "written, knowledge/runbook-0018",
    "3 d ago",
  ],
];

// ---- The plan an action opens ------------------------------------------------------------------------
export const PLANS = {
  add: {
    id: "plan-0052",
    title: "Add context engine team-notes",
    what: "Adds one source-mcp engine in the in-app layer. The file stays as it is.",
    steps: [
      ["config.validate", '{"adapter":"source-mcp","name":"team-notes"}'],
      ["secret.resolve", '{"reference":"IP_TEAM_NOTES_TOKEN"}'],
      ["engine.verify", '{"query":"backup schedule","expect":"search and fetch answer"}'],
      ["config.layer.write", '{"layer":"in app","entry":"team-notes"}'],
      ["sources.reload", '{"restart":false}'],
    ],
    diff: {
      file: "context engines, in-app layer (over IP_MCP_SOURCES_FILE)",
      lines: [
        ["h", "@@ engines @@"],
        [" ", '  { "name": "open-brain", "adapter": "source-mcp", … }   file'],
        [" ", '  { "name": "team-wiki", "adapter": "source-mcp", … }    file'],
        ["+", '  { "name": "team-notes", "adapter": "source-mcp",'],
        ["+", '    "url": "https://notes.example.internal/mcp",'],
        ["+", '    "tokenEnv": "IP_TEAM_NOTES_TOKEN",'],
        ["+", '    "kind": "document", "personal": false,'],
        ["+", '    "maxResults": 8, "timeoutMs": 3000 }               in app'],
      ],
    },
  },
};
