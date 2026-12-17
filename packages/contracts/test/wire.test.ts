import { describe, expect, it } from "vitest";
import {
  ABSTAIN_REASONS,
  ANSWER_STATES,
  actorSchema,
  agentKeyListSchema,
  auditEntrySchema,
  backupStateSchema,
  conversationViewSchema,
  createdAgentKeySchema,
  entityKeySchema,
  formatStreamError,
  freshnessResponseSchema,
  inventorySchema,
  LEVEL3_REASONS,
  LEVEL3_STATES,
  LEVEL3_VERDICTS,
  PLAN_ACTIONS,
  PLAN_STATUSES,
  PROVENANCE_VALUES,
  parseStreamError,
  planChangeRequestSchema,
  planDetailSchema,
  planSchema,
  qaDataPartSchemas,
  qaMessageMetadataSchema,
  qaStreamChunkSchema,
  recordProofRequestSchema,
  restoreProofSchema,
  sentenceViewSchema,
  snapshotListSchema,
  subjectDetailSchema,
  subjectKeySchema,
  TIMELINE_KINDS,
  timelineEventSchema,
  timelineKindSchema,
  timelinePageSchema,
  timelineQuerySchema,
  verifyResultSchema,
  vmBackupParamsSchema,
} from "../src/index.js";

const citation = {
  handle: "S1",
  source: "docs",
  title: "Restore runbook",
  snippet: "Restores take ten minutes.",
  ref: { locator: "runbook", version: "v1", url: "https://docs.example.internal/runbook" },
  updatedAt: "2026-12-10T10:00:00.000Z",
  kind: "document",
  level1: "pass",
  level2: "pass",
  level3: "checking",
  level3Reason: null,
};
const sentence = {
  index: 0,
  text: "Restores take ten minutes [S1].",
  citations: [citation],
  uncited: false,
  heading: false,
  provenance: "documented",
};

// One recorded example per chunk of the answer stream (spec 028, ADR-0018).
const CHUNKS = [
  { type: "start", messageId: "a1", messageMetadata: { conversationId: "c1", turn: 1 } },
  { type: "data-sources", id: "sources", data: { searched: ["docs"], timedOut: [], failed: [] } },
  { type: "data-sentence", id: "s0", data: sentence },
  {
    type: "data-abstain",
    id: "abstain",
    data: { reason: "no-support", searched: ["docs"], retract: true },
  },
  { type: "error", errorText: "model-unavailable: The model is unavailable." },
  { type: "finish", messageMetadata: { cutOff: false } },
];

describe("the enums", () => {
  it("carry the values the stream and the records use", () => {
    expect(ABSTAIN_REASONS).toEqual([
      "no-hits",
      "no-support",
      "all-citations-failed",
      "uncited",
      "sources-down",
      "guard-held-message",
      "guard-held-answer",
    ]);
    expect(LEVEL3_VERDICTS).toEqual(["checking", "supported", "unsupported", "not-verified"]);
    expect(LEVEL3_REASONS).toHaveLength(6);
    expect(LEVEL3_STATES).toEqual(["pending", "running", "finished", "deadline"]);
    expect(ANSWER_STATES).toHaveLength(5);
    expect(PLAN_STATUSES).toHaveLength(7);
    expect(PLAN_ACTIONS).toHaveLength(26);
    expect(PLAN_ACTIONS).toContain("host.patch");
    expect(PLAN_ACTIONS).toContain("vm.disk.grow");
    expect(PLAN_ACTIONS).toContain("storage.remount");
    expect(PLAN_ACTIONS).toContain("snapshot.delete");
    expect(PLAN_ACTIONS).toContain("vm.backup");
  });
});

