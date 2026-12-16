// Report records as the contract package's wire shapes (spec 054).
import type {
  AgentReportList,
  AgentReportSummaryView,
  AgentReportView,
  ReportSection,
} from "@infra-plane/contracts";
import type { PageResult } from "../../ports/record-store.js";
import type { AgentReportRecord } from "./service.js";

const iso = (d: Date | string): string => (d instanceof Date ? d : new Date(d)).toISOString();

const sectionView = (s: ReportSection): ReportSection => ({
  ...s,
  facts: s.facts.map((f) => ({ ...f })),
  overview: s.overview.map((o) => ({ text: o.text, citations: [...o.citations] })),
});

export const agentReportView = (r: AgentReportRecord): AgentReportView => ({
  id: r.id,
  kind: r.kind,
  schemaVersion: r.schemaVersion,
  period: { ...r.period },
  sections: r.sections.map(sectionView),
  model: r.model,
  note: r.note,
  createdBy: r.createdBy as AgentReportView["createdBy"],
  createdAt: iso(r.createdAt),
  version: r.version,
});

export const agentReportSummaryView = (r: AgentReportRecord): AgentReportSummaryView => ({
  id: r.id,
  kind: r.kind,
  period: { ...r.period },
  counts: r.sections.map((s) => ({ id: s.id, total: s.facts.length + s.omitted })),
  headline: r.sections.flatMap((s) => s.facts)[0]?.text ?? null,
  model: r.model,
  note: r.note,
  createdAt: iso(r.createdAt),
});

export const agentReportListView = (page: PageResult<AgentReportRecord>): AgentReportList => ({
  reports: page.items.map(agentReportSummaryView),
  nextCursor: page.nextCursor,
});
