// Retrospective configuration (spec 177 D2): IP_RETRO_MINERS, IP_RETRO_SCHEDULE,
// IP_RETRO_WINDOW_DAYS, IP_RETRO_MAX_PROPOSALS, IP_RETRO_GAP_MIN_QUESTIONS and the lessons miner's
// IP_RETRO_LESSON_FIX_WINDOW_MIN and IP_RETRO_LESSON_MIN_REPEATS (spec 182), and the runbook-drafts miner's IP_RETRO_RUNBOOK_GAP_MIN,
// IP_RETRO_RUNBOOK_MIN_LEN and IP_RETRO_RUNBOOK_MIN_COUNT (spec 183), and the policy-hints miner's
// IP_RETRO_HINT_DENY_MIN and IP_RETRO_HINT_APPROVE_MIN (spec 184), and the memory miner's
// IP_RETRO_MEMORY_MIN_REPEATS, IP_RETRO_MEMORY_DECLINE_MIN and IP_RETRO_MEMORY_ROUTINE_MIN (spec 185), each zod-checked.
// Every problem names the variable and the docs page. With no miner enabled nothing runs.
import { z } from "zod";
import type { Cadence } from "../scheduler/cadence.js";
import { WEEKDAYS } from "../scheduler/cadence.js";

export const RETRO_DOC = "docs/retrospective.md";

export interface RetroConfig {
  /** Ids of the enabled miners; empty means nothing runs. */
  readonly miners: readonly string[];
  /** The cadence the schedule runs at, from IP_RETRO_SCHEDULE. */
  readonly schedule: Cadence;
  readonly scheduleText: string;
  readonly windowDays: number;
  readonly maxProposals: number;
  readonly gapMinQuestions: number;
  /** Minutes after a change within which a resolved alert counts as fixed by it (spec 182 D2). */
  readonly lessonFixWindowMin: number;
  /** Times one fix must repeat before `lessons` proposes it (spec 182 D3). */
  readonly lessonMinRepeats: number;
  /** Minutes of quiet that end an operator's session (spec 183 D2). */
  readonly runbookGapMin: number;
  /** Shortest repeated sequence proposed (spec 183 D3). */
  readonly runbookMinLen: number;
  /** Sessions a sequence must repeat in (spec 183 D3). */
  readonly runbookMinCount: number;
  /** Denials of one request (over 2 days at least) before a missing-permit hint (spec 184 D2). */
  readonly hintDenyMin: number;
  /** Unchanged, successful approvals before an autonomy-candidate hint (spec 184 D3). */
  readonly hintApproveMin: number;
  /** Succeeded runs holding the same input value before a usual-input note (spec 185 D2a). */
  readonly memoryMinRepeats: number;
  /** Declined plans of one operation on one target before a repeated-decline note (spec 185 D2b). */
  readonly memoryDeclineMin: number;
  /** Runs in one weekday and hour bucket before a routine-time note (spec 185 D2c). */
  readonly memoryRoutineMin: number;
}

export const DEFAULT_RETRO_SCHEDULE = "0 6 * * 1";

/**
 * Reads a cron line of the shape `M H * * D` (one minute, one hour, any day of month and month,
 * a weekday 0-7 or `*`). The scheduler's cadences are daily and weekly times of day, so anything
 * else is refused with a message.
 */
export const parseRetroCron = (text: string): Cadence | string => {
  const f = text.trim().split(/\s+/);
  const bad = `must be five cron fields "M H * * D" with one minute, one hour and a weekday 0-7 or *; see ${RETRO_DOC}`;
  if (f.length !== 5) return bad;
  const [m, h, dom, mon, dow] = f as [string, string, string, string, string];
  if (!/^\d{1,2}$/.test(m) || !/^\d{1,2}$/.test(h) || dom !== "*" || mon !== "*") return bad;
  if (Number(m) > 59 || Number(h) > 23) return bad;
  const at = `${h.padStart(2, "0")}:${m.padStart(2, "0")}`;
  if (dow === "*") return { kind: "daily", at };
  if (!/^[0-7]$/.test(dow)) return bad;
  const day = WEEKDAYS[Number(dow) % 7];
  return day === undefined ? bad : { kind: "weekly", day, at };
};

