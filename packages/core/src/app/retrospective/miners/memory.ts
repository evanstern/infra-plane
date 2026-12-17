// The memory miner (spec 185). Notices stable facts in the audit log and proposes each as a pending
// memory note. Three patterns, all counted in the window and only over operator-initiated rows
// (an agent or a schedule doing the same thing is not a preference):
//  (a) usual input: an operation's input field holds the same value in enough succeeded runs, on at
//      least two days, and in at least 80 % of that operation's runs;
//  (b) repeated decline: the operator rejected plans for one operation on one target again and
//      again with no approval of that pair in the window;
//  (c) routine time: one operation on one target succeeds in the same local weekday and hour bucket
//      (plus or minus one hour) on enough days. Needs a window of at least 21 days.
// A field the redaction rule treats as secret, and a value already redacted, is never used. The
// miner only reads. Filing the note, and accepting it, belong to the runner and the operator.
import { createHash } from "node:crypto";
import type { AuditEntry } from "../../../domain/audit.js";
import type { PlanRecord } from "../../../domain/plan.js";
import { isSecretKey, redactSecrets } from "../../../domain/redact.js";
import { RETRO_KEY_TAG } from "../memory-filing.js";
import type { EvidenceRef, Finding, MinerContext, RetrospectiveMiner } from "../types.js";
import { looksSecret } from "./runbook-drafts.js";
import { auditTargetOf, planTargetOf } from "./targets.js";
import { anyTainted, refOf } from "./turns.js";

export const MEMORY_MINER_ID = "memory";

export type MemoryPattern = "usual-input" | "repeated-decline" | "routine-time";

const EVIDENCE_MAX = 20;
const VALUE_MAX = 40;
const FIELD_MAX = 64;
const SHARE_MIN = 0.8;
const MIN_DAYS = 2;
const ROUTINE_WINDOW_DAYS = 21;
const TITLE_MAX = 120;

/** Tools that are not operations an operator runs: the plan machinery itself. */
const NOT_OPERATIONS = new Set(["plan_change", "approve", "reject", "apply_change"]);

const hashOf = (...parts: readonly string[]): string =>
  createHash("sha256").update(parts.join("\u0000")).digest("hex").slice(0, 16);

const newestFirst = (rows: readonly AuditEntry[]): EvidenceRef[] =>
  [...rows]
    .sort((a, b) => b.seq - a.seq)
    .slice(0, EVIDENCE_MAX)
    .map(refOf);

const clip = (s: string, max: number): string => (s.length <= max ? s : `${s.slice(0, max - 1)}…`);

const isObject = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);

const turnIdsOf = (rows: readonly AuditEntry[]): string[] => [
  ...new Set(rows.flatMap((r) => (r.turnId === undefined ? [] : [r.turnId]))),
];

const tagsOf = (pattern: MemoryPattern, key: string): readonly string[] => [
  "retro",
  pattern,
  `${RETRO_KEY_TAG}${key}`,
];

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

/** The local date (`YYYY-MM-DD`), weekday index (Monday 0) and hour of an instant in a zone. */
const localParts = (
  at: Date,
  zone: string,
): { readonly date: string; readonly weekday: number; readonly hour: number } => {
  const fmt = (tz: string) =>
    new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      weekday: "long",
      hour: "2-digit",
      hourCycle: "h23",
    }).formatToParts(at);
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = fmt(zone);
  } catch {
    parts = fmt("UTC");
  }
  const get = (t: string): string => parts.find((p) => p.type === t)?.value ?? "";
  return {
    date: `${get("year")}-${get("month")}-${get("day")}`,
    weekday: Math.max(0, WEEKDAYS.indexOf(get("weekday"))),
    hour: Number(get("hour")) % 24,
  };
};

/** True when `tool` is an operation an operator ran (no dotted internal row, no plan machinery). */
const isOperation = (tool: string): boolean => !tool.includes(".") && !NOT_OPERATIONS.has(tool);

const operatorRuns = (rows: readonly AuditEntry[]): AuditEntry[] =>
  rows.filter(
    (r) => r.actor.kind === "operator" && r.outcome === "succeeded" && isOperation(r.tool),
  );