describe("stream chunks", () => {
  it.each(CHUNKS)("accepts a recorded $type chunk", (chunk) => {
    expect(qaStreamChunkSchema.safeParse(chunk).success).toBe(true);
  });

  const malformed: [string, unknown][] = [
    ["unknown chunk type", { type: "bogus" }],
    ["a text chunk, which this stream never sends", { type: "text-delta", id: "t", delta: "x" }],
    ["start without its message id", { type: "start", messageMetadata: { turn: 1 } }],
    [
      "sources with a non-list",
      { type: "data-sources", id: "sources", data: { searched: "docs", timedOut: [], failed: [] } },
    ],
    [
      "sentence with a bad citation",
      { type: "data-sentence", id: "s0", data: { ...sentence, citations: [{ handle: "S1" }] } },
    ],
    [
      "abstain with an unknown reason",
      {
        type: "data-abstain",
        id: "abstain",
        data: { reason: "because", searched: [], retract: false },
      },
    ],
    ["error without its text", { type: "error" }],
    [
      "start without its conversation id",
      { type: "start", messageId: "a1", messageMetadata: { turn: 1 } },
    ],
    ["finish without cutOff", { type: "finish", messageMetadata: {} }],
    ["finish with a mistyped cutOff", { type: "finish", messageMetadata: { cutOff: "no" } }],
  ];
  it.each(malformed)("rejects %s", (_name, chunk) => {
    expect(qaStreamChunkSchema.safeParse(chunk).success).toBe(false);
  });

  it("accepts metadata with any subset of its fields", () => {
    expect(qaMessageMetadataSchema.safeParse({}).success).toBe(true);
    expect(qaMessageMetadataSchema.safeParse({ cutOff: true }).success).toBe(true);
    expect(qaMessageMetadataSchema.safeParse({ turn: "1" }).success).toBe(false);
  });

  it("describes each data part with a schema", () => {
    expect(Object.keys(qaDataPartSchemas).sort()).toEqual([
      "abstain",
      "confirmation",
      "display",
      "guard",
      "sentence",
      "sources",
      "tool",
      "ui-intent",
    ]);
  });
});

describe("stream error text", () => {
  it("round-trips a registry code and its message", () => {
    for (const code of ["model-unavailable", "internal"] as const) {
      const text = formatStreamError(code, "Something: with a colon.");
      expect(text).toBe(`${code}: Something: with a colon.`);
      expect(parseStreamError(text)).toEqual({ code, message: "Something: with a colon." });
    }
  });

  it("reads a code outside the registry, or no code, as internal", () => {
    expect(parseStreamError("forbidden: no")).toEqual({
      code: "internal",
      message: "forbidden: no",
    });
    expect(parseStreamError("plain")).toEqual({ code: "internal", message: "plain" });
  });
});

const operator = { kind: "operator", subject: "sub-1", issuer: "https://idp.example.internal" };

const plan = {
  id: "urn:infra-plane:plan:1",
  version: 1,
  createdAt: "2026-12-10T10:00:00.000Z",
  action: "vm.start",
  target: { adapter: "fake", node: "node-a", vmid: 9004, name: "vm-a" },
  vmid: 9004,
  params: {},
  requestedBy: operator,
  fingerprint: {
    status: "stopped",
    node: "node-a",
    name: "vm-a",
    lock: null,
    configDigest: null,
    targetCounter: 0,
    snapshotPresent: null,
  },
  steps: [
    {
      index: 0,
      kind: "vm.start",
      params: {},
      status: "pending",
      taskRef: null,
      startedAt: null,
      endedAt: null,
      message: null,
    },
  ],
  destructive: false,
  expectedResult: "The VM will be running.",
  status: "pending",
  expiresAt: "2026-12-10T11:00:00.000Z",
  updatedAt: "2026-12-10T10:00:00.000Z",
  approvalId: null,
  outcome: null,
  outcomeMessage: null,
};
const auditEntry = {
  id: "urn:infra-plane:audit:1",
  version: 1,
  createdAt: "2026-12-10T10:00:00.000Z",
  seq: 0,
  at: "2026-12-10T10:00:00.000Z",
  actor: operator,
  surface: "ui",
  tool: "plan_change",
  target: { vmid: 9004 },
  args: { action: "vm.start" },
  planId: "urn:infra-plane:plan:1",
  outcome: "succeeded",
  reason: null,
  prevHash: "0".repeat(64),
  hash: "1".repeat(64),
};