const int = (name: string, min: number, max: number, def: number) =>
  z.coerce
    .number({ error: `${name} must be a whole number from ${min} to ${max}; see ${RETRO_DOC}` })
    .int({ error: `${name} must be a whole number from ${min} to ${max}; see ${RETRO_DOC}` })
    .min(min, { error: `${name} must be a whole number from ${min} to ${max}; see ${RETRO_DOC}` })
    .max(max, { error: `${name} must be a whole number from ${min} to ${max}; see ${RETRO_DOC}` })
    .default(def);

const envSchema = z.object({
  IP_RETRO_MINERS: z.string().optional(),
  IP_RETRO_SCHEDULE: z.string().optional(),
  IP_RETRO_WINDOW_DAYS: int("IP_RETRO_WINDOW_DAYS", 1, 90, 7),
  IP_RETRO_MAX_PROPOSALS: int("IP_RETRO_MAX_PROPOSALS", 1, 200, 20),
  IP_RETRO_GAP_MIN_QUESTIONS: int("IP_RETRO_GAP_MIN_QUESTIONS", 2, 100, 3),
  IP_RETRO_LESSON_FIX_WINDOW_MIN: int("IP_RETRO_LESSON_FIX_WINDOW_MIN", 1, 1440, 60),
  IP_RETRO_LESSON_MIN_REPEATS: int("IP_RETRO_LESSON_MIN_REPEATS", 2, 100, 3),
  IP_RETRO_RUNBOOK_GAP_MIN: int("IP_RETRO_RUNBOOK_GAP_MIN", 1, 1440, 30),
  IP_RETRO_RUNBOOK_MIN_LEN: int("IP_RETRO_RUNBOOK_MIN_LEN", 2, 8, 3),
  IP_RETRO_RUNBOOK_MIN_COUNT: int("IP_RETRO_RUNBOOK_MIN_COUNT", 2, 100, 3),
  IP_RETRO_HINT_DENY_MIN: int("IP_RETRO_HINT_DENY_MIN", 2, 1000, 5),
  IP_RETRO_HINT_APPROVE_MIN: int("IP_RETRO_HINT_APPROVE_MIN", 2, 1000, 10),
  IP_RETRO_MEMORY_MIN_REPEATS: int("IP_RETRO_MEMORY_MIN_REPEATS", 2, 1000, 4),
  IP_RETRO_MEMORY_DECLINE_MIN: int("IP_RETRO_MEMORY_DECLINE_MIN", 2, 1000, 3),
  IP_RETRO_MEMORY_ROUTINE_MIN: int("IP_RETRO_MEMORY_ROUTINE_MIN", 2, 1000, 3),
});

const blank = (v: string | undefined): string | undefined =>
  v === undefined || v.trim() === "" ? undefined : v;

/**
 * Parses the environment. `known` is the ids of the miners the build ships; an unknown id is a
 * problem, not silently ignored. Problems are returned all at once, never thrown.
 */
