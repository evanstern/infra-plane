// Gathers the facts of a weekly digest (spec 054 D2) through existing services only. Each section
// is built from its own sources; a fact keeps the id of the thing it came from, so every line can
// cite it. Facts are deduplicated by source id inside a section (R2), ordered newest first and
// capped at DIGEST_FACTS_MAX with the rest counted (R3). Nothing here writes.
import {
  DIGEST_FACTS_MAX,
  DIGEST_FACT_TEXT_MAX,
  DIGEST_SECTION_IDS,
  DIGEST_SECTION_TITLES,
  type DigestSectionId,
  type ReportFact,
  type ReportPeriod,
  type ReportSection,
} from "@infra-plane/contracts";
import { redactSecrets } from "../../domain/redact.js";
import type { BackupService } from "../backups.js";
import type { CoverageService } from "../coverage.js";
import type { Gate } from "../gate.js";
import type { HealthService } from "../health.js";
import type { TimelineService } from "../timeline.js";
import type { AgentRunService } from "../agent-runs/runs.js";
import { inPeriod } from "./period.js";

/** What a digest reads; every member is an existing service. */
export interface DigestSources {
  readonly timeline: Pick<TimelineService, "list">;
  readonly gate: Pick<Gate, "listPlans">;
  readonly backups: Pick<BackupService, "state" | "runs">;
  readonly runs?: Pick<AgentRunService, "list">;
  readonly health?: Pick<HealthService, "report">;
  readonly coverage?: Pick<CoverageService, "get">;
}

/** A fact before it has a handle. */
export interface RawFact {
  readonly sourceId: string;
  readonly text: string;
  readonly at: string | null;
  readonly entity: string | null;
  readonly link: string | null;
}

/** One section's facts before handles: everything found, in order, and the notes of what failed. */
export interface GatheredSection {
  readonly id: DigestSectionId;
  readonly facts: readonly RawFact[];
  /** Parts of the section that could not be read. */
  readonly unreadable: readonly string[];
}

/** Plans are listed by creation time; a plan made before the period can still end inside it. */
const PLAN_LOOKBACK_DAYS = 14;
const DAY_MS = 86_400_000;
const PAGE = 200;
const MAX_PAGES = 50;

const oneLine = (s: string): string => {
  const flat = redactSecrets(s).replace(/\s+/g, " ").trim();
  return flat.length <= DIGEST_FACT_TEXT_MAX ? flat : `${flat.slice(0, DIGEST_FACT_TEXT_MAX - 1)}…`;
};

const raw = (f: RawFact): RawFact => ({ ...f, text: oneLine(f.text) });

export const SECTION_MORE_LINKS: Readonly<Record<DigestSectionId, string>> = {
  changed: "/timeline",
  failed: "/timeline",
  drifted: "/plans",
  unverified: "/estate/reports/backups",
  health: "/estate/reports/health",
};

const changedFacts = async (
  src: DigestSources,
  period: ReportPeriod,
): Promise<{ facts: RawFact[]; failedRuns: RawFact[]; unreadable: string[] }> => {
  const facts: RawFact[] = [];
  const failedRuns: RawFact[] = [];
  const unreadable: string[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const res = await src.timeline.list({
      from: period.start,
      to: period.end,
      limit: PAGE,
      ...(cursor !== undefined ? { cursor } : {}),
    });
    for (const name of res.unreachable) if (!unreadable.includes(name)) unreadable.push(name);
    for (const e of res.events) {
      // `to` is inclusive on the timeline; the period's end is not.
      if (!inPeriod(period, e.at)) continue;
      const fact = raw({
        sourceId: `timeline:${e.id}`,
        text: e.summary,
        at: e.at,
        entity: e.entity,
        link: e.link,
      });
      if (e.outcome === "failed") {
        // Failed plans and backups are read from their own services; a failed schedule run has
        // no other home.
        if (e.kind === "schedule.run") failedRuns.push(fact);
      } else {
        facts.push(fact);
      }
    }
    if (res.nextCursor === null) break;
    cursor = res.nextCursor;
  }
  return { facts, failedRuns, unreadable };
};

