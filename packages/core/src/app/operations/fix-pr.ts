// Agent-authored fix pull requests (spec 117, ADR-0073). `forge_open_fix_pr` opens a draft pull
// request that carries whole files for a config, docs or re-pin fix. Unlike the runbook change it
// is not operator-only: an agent (through its key) and an operator may both call it. The forge's
// review is the gate; this operation never merges and never marks a pull request ready.
//
// Guards, in order: the feature is configured; the repository is in the deployment list
// (IP_AGENT_PR_REPOS) and, for an agent, in its key's `prRepos`; no path is one an agent may never
// touch; no file holds a secret-shaped string; an agent key is under its daily cap.
import { createHash } from "node:crypto";
import { z } from "zod";
import { type Actor, type AuditEntry, actorKeyOf } from "../../domain/audit.js";
import { findSecret } from "../../domain/secret-scan.js";
import { CHANGE_FILES_MAX, forgeChangeFileSchema } from "../../ports/forge-change.js";
import { forgeRepoSchema } from "../../ports/forge-history.js";
import { fileDiffPayload } from "../text-diff.js";
import { defineOperation } from "./registry.js";
import { type OperationContext, OperationRefusal, type OperationServices } from "./types.js";

export const OPEN_FIX_PR_OPERATION_ID = "forge_open_fix_pr";

export const FIX_PR_KINDS = ["config", "docs", "repin"] as const;
export type FixPrKind = (typeof FIX_PR_KINDS)[number];

/** The window the daily cap counts over. */
export const FIX_PR_WINDOW_MS = 24 * 3_600_000;
export const FIX_PR_CONTEXT_IDS_MAX = 20;

const CALL_MS = 20_000;
const deadlineOf = (services: OperationServices): Date =>
  new Date(services.clock().getTime() + CALL_MS);

/**
 * Paths no caller may change (spec 117 D4): CI configuration and secret files. Matched on the
 * lower-cased path, at any depth. A constant, documented in docs/agent-fix-pull-requests.md.
 */
export const isForbiddenFixPath = (path: string): boolean => {
  const segments = path.toLowerCase().split("/");
  const last = segments[segments.length - 1] ?? "";
  return (
    segments.includes(".github") ||
    last === ".gitlab-ci.yml" ||
    last === ".gitleaksignore" ||
    last.startsWith(".env")
  );
};

const fixInput = z.object({
  repo: forgeRepoSchema.describe("The repository, `owner/name`, from the configured list."),
  base: z.string().trim().min(1).max(200).default("main").describe("The branch to change."),
  kind: z.enum(FIX_PR_KINDS).describe("config, docs, or repin (a pinned image or version)."),
  title: z.string().trim().min(1).max(120).describe("The pull request title."),
  rationale: z
    .string()
    .trim()
    .min(1)
    .max(8_000)
    .describe("Markdown: what is wrong, what the change does, and how you know."),
  files: z
    .array(forgeChangeFileSchema)
    .min(1)
    .max(CHANGE_FILES_MAX)
    .describe("Whole files: each path with its complete new content."),
  runId: z
    .string()
    .trim()
    .min(1)
    .max(400)
    .optional()
    .describe("The infra-plane agent run this fix came from."),
  contextIds: z
    .array(z.string().trim().min(1).max(200))
    .max(FIX_PR_CONTEXT_IDS_MAX)
    .optional()
    .describe("Opaque references the fix is about, for example `vm:101`."),
});
type FixInput = z.infer<typeof fixInput>;

const agentPrOf = (services: OperationServices) => {
  const cfg = services.agentPr;
  if (!cfg || cfg.repos.length === 0) {
    throw new OperationRefusal("agent pull requests are not configured", "unsupported");
  }
  return cfg;
};

/** The agent key behind the call, with its narrowing list; null for an operator. */
const keyOf = async (
  services: OperationServices,
  actor: Actor,
): Promise<{ id: string; name: string; prRepos: readonly string[] } | null> => {
  if (actor.kind !== "agent") return null;
  const key = (await services.agentKeys.list()).find((k) => k.id === actor.keyId);
  return key
    ? { id: key.id, name: key.name, prRepos: key.prRepos ?? [] }
    : { id: actor.keyId, name: actor.keyId, prRepos: [] };
};