/** A scalar the note may state: a boolean, a finite number, or a short one-line string. */
const usableValue = (name: string, value: unknown): string | null => {
  if (name === "" || name.length > FIELD_MAX) return null;
  if (isSecretKey(name) || looksSecret(name, value)) return null;
  if (typeof value === "boolean") return String(value);
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : null;
  if (typeof value !== "string" || value === "" || value.length > VALUE_MAX) return null;
  if (/[\r\n]/.test(value)) return null;
  if (value === "[redacted]" || redactSecrets(value) !== value) return null;
  return value;
};

const usualInputs = async (
  rows: readonly AuditEntry[],
  ctx: MinerContext,
  zone: string,
): Promise<Finding[]> => {
  const min = ctx.memoryMinRepeats ?? 4;
  const byOp = new Map<string, AuditEntry[]>();
  for (const r of operatorRuns(rows)) {
    const list = byOp.get(r.tool);
    if (list) list.push(r);
    else byOp.set(r.tool, [r]);
  }
  const out: Finding[] = [];
  for (const [op, runs] of byOp) {
    // field -> value -> the rows holding it
    const held = new Map<string, Map<string, AuditEntry[]>>();
    for (const r of runs) {
      if (!isObject(r.args)) continue;
      for (const [field, raw] of Object.entries(r.args)) {
        const value = usableValue(field, raw);
        if (value === null) continue;
        const key = `${typeof raw}:${value}`;
        const byValue = held.get(field) ?? new Map<string, AuditEntry[]>();
        const list = byValue.get(key) ?? [];
        list.push(r);
        byValue.set(key, list);
        held.set(field, byValue);
      }
    }
    for (const [field, byValue] of held) {
      for (const [valueKey, list] of byValue) {
        const days = new Set(list.map((r) => localParts(r.at, zone).date)).size;
        if (list.length < min || days < MIN_DAYS || list.length / runs.length < SHARE_MIN) continue;
        const value = valueKey.slice(valueKey.indexOf(":") + 1);
        const sentence = `When running ${op}, ${field} is ${value} (${list.length} of ${runs.length} runs).`;
        const key = hashOf("usual-input", op, field, valueKey);
        out.push({
          kind: "memory-note",
          key,
          evidence: newestFirst(list),
          facts: {
            pattern: "usual-input",
            operation: op,
            field,
            value,
            count: list.length,
            runs: runs.length,
            days,
          },
          tainted: await anyTainted(turnIdsOf(list), ctx),
          proposal: {
            title: clip(`Usual input: ${op} ${field} is ${value}`, TITLE_MAX),
            body: sentence,
            action: {
              kind: "memory-note",
              title: clip(`Usual input: ${op} ${field} is ${value}`, TITLE_MAX),
              body: sentence,
              tags: tagsOf("usual-input", key),
            },
          },
        });
      }
    }
  }
  return out;
};

const declines = async (rows: readonly AuditEntry[], ctx: MinerContext): Promise<Finding[]> => {
  const min = ctx.memoryDeclineMin ?? 3;
  const declined = new Map<string, { op: string; target: string; rows: AuditEntry[] }>();
  const approved = new Set<string>();
  const pairOf = async (r: AuditEntry): Promise<{ op: string; target: string } | null> => {
    if (r.planId === null) return null;
    const plan = await ctx.records.get<PlanRecord>("plan", r.planId);
    if (!plan) return null;
    const target = planTargetOf(plan);
    return target === null ? null : { op: plan.action, target };
  };
  for (const r of rows) {
    if (r.actor.kind !== "operator" || r.outcome !== "succeeded") continue;
    if (r.tool !== "reject" && r.tool !== "approve") continue;
    const pair = await pairOf(r);
    if (pair === null) continue;
    const k = `${pair.op}\u0000${pair.target}`;
    if (r.tool === "approve") {
      approved.add(k);
      continue;
    }
    const g = declined.get(k) ?? { ...pair, rows: [] };
    g.rows.push(r);
    declined.set(k, g);
  }
  const out: Finding[] = [];
  for (const [k, g] of declined) {
    if (approved.has(k) || g.rows.length < min) continue;
    const sentence = `${g.op} on ${g.target} was declined ${g.rows.length} times.`;
    const key = hashOf("repeated-decline", g.op, g.target, "declined");
    const title = clip(`Repeatedly declined: ${g.op} on ${g.target}`, TITLE_MAX);
    out.push({
      kind: "memory-note",
      key,
      evidence: newestFirst(g.rows),
      facts: {
        pattern: "repeated-decline",
        operation: g.op,
        target: g.target,
        count: g.rows.length,
      },
      tainted: await anyTainted(turnIdsOf(g.rows), ctx),
      proposal: {
        title,
        body: sentence,
        action: {
          kind: "memory-note",
          title,
          body: sentence,
          tags: tagsOf("repeated-decline", key),
        },
      },
    });
  }
  return out;
};

