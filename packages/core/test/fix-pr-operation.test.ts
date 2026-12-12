// Spec 117 (TASK-57): forge_open_fix_pr. SC1 to SC6: configured or unsupported, repo lists,
// forbidden paths, the secret guard, the daily cap, and the draft, title and body.
import { describe, expect, it } from "vitest";
import { createAgentKeyService } from "../src/app/agent-keys.js";
import { createAuditService } from "../src/app/audit-service.js";
import { isForbiddenFixPath, OPEN_FIX_PR_OPERATION_ID } from "../src/app/operations/fix-pr.js";
import { operationRegistry } from "../src/app/operations/index.js";
import { invokeOperation } from "../src/app/operations/invoke.js";
import type { OperationServices } from "../src/app/operations/types.js";
import type { Actor, AuditEntry } from "../src/domain/audit.js";
import { findSecret } from "../src/domain/secret-scan.js";
import { operator } from "./support/harness.js";
import { NOW } from "./support/inbox-fixtures.js";
import { createMiniStore } from "./support/mini-store.js";
import { createStubForge } from "./support/stub-knowledge.js";

const REPO = "demo/infra";
const input = (over: Record<string, unknown> = {}) => ({
  repo: REPO,
  kind: "config",
  title: "Pin the relay image",
  rationale: "The relay runs a floating tag.",
  files: [{ path: "stacks/relay/compose.yaml", content: "image: relay:1.2.3\n" }],
  ...over,
});

const setup = async (over: { configured?: boolean; dailyMax?: number; repos?: string[] } = {}) => {
  const store = createMiniStore();
  const clock = () => NOW;
  const forge = createStubForge({ [`${REPO}@main:stacks/relay/compose.yaml`]: "image: relay\n" });
  const agentKeys = createAgentKeyService(store, clock);
  const created = await agentKeys.create("relay-agent", "op-1", null, [], over.repos ?? []);
  const key: Actor = { kind: "agent", keyId: created.key.id };
  const services = {
    store,
    audit: createAuditService(store, clock),
    clock,
    agentKeys,
    ...(over.configured === false
      ? {}
      : { agentPr: { port: forge, repos: [REPO, "demo/other"], dailyMax: over.dailyMax ?? 10 } }),
  } as unknown as OperationServices;
  const call = (body: unknown, actor: Actor = key) =>
    invokeOperation(operationRegistry, OPEN_FIX_PR_OPERATION_ID, body, {
      services,
      actor,
      surface: "mcp",
    });
  return { call, forge, key, store, services };
};

const refused = (
  r: Awaited<ReturnType<ReturnType<typeof setup>>["call"]> extends never ? never : unknown,
) => r as { kind: string; code?: string; message?: string };

describe("registration", () => {
  it("is a record operation with a preview, not operator-only", () => {
    const op = operationRegistry.get(OPEN_FIX_PR_OPERATION_ID);
    expect(op?.effect).toBe("record");
    expect(op?.preview).toBeTypeOf("function");
  });
});

describe("SC1 configured or unsupported", () => {
  it("refuses unsupported when IP_AGENT_PR_REPOS is unset", async () => {
    const t = await setup({ configured: false });
    const r = refused(await t.call(input()));
    expect(r).toMatchObject({ kind: "refused", code: "unsupported" });
    expect(r.message).toContain("not configured");
  });

  it("opens a draft pull request for an agent key and returns its number and URL", async () => {
    const t = await setup();
    const r = await t.call(input({ runId: "run-1" }));
    expect(r).toMatchObject({ kind: "ok" });
    if (r.kind !== "ok") throw new Error("not ok");
    expect(r.value).toMatchObject({ repo: REPO, number: 1, runId: "run-1" });
    expect(String(r.value.url)).toContain("/pull/1");
  });
});

describe("SC2 repositories", () => {
  it("refuses a repository outside the deployment list", async () => {
    const t = await setup();
    expect(await t.call(input({ repo: "demo/elsewhere" }))).toMatchObject({
      kind: "refused",
      code: "forbidden",
    });
    expect(t.forge.opened).toHaveLength(0);
  });

  it("narrows to the key's prRepos, and an operator is held to the deployment list only", async () => {
    const t = await setup({ repos: [REPO] });
    expect(await t.call(input({ repo: "demo/other" }))).toMatchObject({
      kind: "refused",
      code: "forbidden",
    });
    expect(await t.call(input({ repo: "demo/other" }), operator)).toMatchObject({ kind: "ok" });
  });
});

describe("SC3 forbidden paths", () => {
  const paths = [
    ".github/workflows/ci.yml",
    ".gitlab-ci.yml",
    ".gitleaksignore",
    ".env",
    "stacks/relay/.env.production",
    "sub/.github/CODEOWNERS",
  ];
  it("recognises each path", () => {
    for (const p of paths) expect(isForbiddenFixPath(p), p).toBe(true);
    expect(isForbiddenFixPath("docs/environment.md")).toBe(false);
    expect(isForbiddenFixPath("stacks/relay/compose.yaml")).toBe(false);
  });

  it("refuses each for an agent and for an operator", async () => {
    const t = await setup();
    for (const p of paths) {
      for (const actor of [t.key, operator]) {
        const r = await t.call(input({ files: [{ path: p, content: "x: 1\n" }] }), actor);
        expect(r, p).toMatchObject({ kind: "refused", code: "forbidden" });
      }
    }
    expect(t.forge.opened).toHaveLength(0);
  });
});

