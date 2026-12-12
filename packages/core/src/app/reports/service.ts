// The report service (spec 054 D1, D4): lists and reads `agent-report` records and writes a
// digest on request. A report is written once with `put` and never updated. Like the scheduler,
// it does not audit: each surface audits its own calls. Reading is by the record store only; the
// facts come from the services a digest reads (digest.ts).
import {
  type AgentReportSummaryView,
  type AgentReportView,
  type DigestJobInput,
  type DigestSectionId,
  REPORT_SCHEMA_VERSION,
  type ReportKind,
  type ReportPeriod,
  type ReportSection,
} from "@infra-plane/contracts";
import type { Actor } from "../../domain/audit.js";
import { newId } from "../../domain/ids.js";
import { GateError } from "../../domain/plan.js";
import type { LlmProviderPort } from "../../ports/llm-provider.js";
import type { Page, PageResult, RecordStorePort, StoredRecord } from "../../ports/record-store.js";
import type { DigestWritten, JobServices } from "../scheduler/job-types.js";
import { type DigestSources, gatherDigest, numberSections } from "./digest.js";
import { resolvePeriod } from "./period.js";
import { summarizeSections } from "./summarize.js";

export interface AgentReportRecord extends StoredRecord {
  readonly kind: ReportKind;
  readonly schemaVersion: typeof REPORT_SCHEMA_VERSION;
  readonly period: ReportPeriod;
  readonly sections: readonly ReportSection[];
  readonly model: string | null;
  readonly note: string | null;
  readonly createdBy: Actor;
}

export interface WriteDigestRequest {
  readonly start?: Date;
  readonly end?: Date;
  readonly sections?: readonly DigestSectionId[];
}

export interface ReportService {
  /** Newest first. Throws GateError bad-input for a cursor that is not one. */
  list(page?: Page): Promise<PageResult<AgentReportRecord>>;
  /** Throws GateError not-found. */
  get(id: string): Promise<AgentReportRecord>;
  /**
   * Gathers, summarizes and stores a weekly digest ending now (or at `end`) and covering seven
   * local days unless `start` says otherwise. Writes only the report record.
   */
  writeDigest(actor: Actor, req?: WriteDigestRequest): Promise<AgentReportRecord>;
  /** The job services the scheduler hands to `digest.weekly`. */
  jobServices(): JobServices;
}

export interface ReportServiceOptions {
  readonly store: RecordStorePort;
  readonly clock: () => Date;
  /** IANA zone the period boundaries are read in (IP_TIMEZONE). */
  readonly timeZone: string;
  readonly sources: DigestSources;
  /** Null: digests are written without overviews. */
  readonly llm: LlmProviderPort | null;
  /** Label of the model for the record; never a URL or a key. */
  readonly modelName: string | null;
}

const PAGE = 100;
const MAX_PAGES = 100;
const LIST_LIMIT = 20;

export const createReportService = (opts: ReportServiceOptions): ReportService => {
  const { store, clock } = opts;

  const all = async (): Promise<AgentReportRecord[]> => {
    const out: AgentReportRecord[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < MAX_PAGES; page++) {
      const res = await store.query<AgentReportRecord>(
        "agent-report",
        {},
        { limit: PAGE, ...(cursor !== undefined ? { cursor } : {}) },
      );
      out.push(...res.items);
      if (res.nextCursor === null) break;
      cursor = res.nextCursor;
    }
    return out.sort(
      (a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : -1),
    );
  };

  const writeDigest: ReportService["writeDigest"] = async (actor, req = {}) => {
    const now = clock();
    const period = resolvePeriod(now, opts.timeZone, {
      ...(req.start ? { start: req.start } : {}),
      ...(req.end ? { end: req.end } : {}),
    });
    const gathered = await gatherDigest(opts.sources, period, req.sections);
    const unreadable = [...new Set(gathered.flatMap((g) => g.unreadable))];
    const numbered = numberSections(gathered);
    const summary = await summarizeSections(
      numbered,
      `${period.start} to ${period.end} (${period.timeZone})`,
      { llm: opts.llm, modelName: opts.modelName, clock },
    );
    const notes = [
      ...(summary.note ? [summary.note] : []),
      ...(unreadable.length > 0 ? [`Could not read: ${unreadable.join(", ")}.`] : []),
    ];
    const record: AgentReportRecord = {
      id: newId("agent-report"),
      version: 1,
      createdAt: now,
      kind: "weekly-digest",
      schemaVersion: REPORT_SCHEMA_VERSION,
      period,
      sections: summary.sections,
      model: summary.model,
      note: notes.length > 0 ? notes.join(" ") : null,
      createdBy: actor,
    };
    await store.put("agent-report", record);
    return record;
  };

  return {
    async list(page) {
      const limit = Math.min(Math.max(1, page?.limit ?? LIST_LIMIT), PAGE);
      const offset = page?.cursor === undefined ? 0 : Number.parseInt(page.cursor, 10);
      if (!Number.isInteger(offset) || offset < 0) {
        throw new GateError("bad-input", "the cursor is not valid");
      }
      const reports = await all();
      return {
        items: reports.slice(offset, offset + limit),
        nextCursor: offset + limit < reports.length ? String(offset + limit) : null,
      };
    },

    async get(id) {
      const r = await store.get<AgentReportRecord>("agent-report", id);
      if (!r) throw new GateError("not-found", `no such report: ${id}`);
      return r;
    },

    writeDigest,

    jobServices: () => ({
      writeDigest: async (input: DigestJobInput): Promise<DigestWritten> => {
        const r = await writeDigest(
          { kind: "system" },
          {
            ...(input.periodStart ? { start: new Date(input.periodStart) } : {}),
            ...(input.periodEnd ? { end: new Date(input.periodEnd) } : {}),
            ...(input.sections ? { sections: input.sections } : {}),
          },
        );
        return {
          reportId: r.id,
          sections: r.sections.map((s) => ({
            id: s.id,
            facts: s.facts.length,
            omitted: s.omitted,
          })),
          note: r.note,
        };
      },
    }),
  };
};