describe("response bodies", () => {
  it("accept a recorded example", () => {
    expect(actorSchema.safeParse({ kind: "agent", keyId: "k1" }).success).toBe(true);
    expect(planSchema.safeParse(plan).success).toBe(true);
    expect(
      planDetailSchema.safeParse({ ...plan, approval: null, trail: [auditEntry] }).success,
    ).toBe(true);
    expect(
      auditEntrySchema.safeParse({ ...auditEntry, actorKey: "agent:k1", vmid: null }).success,
    ).toBe(true);
    expect(
      verifyResultSchema.safeParse({ intact: false, firstBrokenSeq: 3, reason: "hash" }).success,
    ).toBe(true);
    expect(
      inventorySchema.safeParse({
        nodes: [{ id: "n1", name: "node-a", status: "online" }],
        vms: [
          {
            node: "node-a",
            vmid: 1,
            name: "vm",
            status: "running",
            lock: null,
            cpu: { used: 0.1, count: 2 },
            memory: { used: 1, max: 2 },
            disk: { used: null, max: 3 },
            uptimeSec: 5,
            observedAt: "2026-12-10T10:00:00.000Z",
          },
        ],
        confirmedAt: null,
        stale: true,
      }).success,
    ).toBe(true);
    expect(
      snapshotListSchema.safeParse({
        vm: { vmid: 1, node: "n", name: "v" },
        snapshots: [
          {
            name: "s",
            takenAt: "2026-12-10T10:00:00.000Z",
            description: "",
            includesMemory: false,
            parent: null,
            safety: false,
            planId: null,
            pastKeepRule: false,
          },
        ],
      }).success,
    ).toBe(true);
    const key = {
      id: "k1",
      name: "ci",
      prefix: "ipk_ab",
      createdAt: "2026-12-10T10:00:00.000Z",
      lastUsedAt: null,
      revokedAt: null,
    };
    expect(agentKeyListSchema.safeParse({ keys: [key] }).success).toBe(true);
    expect(createdAgentKeySchema.safeParse({ key, secret: "ipk_secret" }).success).toBe(true);
    expect(
      freshnessResponseSchema.safeParse([
        {
          handle: "S1",
          source: "docs",
          state: "stale",
          cited: "v1",
          current: { known: true, version: "v2" },
          versionBasis: "exact",
        },
        {
          handle: "S2",
          source: "docs",
          state: "unknown",
          cited: "v1",
          current: { known: false, reason: "gone" },
          versionBasis: null,
        },
      ]).success,
    ).toBe(true);
    expect(
      conversationViewSchema.safeParse({
        conversationId: "c1",
        actor: operator,
        started: "t",
        lastTurnAt: "t",
        turnCount: 1,
        firstQuestion: "q",
        running: false,
        turns: [
          {
            answerId: "a1",
            conversationId: "c1",
            turn: 1,
            actor: operator,
            asked: "t",
            question: "q",
            state: "answered",
            sources: { searched: ["docs"], timedOut: [], failed: [] },
            sentences: [sentence],
            retracted: false,
            abstain: null,
            level3: "finished",
            finishedAt: "t",
            cutOff: false,
          },
        ],
      }).success,
    ).toBe(true);
  });

  it("reject a malformed body", () => {
    expect(planSchema.safeParse({ ...plan, status: "sleeping" }).success).toBe(false);
    expect(planSchema.safeParse({ ...plan, requestedBy: { kind: "operator" } }).success).toBe(
      false,
    );
    expect(auditEntrySchema.safeParse({ ...auditEntry, outcome: "maybe" }).success).toBe(false);
    expect(verifyResultSchema.safeParse({ intact: false }).success).toBe(false);
    expect(agentKeyListSchema.safeParse({ keys: [{ id: "k1" }] }).success).toBe(false);
  });
});

// ---- Backups (spec 030) -----------------------------------------------------------------------

const backup = {
  id: "backup-db-1",
  sourceName: "archive",
  subject: "service:db",
  at: "2026-12-09T03:00:00.000Z",
  outcome: "ok",
  sizeBytes: 1024,
  verification: { state: "verified", reason: null, checkedAt: "2026-12-10T10:00:00.000Z" },
};
const proof = {
  id: "urn:infra-plane:restore-proof:01ABC",
  version: 1,
  createdAt: "2026-12-10T10:00:00.000Z",
  subject: "service:db",
  backupSourceName: "archive",
  backupId: "backup-db-1",
  backupAt: "2026-12-09T03:00:00.000Z",
  performedAt: "2026-12-10T09:00:00.000Z",
  restoredTo: "scratch host",
  checks: "row counts match",
  outcome: "passed",
  evidence: "log excerpt",
  author: { kind: "operator", actor: "operator" },
};
const subject = {
  key: "service:db",
  kind: "service",
  name: "db",
  intervalHours: 24,
  graceRatio: 1.5,
  notBackedUp: null,
  origin: "declared",
};
const subjectState = {
  subject,
  newest: backup,
  recent: [backup],
  sizeTrend: [1024],
  proof: { newestPassed: proof, newest: proof, ageDays: 0 },
  flags: ["unproven"],
  stale: false,
};