/** Counts the key's settled pull requests in the window; returns the oldest time when at the cap. */
const capRefusal = async (
  services: OperationServices,
  actor: Actor,
  dailyMax: number,
): Promise<string | null> => {
  if (actor.kind !== "agent" || dailyMax <= 0) return null;
  const now = services.clock();
  const from = new Date(now.getTime() - FIX_PR_WINDOW_MS);
  const times: number[] = [];
  let cursor: string | undefined;
  do {
    const page = await services.store.query<AuditEntry>(
      "audit",
      {
        from,
        where: {
          tool: OPEN_FIX_PR_OPERATION_ID,
          actorKey: actorKeyOf(actor),
          outcome: "succeeded",
        },
      },
      cursor === undefined ? { limit: 100 } : { limit: 100, cursor },
    );
    for (const e of page.items) times.push(new Date(e.at).getTime());
    cursor = page.nextCursor ?? undefined;
  } while (cursor !== undefined && times.length < dailyMax);
  if (times.length < dailyMax) return null;
  // The window slides: the call that fills the cap frees a slot when its oldest counted entry ages out.
  const newestFirst = times.sort((a, b) => b - a).slice(0, dailyMax);
  const frees = (newestFirst[newestFirst.length - 1] ?? now.getTime()) + FIX_PR_WINDOW_MS;
  return new Date(frees).toISOString();
};

/** Every refusal that does not need the forge or the audit log. */
const checkRequest = async (
  { services, actor }: OperationContext,
  a: FixInput,
): Promise<{ key: Awaited<ReturnType<typeof keyOf>> }> => {
  const cfg = agentPrOf(services);
  if (actor.kind !== "agent" && actor.kind !== "operator") {
    throw new OperationRefusal("only an agent key or an operator can open a fix", "forbidden");
  }
  if (!cfg.repos.includes(a.repo)) {
    throw new OperationRefusal("that repository is not in the configured list", "forbidden");
  }
  const key = await keyOf(services, actor);
  if (key && key.prRepos.length > 0 && !key.prRepos.includes(a.repo)) {
    throw new OperationRefusal("that repository is not allowed for this agent key", "forbidden");
  }
  const seen = new Set<string>();
  for (const f of a.files) {
    if (isForbiddenFixPath(f.path)) {
      throw new OperationRefusal(
        `${f.path} is a path agent pull requests may not change`,
        "forbidden",
      );
    }
    if (seen.has(f.path)) {
      throw new OperationRefusal(`${f.path} is listed twice`, "bad-input");
    }
    seen.add(f.path);
  }
  for (const f of a.files) {
    const hit = findSecret(f.content);
    if (hit) {
      throw new OperationRefusal(
        `${f.path} line ${hit.line} looks like a secret (${hit.shape}); remove it and use a reference`,
        "invalid",
      );
    }
  }
  return { key };
};

const branchOf = (a: FixInput, actor: Actor): string =>
  `infra-plane/fix/${a.kind}-${createHash("sha256")
    .update(JSON.stringify([a.repo, a.base, a.files, actorKeyOf(actor)]))
    .digest("hex")
    .slice(0, 10)}`;

const bodyOf = (a: FixInput, who: string): string => {
  const lines = [a.rationale.trim(), "", "---", `Opened by: ${who}`];
  if (a.runId !== undefined) lines.push(`Agent run: ${a.runId} (/agents/runs/${a.runId})`);
  if (a.contextIds && a.contextIds.length > 0) lines.push(`Context: ${a.contextIds.join(", ")}`);
  lines.push("", "Draft. Review it here; nothing merges without you.");
  return lines.join("\n");
};