describe("SC4 secret guard", () => {
  it("names the file and line and never the string", async () => {
    const t = await setup();
    const token = `ghp_${"a1B2c3D4e5".repeat(3)}`;
    const content = `name: relay\nenv:\n  GH: ${token}\n`;
    const r = await t.call(input({ files: [{ path: "stacks/relay/compose.yaml", content }] }));
    expect(r).toMatchObject({ kind: "refused", code: "invalid" });
    const text = JSON.stringify(r);
    expect(text).toContain("stacks/relay/compose.yaml");
    expect(text).toContain("line 3");
    expect(text).not.toContain(token);
    const audits = (await t.store.query<AuditEntry>("audit", {}, { limit: 50 })).items;
    expect(JSON.stringify(audits.map((a) => a.reason))).not.toContain(token);
  });

  it("finds each shape and leaves placeholders alone", () => {
    const hits = [
      `-----BEGIN ${"RSA "}PRIVATE KEY-----`,
      `key: AKIA${"ABCDEFGH12345678"}`,
      `password: ${"hunter2hunter2"}`,
      `token = "${"abcdef123456"}"`,
      `github_pat_${"A1".repeat(15)}`,
    ];
    for (const h of hits) expect(findSecret(`ok\n${h}\n`), h).toMatchObject({ line: 2 });
    for (const ok of [
      "password: $" + "{DB_PASSWORD}",
      "token: <your-token>",
      "image: relay:1.2.3",
    ]) {
      expect(findSecret(ok), ok).toBeNull();
    }
  });
});

describe("SC5 daily cap", () => {
  it("refuses the 11th call from one key with rate-limited, and does not cap an operator", async () => {
    const t = await setup();
    for (let i = 0; i < 10; i++) {
      const r = await t.call(input({ files: [{ path: `docs/n${i}.md`, content: `note ${i}\n` }] }));
      expect(r.kind, `call ${i + 1}`).toBe("ok");
    }
    const eleventh = await t.call(input({ files: [{ path: "docs/n11.md", content: "n\n" }] }));
    expect(eleventh).toMatchObject({ kind: "refused", code: "rate-limited" });
    expect(JSON.stringify(eleventh)).toContain(
      new Date(NOW.getTime() + 24 * 3_600_000).toISOString(),
    );
    expect(
      await t.call(input({ files: [{ path: "docs/op.md", content: "n\n" }] }), operator),
    ).toMatchObject({ kind: "ok" });
  });

  it("0 means no cap", async () => {
    const t = await setup({ dailyMax: 0 });
    for (let i = 0; i < 12; i++) {
      const r = await t.call(input({ files: [{ path: `docs/n${i}.md`, content: `n${i}\n` }] }));
      expect(r.kind).toBe("ok");
    }
  });
});

describe("SC6 draft, title and body", () => {
  it("is always a draft; the agent title is prefixed; the body carries the trailer and run link", async () => {
    const t = await setup();
    await t.call(input({ runId: "run-77", contextIds: ["vm:101"] }));
    await t.call(
      input({ title: "By a person", files: [{ path: "docs/a.md", content: "a\n" }] }),
      operator,
    );
    const [agentPr, operatorPr] = t.forge.opened;
    expect(agentPr?.draft).toBe(true);
    expect(agentPr?.title).toBe("[agent] Pin the relay image");
    expect(agentPr?.branch).toMatch(/^infra-plane\/fix\/config-[0-9a-f]{10}$/);
    expect(agentPr?.body).toContain("agent key relay-agent");
    expect(agentPr?.body).toContain("/agents/runs/run-77");
    expect(agentPr?.body).toContain("vm:101");
    expect(agentPr?.body).toContain("Draft. Review it here; nothing merges without you.");
    expect(operatorPr?.draft).toBe(true);
    expect(operatorPr?.title).toBe("By a person");
    expect(operatorPr?.body).toContain("Opened by: operator");
  });

  it("audits the target and the result target", async () => {
    const t = await setup();
    await t.call(input({ runId: "run-9" }));
    const entries = (await t.store.query<AuditEntry>("audit", {}, { limit: 20 })).items.sort(
      (a, b) => a.seq - b.seq,
    );
    expect(entries.map((e) => e.outcome)).toEqual(["allowed", "succeeded"]);
    expect(entries[0]?.target).toMatchObject({
      repo: REPO,
      base: "main",
      kind: "config",
      paths: ["stacks/relay/compose.yaml"],
      runId: "run-9",
    });
    expect(entries[1]?.target).toMatchObject({ repo: REPO, prNumber: 1, runId: "run-9" });
  });

  it("previews one merged diff for an operator and reads each file at base", async () => {
    const t = await setup();
    const op = operationRegistry.get(OPEN_FIX_PR_OPERATION_ID);
    const p = await op?.preview?.(
      { services: t.services, actor: operator },
      op.input.parse(
        input({ files: [{ path: "stacks/relay/compose.yaml", content: "image: relay:1.2.3\n" }] }),
      ) as never,
    );
    expect(p?.records[0]?.state).toBe("draft");
    expect(p?.diff?.lines.map((l) => l.text)).toEqual(["- image: relay", "+ image: relay:1.2.3"]);
    expect(t.forge.opened).toHaveLength(0);
  });
});