const planFacts = async (
  src: DigestSources,
  period: ReportPeriod,
): Promise<{ failed: RawFact[]; drifted: RawFact[] }> => {
  const failed: RawFact[] = [];
  const drifted: RawFact[] = [];
  const from = new Date(Date.parse(period.start) - PLAN_LOOKBACK_DAYS * DAY_MS);
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const res = await src.gate.listPlans(
      { from, to: new Date(period.end) },
      { limit: PAGE, ...(cursor !== undefined ? { cursor } : {}) },
    );
    for (const p of res.items) {
      if (!inPeriod(period, p.updatedAt)) continue;
      const what =
        "name" in p.target
          ? `${p.action} on ${p.target.name}`
          : `${p.action} on ${p.target.workloadName}`;
      const entity = p.vmid === null ? null : `vm:${p.vmid}`;
      const base = {
        sourceId: `plan:${p.id}`,
        at: p.updatedAt,
        entity,
        link: `/plans/${encodeURIComponent(p.id)}`,
      };
      if (p.status === "applied" && p.outcome === "failed") {
        failed.push(
          raw({
            ...base,
            text: `Plan failed: ${what}${p.outcomeMessage ? `: ${p.outcomeMessage}` : ""}`,
          }),
        );
      } else if (p.status === "invalid") {
        drifted.push(
          raw({
            ...base,
            text: `Plan invalidated by drift: ${what}${p.outcomeMessage ? `: ${p.outcomeMessage}` : ""}`,
          }),
        );
      }
    }
    if (res.nextCursor === null) break;
    cursor = res.nextCursor;
  }
  return { failed, drifted };
};

const backupFailures = (src: DigestSources, period: ReportPeriod): RawFact[] =>
  src.backups
    .runs()
    .runs.filter((b) => b.outcome === "failed" && inPeriod(period, b.at))
    .map((b) =>
      raw({
        sourceId: `backup:${b.sourceName}:${b.id}`,
        text: `Backup of ${b.subject} failed`,
        at: b.at.toISOString(),
        entity: b.subject.startsWith("vm:") ? b.subject : null,
        link: `/estate/reports/backups/${encodeURIComponent(b.subject)}`,
      }),
    );

const runFailures = async (src: DigestSources, period: ReportPeriod): Promise<RawFact[]> => {
  if (!src.runs) return [];
  const out: RawFact[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const res = await src.runs.list({
      state: "failed",
      finishedFrom: new Date(period.start),
      finishedTo: new Date(period.end),
      limit: PAGE,
      ...(cursor !== undefined ? { cursor } : {}),
    });
    for (const r of res.items) {
      out.push(
        raw({
          sourceId: `agent-run:${r.id}`,
          text: `Agent run failed on ${r.runtimeName}: ${r.task}`,
          at: r.finishedAt,
          entity: null,
          link: `/agents/runs/${encodeURIComponent(r.id)}`,
        }),
      );
    }
    if (res.nextCursor === null) break;
    cursor = res.nextCursor;
  }
  return out;
};

const coverageGaps = async (src: DigestSources): Promise<RawFact[]> => {
  if (!src.coverage) return [];
  const cov = await src.coverage.get();
  const out: RawFact[] = [];
  for (const row of cov.rows) {
    for (const cell of row.cells) {
      if (cell.family !== "coverage" || cell.state !== "gap") continue;
      out.push(
        raw({
          sourceId: `coverage:${row.service}:${cell.column}`,
          // The matrix is computed live and keeps no history: a gap is "open now", not "opened".
          text: `Coverage gap open now: ${row.displayName ?? row.service}, ${cell.label}${cell.reason ? ` (${cell.reason})` : ""}`,
          at: null,
          entity: row.entity,
          link: cell.href,
        }),
      );
    }
  }
  return out;
};

const unverifiedFacts = (src: DigestSources): RawFact[] => {
  const out: RawFact[] = [];
  for (const s of src.backups.state().subjects) {
    // A service declared as not backed up, with no backup, is a decision and not a gap.
    if (s.newest === null && s.subject.notBackedUp !== null) continue;
    const parts: string[] = [];
    if (s.newest === null) parts.push("no backup");
    else if (s.newest.outcome === "ok" && s.newest.verification.state !== "verified") {
      parts.push(`newest backup ${s.newest.verification.state}`);
    }
    if (s.flags.includes("proof-stale")) parts.push("restore proof stale");
    if (parts.length === 0) continue;
    out.push(
      raw({
        sourceId: `backup-subject:${s.subject.key}`,
        text: `${s.subject.name}: ${parts.join(", ")}`,
        at: s.newest?.at.toISOString() ?? null,
        entity: s.subject.kind === "vm" ? s.subject.key : null,
        link: `/estate/reports/backups/${encodeURIComponent(s.subject.key)}`,
      }),
    );
  }
  return out;
};