export const forgeOpenFixPr = defineOperation({
  id: OPEN_FIX_PR_OPERATION_ID,
  description:
    "Opens a draft pull request that proposes a config, docs or re-pin fix as whole files in a " +
    "configured repository. Always a draft: the review on the forge is the gate and nothing " +
    "merges without a person. Never touches .github/, CI files or .env files, and refuses file " +
    "content that looks like a secret. Capped per key per day.",
  input: fixInput,
  effect: "record",
  hints: { readOnly: false, destructive: false, idempotent: false },
  audit: {
    target: (a) => ({
      repo: a.repo,
      base: a.base,
      kind: a.kind,
      paths: a.files.map((f) => f.path),
      ...(a.runId === undefined ? {} : { runId: a.runId }),
      ...(a.contextIds === undefined ? {} : { contextIds: a.contextIds }),
    }),
    resultTarget: (r) => ({
      repo: r.repo,
      prNumber: r.number,
      prUrl: r.url,
      ...(typeof r.runId === "string" ? { runId: r.runId } : {}),
    }),
  },
  settledLink: (r) =>
    typeof r.url === "string" ? { href: r.url, label: `Pull request #${String(r.number)}` } : null,
  preview: async (ctx, a) => {
    const { services } = ctx;
    await checkRequest(ctx, a);
    const cfg = agentPrOf(services);
    const asOf = services.clock().toISOString();
    const merged = { lines: [] as unknown[], unchanged: 0 };
    let cut = false;
    let first: ReturnType<typeof fileDiffPayload>["payload"] | null = null;
    for (const f of a.files) {
      const before = await cfg.port.readFile(
        { repo: a.repo, ref: a.base, path: f.path },
        deadlineOf(services),
      );
      const d = fileDiffPayload({
        path: f.path,
        before,
        after: f.content,
        leftLabel: a.base,
        rightLabel: "proposed",
        asOf,
      });
      cut = cut || d.cut;
      first ??= d.payload;
      merged.lines.push(...d.payload.lines);
      merged.unchanged += d.payload.unchanged;
    }
    const base = first as NonNullable<typeof first>;
    const lines = merged.lines.slice(0, 400) as typeof base.lines;
    return {
      summary: `Open a draft pull request against ${a.repo} (${a.base}) that changes ${a.files.length} file${a.files.length === 1 ? "" : "s"}: ${a.title}`,
      reasonRequired: false,
      records: [{ kind: "pull-request", id: `${a.repo}#new`, label: a.title, state: "draft" }],
      diff: {
        ...base,
        left: { ...base.left, handle: a.files.map((f) => f.path).join(", ") },
        right: { ...base.right, handle: a.files.map((f) => f.path).join(", ") },
        lines,
        unchanged: merged.unchanged,
      },
      note:
        "A draft pull request is opened and the forge's review decides it. Undo is not offered: " +
        "to withdraw it, close the pull request on the forge." +
        (cut || merged.lines.length > lines.length
          ? " The diff is cut; the full files are in the pull request."
          : ""),
    };
  },
  run: async (ctx, a) => {
    const { services, actor } = ctx;
    const { key } = await checkRequest(ctx, a);
    const cfg = agentPrOf(services);
    const retryAt = await capRefusal(services, actor, cfg.dailyMax);
    if (retryAt !== null) {
      throw new OperationRefusal(
        `this agent key has opened ${cfg.dailyMax} pull requests in 24 hours; the next is allowed at ${retryAt}`,
        "rate-limited",
      );
    }
    const agent = key !== null;
    const opened = await cfg.port.openPullRequest(
      {
        repo: a.repo,
        base: a.base,
        branch: branchOf(a, actor),
        title: `${agent ? "[agent] " : ""}${a.title}`,
        body: bodyOf(a, key ? `agent key ${key.name}` : "operator"),
        files: a.files,
        draft: true,
      },
      deadlineOf(services),
    );
    return {
      repo: a.repo,
      kind: a.kind,
      title: a.title,
      number: opened.number,
      url: opened.url,
      ...(a.runId === undefined ? {} : { runId: a.runId }),
    };
  },
});
