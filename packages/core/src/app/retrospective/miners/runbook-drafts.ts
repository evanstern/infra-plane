// The runbook-drafts miner (spec 183). When an operator runs the same sequence of operations by
// hand in several sessions, the weekly retrospective proposes a draft runbook with that sequence
// as cells. Only operator-initiated, succeeded operations count (no agent or schedule actors).
// The markdown is built by code in the ADR-0074 cell syntax; an argument value that looks like a
// secret never reaches the facts or the draft. Accepting opens the Runbook change capture
// prefilled; this miner never opens anything.
import type { AuditEntry } from "../../../domain/audit.js";
import { actorKeyOf } from "../../../domain/audit.js";
import { redactSecrets } from "../../../domain/redact.js";
import type { EvidenceRef, Finding, MinerContext, RetrospectiveMiner } from "../types.js";
import {
  buildSessions,
  coveredBy,
  findRepeatedSequences,
  type SessionRow,
} from "./runbook-sequences.js";
import { anyTainted, refOf } from "./turns.js";

export const RUNBOOK_DRAFTS_ID = "runbook-drafts";

const EVIDENCE_MAX = 20;
const EVIDENCE_OCCURRENCES = 3;
const TARGETS_MAX = 10;
const EXAMPLES_MAX = 20;
const VALUE_MAX = 80;

const SECRET_KEY = /pass|secret|token|key|auth|cookie|credential|private|bearer|cert/i;
const NAME_OK = /^[A-Za-z_][A-Za-z0-9_-]*$/;
/** Names the runbook run fills itself (ADR-0074), so they need no declaration. */
const BUILTIN = new Set(["entity", "vmid"]);

/** True when an argument's name or value looks like a secret; such a value is never carried over. */
export const looksSecret = (name: string, value: unknown): boolean => {
  if (SECRET_KEY.test(name)) return true;
  if (typeof value !== "string") return false;
  if (redactSecrets(value) !== value) return true;
  if (/^[A-Za-z0-9+/_=-]{24,}$/.test(value) && /[0-9]/.test(value) && /[A-Za-z]/.test(value)) {
    return true;
  }
  return /-----BEGIN|^[a-z]+:\/\/[^/\s]*:[^/\s@]*@/i.test(value);
};

const isObject = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);

const targetKindOf = (r: AuditEntry): "vm" | "stack" | "host" | "none" => {
  const vmid = r.vmid ?? r.target?.vmid;
  if (typeof vmid === "number" && vmid > 0) return "vm";
  if (typeof r.target?.host === "string")
    return typeof r.target.stack === "string" ? "stack" : "host";
  return "none";
};

const targetOf = (r: AuditEntry): string | null => {
  const vmid = r.vmid ?? r.target?.vmid;
  if (typeof vmid === "number" && vmid > 0) return `vm:${vmid}`;
  const host = r.target?.host;
  if (typeof host !== "string" || host === "") return null;
  const stack = r.target?.stack;
  return typeof stack === "string" && stack !== "" ? `stack:${host}/${stack}` : `host:${host}`;
};

const shapeOf = (r: AuditEntry): string =>
  `${isObject(r.args) ? Object.keys(r.args).sort().join(",") : ""};${targetKindOf(r)}`;

const oneLine = (v: string): string => v.replace(/\s+/g, " ").trim().slice(0, VALUE_MAX);

/** One step of a draft: the operation and the arguments of its latest occurrence. */
export interface DraftStep {
  readonly op: string;
  readonly args: Readonly<Record<string, unknown>>;
}

const titleOf = (ops: readonly string[]): string => `Runbook: ${ops.join(" then ")}`.slice(0, 200);

const slugOf = (ops: readonly string[], key: string): string =>
  `${ops
    .join("-")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 50)}-${key.slice(0, 6)}`;

/**
 * The runbook text for a sequence (ADR-0074): a title, a purpose line for the operator to write, a
 * params block for the example values to fill, and one `infra-plane` cell per operation. A value
 * that looks like a secret is left as a parameter with no example; a nested value is left out.
 */
export const buildRunbookMarkdown = (title: string, steps: readonly DraftStep[]): string => {
  const params = new Map<string, { description: string; example: string | null }>();
  const cells: string[] = [];
  for (const [i, step] of steps.entries()) {
    const lines: string[] = [];
    const skipped: string[] = [];
    for (const name of Object.keys(step.args).sort()) {
      const value = step.args[name];
      if (!NAME_OK.test(name)) continue;
      const scalar =
        typeof value === "string" || typeof value === "number" || typeof value === "boolean";
      if (!scalar) {
        skipped.push(name);
        continue;
      }
      if (BUILTIN.has(name) && !looksSecret(name, value)) {
        lines.push(`${name}: "{{${name}}}"`);
        continue;
      }
      const secret = looksSecret(name, value);
      const example = secret ? null : oneLine(String(value));
      let param = name;
      for (let n = 2; ; n++) {
        const seen = params.get(param);
        if (seen === undefined || seen.example === example) break;
        param = `${name}_${n}`;
      }
      if (!params.has(param)) {
        params.set(param, {
          description:
            example === null
              ? `The ${name} for ${step.op}; fill it in (the value is never carried over)`
              : `The ${name} for ${step.op}; example from a recent run: ${example}`,
          example,
        });
      }
      lines.push(`${name}: "{{${param}}}"`);
    }
    if (skipped.length > 0)
      lines.push(`# not carried over, fill in if needed: ${skipped.join(", ")}`);
    cells.push(
      [
        `## Step ${i + 1}: ${step.op}`,
        "",
        `\`\`\`infra-plane tool=${step.op} title="Step ${i + 1}"`,
        ...lines,
        "```",
      ].join("\n"),
    );
  }
  const out: string[] = [
    `# ${title}`,
    "",
    "_Purpose: write one line here saying when to run this runbook._",
    "",
  ];
  if (params.size > 0) {
    out.push("```infra-plane-params");
    for (const [name, p] of params) {
      out.push(`${name}:`, `  description: ${JSON.stringify(p.description)}`);
    }
    out.push("```", "");
  }
  out.push(cells.join("\n\n"), "");
  return out.join("\n");
};