describe("the backup wire schemas", () => {
  it("round-trip the state, the subject detail and a proof", () => {
    const state = {
      sources: [
        {
          name: "archive",
          kind: "archive",
          reachable: true,
          lastReadAt: "2026-12-10T10:00:00.000Z",
          error: null,
        },
      ],
      subjects: [subjectState],
      readAt: "2026-12-10T10:00:00.000Z",
    };
    expect(backupStateSchema.parse(state)).toEqual(state);
    const detail = { subject, state: subjectState, recent: [backup], proofs: [proof] };
    expect(subjectDetailSchema.parse(detail)).toEqual(detail);
    expect(restoreProofSchema.parse(proof)).toEqual(proof);
  });

  it("accept both subject key shapes and refuse the rest", () => {
    expect(subjectKeySchema.safeParse("vm:100").success).toBe(true);
    expect(subjectKeySchema.safeParse("service:db").success).toBe(true);
    expect(subjectKeySchema.safeParse("vm:db").success).toBe(false);
    expect(subjectKeySchema.safeParse("db").success).toBe(false);
  });

  it("refuse a proof with an over-long text field or a bad outcome", () => {
    const body = {
      backupSourceName: "archive",
      backupId: "backup-db-1",
      performedAt: "2026-12-10T09:00:00.000Z",
      restoredTo: "scratch host",
      checks: "row counts match",
      outcome: "passed",
      evidence: "log excerpt",
    };
    expect(recordProofRequestSchema.safeParse(body).success).toBe(true);
    expect(
      recordProofRequestSchema.safeParse({ ...body, restoredTo: "x".repeat(201) }).success,
    ).toBe(false);
    expect(recordProofRequestSchema.safeParse({ ...body, outcome: "maybe" }).success).toBe(false);
  });

  it("accept the vm.backup action and its params", () => {
    expect(planChangeRequestSchema.safeParse({ action: "vm.backup", vmid: 100 }).success).toBe(
      true,
    );
    expect(vmBackupParamsSchema.safeParse({ storage: "backups", mode: "snapshot" }).success).toBe(
      true,
    );
    expect(vmBackupParamsSchema.safeParse({ mode: "stop" }).success).toBe(false);
    for (const compress of ["zstd", "gzip", "lzo", "none"]) {
      expect(vmBackupParamsSchema.safeParse({ compress }).success).toBe(true);
    }
    expect(vmBackupParamsSchema.safeParse({ compress: "bzip2" }).success).toBe(false);
  });
});

describe("plan change request for workload actions (spec 044, D4/D14)", () => {
  it("accepts host and workloadId for workload actions and refuses a vmid there", () => {
    const ok = planChangeRequestSchema.safeParse({
      action: "workload.restart",
      host: "docker-example-01",
      workloadId: "demo-shop-web",
    });
    expect(ok.success).toBe(true);
    expect(
      planChangeRequestSchema.safeParse({
        action: "workload.stop",
        host: "h",
        workloadId: "w",
        vmid: 9001,
      }).success,
    ).toBe(false);
  });

  it("requires host and workloadId for workload actions, and vmid for VM actions", () => {
    expect(planChangeRequestSchema.safeParse({ action: "workload.stop", host: "h" }).success).toBe(
      false,
    );
    expect(planChangeRequestSchema.safeParse({ action: "vm.start" }).success).toBe(false);
    expect(
      planChangeRequestSchema.safeParse({ action: "vm.start", vmid: 9001, host: "h" }).success,
    ).toBe(false);
    expect(planChangeRequestSchema.safeParse({ action: "vm.start", vmid: 9001 }).success).toBe(
      true,
    );
  });
});