export const parseRetroConfig = (
  env: Readonly<Record<string, string | undefined>>,
  known: readonly string[],
): { readonly config: RetroConfig; readonly problems: readonly string[] } => {
  const problems: string[] = [];
  const pick = (k: string): string | undefined => blank(env[k]);
  const parsed = envSchema.safeParse({
    IP_RETRO_MINERS: pick("IP_RETRO_MINERS"),
    IP_RETRO_SCHEDULE: pick("IP_RETRO_SCHEDULE"),
    IP_RETRO_WINDOW_DAYS: pick("IP_RETRO_WINDOW_DAYS"),
    IP_RETRO_MAX_PROPOSALS: pick("IP_RETRO_MAX_PROPOSALS"),
    IP_RETRO_GAP_MIN_QUESTIONS: pick("IP_RETRO_GAP_MIN_QUESTIONS"),
    IP_RETRO_LESSON_FIX_WINDOW_MIN: pick("IP_RETRO_LESSON_FIX_WINDOW_MIN"),
    IP_RETRO_LESSON_MIN_REPEATS: pick("IP_RETRO_LESSON_MIN_REPEATS"),
    IP_RETRO_RUNBOOK_GAP_MIN: pick("IP_RETRO_RUNBOOK_GAP_MIN"),
    IP_RETRO_RUNBOOK_MIN_LEN: pick("IP_RETRO_RUNBOOK_MIN_LEN"),
    IP_RETRO_RUNBOOK_MIN_COUNT: pick("IP_RETRO_RUNBOOK_MIN_COUNT"),
    IP_RETRO_HINT_DENY_MIN: pick("IP_RETRO_HINT_DENY_MIN"),
    IP_RETRO_HINT_APPROVE_MIN: pick("IP_RETRO_HINT_APPROVE_MIN"),
    IP_RETRO_MEMORY_MIN_REPEATS: pick("IP_RETRO_MEMORY_MIN_REPEATS"),
    IP_RETRO_MEMORY_DECLINE_MIN: pick("IP_RETRO_MEMORY_DECLINE_MIN"),
    IP_RETRO_MEMORY_ROUTINE_MIN: pick("IP_RETRO_MEMORY_ROUTINE_MIN"),
  });
  if (!parsed.success) {
    for (const i of parsed.error.issues) problems.push(i.message);
  }
  const e = parsed.success ? parsed.data : undefined;

  const miners: string[] = [];
  for (const raw of (pick("IP_RETRO_MINERS") ?? "").split(",")) {
    const id = raw.trim();
    if (id === "" || miners.includes(id)) continue;
    if (!known.includes(id)) {
      problems.push(
        `IP_RETRO_MINERS: unknown miner "${id}"; the miners are ${known.join(", ")}; see ${RETRO_DOC}`,
      );
      continue;
    }
    miners.push(id);
  }

  const scheduleText = pick("IP_RETRO_SCHEDULE") ?? DEFAULT_RETRO_SCHEDULE;
  const cadence = parseRetroCron(scheduleText);
  if (typeof cadence === "string") problems.push(`IP_RETRO_SCHEDULE: ${cadence}`);

  const config: RetroConfig = {
    miners,
    schedule: typeof cadence === "string" ? { kind: "weekly", day: "mon", at: "06:00" } : cadence,
    scheduleText,
    windowDays: e?.IP_RETRO_WINDOW_DAYS ?? 7,
    maxProposals: e?.IP_RETRO_MAX_PROPOSALS ?? 20,
    gapMinQuestions: e?.IP_RETRO_GAP_MIN_QUESTIONS ?? 3,
    lessonFixWindowMin: e?.IP_RETRO_LESSON_FIX_WINDOW_MIN ?? 60,
    lessonMinRepeats: e?.IP_RETRO_LESSON_MIN_REPEATS ?? 3,
    runbookGapMin: e?.IP_RETRO_RUNBOOK_GAP_MIN ?? 30,
    runbookMinLen: e?.IP_RETRO_RUNBOOK_MIN_LEN ?? 3,
    runbookMinCount: e?.IP_RETRO_RUNBOOK_MIN_COUNT ?? 3,
    hintDenyMin: e?.IP_RETRO_HINT_DENY_MIN ?? 5,
    hintApproveMin: e?.IP_RETRO_HINT_APPROVE_MIN ?? 10,
    memoryMinRepeats: e?.IP_RETRO_MEMORY_MIN_REPEATS ?? 4,
    memoryDeclineMin: e?.IP_RETRO_MEMORY_DECLINE_MIN ?? 3,
    memoryRoutineMin: e?.IP_RETRO_MEMORY_ROUTINE_MIN ?? 3,
  };
  return { config, problems };
};