export const runbookDraftsMiner: RetrospectiveMiner = {
  id: RUNBOOK_DRAFTS_ID,
  describe:
    "Proposes a draft runbook when an operator repeats the same sequence of operations in several sessions; accepting opens the Runbook change review prefilled.",

  async mine(window, ctx: MinerContext): Promise<readonly Finding[]> {
    const rowOf = new Map<number, AuditEntry>();
    const rows: SessionRow[] = [];
    for (const r of window.rows) {
      if (r.actor.kind !== "operator" || r.outcome !== "succeeded") continue;
      if (r.kind !== "read" && r.kind !== "change") continue;
      if (r.tool.includes(".") || r.tool === "apply_change") continue;
      if (ctx.cellTool && !ctx.cellTool(r.tool)) continue;
      rowOf.set(r.seq, r);
      rows.push({
        seq: r.seq,
        atMs: r.at.getTime(),
        actor: actorKeyOf(r.actor),
        op: r.tool,
        shape: shapeOf(r),
        change: r.kind === "change",
      });
    }
    const sessions = buildSessions(rows, ctx.runbookGapMin ?? 30);
    const found = findRepeatedSequences(sessions, {
      minLen: ctx.runbookMinLen ?? 3,
      minCount: ctx.runbookMinCount ?? 3,
    });
    if (found.length === 0) return [];
    const existing = (await ctx.runbookCellTools?.()) ?? [];

    const out: Finding[] = [];
    for (const seq of found) {
      if (coveredBy(seq.ops, existing)) continue;
      const len = seq.ops.length;
      const occ = seq.occurrences
        .map((o) => (sessions[o.session] as readonly SessionRow[]).slice(o.start, o.start + len))
        .sort((a, b) => (b[len - 1]?.seq ?? 0) - (a[len - 1]?.seq ?? 0));
      const latest = occ[0] as readonly SessionRow[];
      const evRows = occ
        .slice(0, EVIDENCE_OCCURRENCES)
        .flatMap((o) => o.map((r) => r.seq))
        .sort((a, b) => b - a)
        .slice(0, EVIDENCE_MAX);
      const evidence: EvidenceRef[] = evRows.map((seqNo) => refOf(rowOf.get(seqNo) as AuditEntry));
      const turnIds = [
        ...new Set(
          evRows.flatMap((n) => {
            const t = (rowOf.get(n) as AuditEntry).turnId;
            return t === undefined ? [] : [t];
          }),
        ),
      ];
      const operators = [...new Set(occ.flat().map((r) => r.actor))].sort();
      const targets = [
        ...new Set(occ.flat().flatMap((r) => targetOf(rowOf.get(r.seq) as AuditEntry) ?? [])),
      ]
        .sort()
        .slice(0, TARGETS_MAX);
      const steps: DraftStep[] = latest.map((r) => {
        const a = (rowOf.get(r.seq) as AuditEntry).args;
        return { op: r.op, args: isObject(a) ? a : {} };
      });
      const examples: string[] = [];
      for (const s of steps) {
        for (const [k, v] of Object.entries(s.args)) {
          const scalar = typeof v === "string" || typeof v === "number" || typeof v === "boolean";
          if (!scalar || looksSecret(k, v)) continue;
          examples.push(`${s.op}.${k}=${oneLine(String(v))}`);
        }
      }
      const title = titleOf(seq.ops);
      const citations = evidence.map((e) => e.seq);
      out.push({
        kind: "runbook-draft",
        key: seq.key,
        evidence,
        tainted: await anyTainted(turnIds, ctx),
        facts: {
          operations: seq.ops,
          sessions: seq.count,
          operators,
          targets,
          exampleArgs: examples.slice(0, EXAMPLES_MAX),
        },
        proposal: {
          title: `Draft a runbook for ${seq.ops.join(", ")}`,
          body: `${seq.count} sessions ran ${seq.ops.join(", ")} in this order by hand. Accepting opens the Runbook change review, prefilled. No pull request opens until you confirm it there.`,
          action: {
            kind: "runbook-draft",
            path: `runbooks/${slugOf(seq.ops, seq.key)}.md`,
            title,
            markdown: buildRunbookMarkdown(title, steps),
            citations,
          },
        },
      });
    }
    return out.sort((a, b) => a.key.localeCompare(b.key));
  },
};