const hh = (hour: number): string => String(hour).padStart(2, "0");

const routines = async (
  rows: readonly AuditEntry[],
  ctx: MinerContext,
  zone: string,
): Promise<Finding[]> => {
  if ((ctx.windowDays ?? 7) < ROUTINE_WINDOW_DAYS) return [];
  const min = ctx.memoryRoutineMin ?? 3;
  interface Occ {
    readonly row: AuditEntry;
    readonly date: string;
    readonly weekday: number;
    readonly hour: number;
  }
  const groups = new Map<string, { op: string; target: string; occ: Occ[] }>();
  for (const r of operatorRuns(rows)) {
    const target = auditTargetOf(r);
    if (target === null) continue;
    const p = localParts(r.at, zone);
    const k = `${r.tool}\u0000${target}`;
    const g = groups.get(k) ?? { op: r.tool, target, occ: [] };
    g.occ.push({ row: r, date: p.date, weekday: p.weekday, hour: p.hour });
    groups.set(k, g);
  }
  const out: Finding[] = [];
  for (const g of groups.values()) {
    let left = g.occ;
    for (;;) {
      // The weekday and hour whose bucket (that hour and one either side) holds the most runs.
      let best: { weekday: number; hour: number; members: Occ[] } | null = null;
      for (const c of left) {
        const members = left.filter(
          (o) => o.weekday === c.weekday && Math.abs(o.hour - c.hour) <= 1,
        );
        if (
          best === null ||
          members.length > best.members.length ||
          (members.length === best.members.length &&
            c.weekday * 24 + c.hour < best.weekday * 24 + best.hour)
        ) {
          best = { weekday: c.weekday, hour: c.hour, members };
        }
      }
      if (best === null) break;
      const days = new Set(best.members.map((o) => o.date)).size;
      if (best.members.length < min || days < min) break;
      const when = WEEKDAYS[best.weekday] ?? "";
      const memberRows = best.members.map((o) => o.row);
      const sentence = `${g.op} on ${g.target} usually runs on ${when} around ${hh(best.hour)}:00.`;
      const key = hashOf("routine-time", g.op, g.target, `${best.weekday}-${best.hour}`);
      const title = clip(
        `Routine: ${g.op} on ${g.target}, ${when} around ${hh(best.hour)}:00`,
        TITLE_MAX,
      );
      out.push({
        kind: "memory-note",
        key,
        evidence: newestFirst(memberRows),
        facts: {
          pattern: "routine-time",
          operation: g.op,
          target: g.target,
          weekday: when,
          hour: best.hour,
          count: best.members.length,
          days,
        },
        tainted: await anyTainted(turnIdsOf(memberRows), ctx),
        proposal: {
          title,
          body: sentence,
          action: { kind: "memory-note", title, body: sentence, tags: tagsOf("routine-time", key) },
        },
      });
      const taken = new Set(best.members);
      left = left.filter((o) => !taken.has(o));
    }
  }
  return out;
};

export const memoryMiner: RetrospectiveMiner = {
  id: MEMORY_MINER_ID,
  describe:
    "Proposes a pending memory note for a stable fact: the input an operator usually gives an operation, an operation they keep declining, or when routine work happens. Nothing is remembered until you accept the note.",

  async mine(window, ctx): Promise<readonly Finding[]> {
    const zone = ctx.timeZone ?? "UTC";
    const found = [
      ...(await usualInputs(window.rows, ctx, zone)),
      ...(await declines(window.rows, ctx)),
      ...(await routines(window.rows, ctx, zone)),
    ];
    return found.sort((a, b) => a.key.localeCompare(b.key));
  },
};