const healthFacts = (src: DigestSources, period: ReportPeriod): RawFact[] => {
  if (!src.health) return [];
  const out: RawFact[] = [];
  for (const c of src.health.report().checks) {
    const failures = c.history.filter((h) => !h.success && inPeriod(period, h.at));
    const bad = c.state !== "up";
    if (failures.length === 0 && !bad) continue;
    const newest =
      failures
        .map((f) => f.at)
        .sort()
        .at(-1) ?? c.since;
    const outcome = bad ? `still ${c.state}` : "recovered";
    const what = failures.length > 0 ? `failed ${failures.length} time(s)` : `is ${c.state}`;
    out.push(
      raw({
        sourceId: `check:${c.id}`,
        text: `Check ${c.name} ${what}; ${outcome}`,
        at: newest,
        entity: c.entity,
        link: c.entity ? `/estate/reports/health` : null,
      }),
    );
  }
  return out;
};

/** Newest first, a fact with no time last; the source id breaks ties so the order is stable. */
const order = (a: RawFact, b: RawFact): number => {
  const ta = a.at === null ? Number.NEGATIVE_INFINITY : Date.parse(a.at);
  const tb = b.at === null ? Number.NEGATIVE_INFINITY : Date.parse(b.at);
  if (ta !== tb) return tb > ta ? 1 : -1;
  return a.sourceId < b.sourceId ? -1 : a.sourceId > b.sourceId ? 1 : 0;
};

export const dedupe = (facts: readonly RawFact[]): RawFact[] => {
  const seen = new Set<string>();
  const out: RawFact[] = [];
  for (const f of facts) {
    if (seen.has(f.sourceId)) continue;
    seen.add(f.sourceId);
    out.push(f);
  }
  return out;
};

/** Reads every wanted section; a source that fails leaves its part out and is named in `unreadable`. */
export const gatherDigest = async (
  src: DigestSources,
  period: ReportPeriod,
  wanted: readonly DigestSectionId[] = DIGEST_SECTION_IDS,
): Promise<GatheredSection[]> => {
  const want = new Set(wanted);
  const safe = async <T>(
    name: string,
    fallback: T,
    unreadable: string[],
    fn: () => Promise<T> | T,
  ) => {
    try {
      return await fn();
    } catch {
      unreadable.push(name);
      return fallback;
    }
  };
  const un: Record<DigestSectionId, string[]> = {
    changed: [],
    failed: [],
    drifted: [],
    unverified: [],
    health: [],
  };
  const needTimeline = want.has("changed") || want.has("failed");
  const needPlans = want.has("failed") || want.has("drifted");
  const tl = needTimeline
    ? await safe("timeline", null, un.changed, () => changedFacts(src, period))
    : null;
  if (tl) {
    for (const n of tl.unreadable) un.changed.push(n);
    if (want.has("failed")) un.failed.push(...tl.unreadable.map((n) => n));
  } else if (needTimeline) {
    un.failed.push("timeline");
  }
  const plans = needPlans
    ? await safe("plans", null, un.failed, () => planFacts(src, period))
    : null;
  if (needPlans && plans === null && want.has("drifted")) un.drifted.push("plans");
  const sections: GatheredSection[] = [];
  for (const id of DIGEST_SECTION_IDS) {
    if (!want.has(id)) continue;
    let facts: RawFact[] = [];
    if (id === "changed") facts = tl?.facts ?? [];
    if (id === "failed") {
      facts = [
        ...(plans?.failed ?? []),
        ...backupFailures(src, period),
        ...(await safe("agent runs", [] as RawFact[], un.failed, () => runFailures(src, period))),
        ...(tl?.failedRuns ?? []),
      ];
    }
    if (id === "drifted") {
      facts = [
        ...(plans?.drifted ?? []),
        ...(await safe("coverage", [] as RawFact[], un.drifted, () => coverageGaps(src))),
      ];
    }
    if (id === "unverified") {
      facts = await safe("backups", [] as RawFact[], un.unverified, () => unverifiedFacts(src));
    }
    if (id === "health") {
      facts = await safe("health", [] as RawFact[], un.health, () => healthFacts(src, period));
    }
    sections.push({ id, facts: dedupe(facts).sort(order), unreadable: [...new Set(un[id])] });
  }
  return sections;
};

/**
 * Turns gathered sections into report sections: keeps the first DIGEST_FACTS_MAX facts of each,
 * counts the rest, and gives every kept fact a handle `S<n>` that is unique in the report.
 */
export const numberSections = (gathered: readonly GatheredSection[]): ReportSection[] => {
  let n = 0;
  return gathered.map((g) => {
    const kept = g.facts.slice(0, DIGEST_FACTS_MAX);
    const facts: ReportFact[] = kept.map((f) => {
      n += 1;
      return { handle: `S${n}`, ...f };
    });
    const omitted = g.facts.length - kept.length;
    return {
      id: g.id,
      title: DIGEST_SECTION_TITLES[g.id],
      facts,
      omitted,
      moreLink: omitted > 0 ? SECTION_MORE_LINKS[g.id] : null,
      overview: [],
    };
  });
};