describe("timeline schemas", () => {
  const event = {
    id: "audit:7c1d",
    at: "2026-12-10T10:00:00.000Z",
    kind: "plan.proposed",
    actor: { kind: "agent", keyId: "key-example-01" },
    via: "assistant",
    summary: "Proposed reboot of vm-example-01",
    entity: "vm:101",
    outcome: null,
    link: "/plans/plan-1",
    source: "audit",
  };

  it("round-trip an event and a page through JSON", () => {
    const page = { events: [event], nextCursor: "abc", unreachable: ["archive"] };
    const wire = JSON.parse(JSON.stringify(page));
    expect(timelinePageSchema.parse(wire)).toEqual(page);
    expect(timelineEventSchema.parse(JSON.parse(JSON.stringify(event)))).toEqual(event);
  });

  it("accept every kind and refuse an unknown one", () => {
    for (const kind of TIMELINE_KINDS) {
      expect(timelineKindSchema.safeParse(kind).success).toBe(true);
    }
    expect(timelineKindSchema.safeParse("deploy").success).toBe(false);
    expect(timelineEventSchema.safeParse({ ...event, kind: "deploy" }).success).toBe(false);
  });

  it("check the entity key grammar", () => {
    for (const ok of ["vm:101", "node:node-a", "service:db"]) {
      expect(entityKeySchema.safeParse(ok).success).toBe(true);
    }
    for (const bad of ["vm:0", "vm:abc", "vm:", "node:", "host:x", "101"]) {
      expect(entityKeySchema.safeParse(bad).success).toBe(false);
    }
    expect(timelineEventSchema.safeParse({ ...event, entity: null }).success).toBe(true);
  });

  it("allow only the assistant as via, and cap the summary", () => {
    expect(timelineEventSchema.safeParse({ ...event, via: null }).success).toBe(true);
    expect(timelineEventSchema.safeParse({ ...event, via: "bot" }).success).toBe(false);
    expect(timelineEventSchema.safeParse({ ...event, summary: "x".repeat(161) }).success).toBe(
      false,
    );
  });

  it("take string query values, with kind once or repeated", () => {
    expect(
      timelineQuerySchema.safeParse({ kind: "backup.run,plan.proposed", limit: "20" }).success,
    ).toBe(true);
    expect(timelineQuerySchema.safeParse({ kind: ["backup.run", "plan.proposed"] }).success).toBe(
      true,
    );
    expect(timelineQuerySchema.safeParse({ limit: 20 }).success).toBe(false);
  });
});

describe("tool steps (spec 038)", () => {
  const step = {
    callId: "call-1-1",
    operation: "get_vm",
    arguments: { vmid: 100 },
    state: "succeeded" as const,
    durationMs: 12,
    summary: "1 vm",
    handle: "S3",
  };
  it("accepts a data-tool chunk and a running step", () => {
    expect(
      qaStreamChunkSchema.safeParse({ type: "data-tool", id: "call-1-1", data: step }).success,
    ).toBe(true);
    const running = { ...step, state: "running", durationMs: null, summary: null, handle: null };
    expect(
      qaStreamChunkSchema.safeParse({ type: "data-tool", id: "call-1-1", data: running }).success,
    ).toBe(true);
  });
  it("rejects an unknown state and a missing call id", () => {
    expect(
      qaStreamChunkSchema.safeParse({ type: "data-tool", id: "x", data: { ...step, state: "ok" } })
        .success,
    ).toBe(false);
    const { callId: _c, ...noId } = step;
    expect(qaStreamChunkSchema.safeParse({ type: "data-tool", id: "x", data: noId }).success).toBe(
      false,
    );
  });
});

describe("sentence provenance (spec 069)", () => {
  it("lists the three provenance values", () => {
    expect([...PROVENANCE_VALUES]).toEqual(["documented", "observed", "inferred"]);
  });

  it("accepts a sentence with provenance and a disagreement", () => {
    expect(sentenceViewSchema.safeParse(sentence).success).toBe(true);
    const withDisagreement = {
      ...sentence,
      provenance: "observed",
      disagreement: { a: "S2", b: "S5", live: "S5" },
    };
    expect(sentenceViewSchema.parse(withDisagreement).disagreement).toEqual({
      a: "S2",
      b: "S5",
      live: "S5",
    });
    expect(
      sentenceViewSchema.safeParse({
        ...sentence,
        disagreement: { a: "S2", b: "S5", live: null },
      }).success,
    ).toBe(true);
  });

  it("allows null provenance and rejects an unknown value or a missing field", () => {
    expect(sentenceViewSchema.safeParse({ ...sentence, provenance: null }).success).toBe(true);
    expect(sentenceViewSchema.safeParse({ ...sentence, provenance: "guessed" }).success).toBe(
      false,
    );
    const { provenance: _omitted, ...without } = sentence;
    expect(sentenceViewSchema.safeParse(without).success).toBe(false);
  });
});
