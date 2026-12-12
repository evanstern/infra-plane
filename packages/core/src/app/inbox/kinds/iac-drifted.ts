// iac.drifted (spec 073, SPEC 7.3): an IaC workspace whose real state differs from its recorded
// state, from the latest scheduled drift check that succeeded. Can wait a week; one item per drifted
// workspace. The evidence names resource addresses, actions and attribute names, never a value. The
// action opens the Drift report's Infrastructure section. Nothing here applies anything: IaC drift
// is never reconciled, only the operator acts on it.
import type { IacWorkspaceFinding } from "@infra-plane/contracts";
import { type EvidenceRow, fingerprintOf, type InboxItem } from "../../../domain/inbox.js";
import type { InboxKind } from "../types.js";

const INFRA_REPORT = {
  label: "Drift report",
  href: "/estate/reports/drift#infrastructure",
} as const;

const factOf = (r: IacWorkspaceFinding["resources"][number]): string => {
  const names = r.attributes.length === 0 ? "" : ` (${r.attributes.join(", ")})`;
  return `${r.addr}: ${r.action}${names}`;
};

export const iacDrifted: InboxKind = {
  id: "iac.drifted",
  group: "this-week",
  collect: (ctx) => {
    const check = ctx.driftCheck;
    if (!check) return [];
    const at = new Date(check.finishedAt);
    return check.workspaces
      .filter((w) => w.state === "drifted")
      .map((w): InboxItem => {
        const evidence: EvidenceRow[] =
          w.resources.length === 0
            ? [
                {
                  fact: "The plan found drift but gave no details",
                  source: `iac: ${w.id}`,
                  at,
                  stale: false,
                },
              ]
            : w.resources.map((r) => ({
                fact: factOf(r),
                source: `iac: ${w.id}`,
                at,
                stale: false,
              }));
        return {
          id: `iac.drifted:${w.id}`,
          kind: "iac.drifted",
          group: "this-week",
          pill: { family: "Drift", state: "drifted" },
          title: `Infrastructure workspace ${w.id} differs from its recorded state`,
          entity: { kind: "iac-workspace", id: w.id, name: w.id, href: INFRA_REPORT.href },
          since: null,
          sinceWord: "found",
          deadline: null,
          rankReason: `This week: the ${w.id} workspace has ${
            w.resources.length === 0
              ? "resources"
              : `${w.resources.length} resource${w.resources.length === 1 ? "" : "s"}`
          } that no longer match what its tool recorded; the next check may change that.`,
          fingerprint: fingerprintOf([
            "iac.drifted",
            w.id,
            ...w.resources.map((r) => [r.addr, r.action, ...r.attributes]),
          ]),
          action: { label: "Open the Infrastructure section", href: INFRA_REPORT.href },
          secondary: null,
          evidence,
          report: INFRA_REPORT,
          note: "Infrastructure drift is not reconciled from here; a change to it is the operator's.",
        };
      });
  },
};
