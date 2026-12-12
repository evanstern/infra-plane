// The body of GET /api/drills and list_drills (spec 049).
import type { DrillsResponse } from "@infra-plane/contracts";
import { isRequired, loginOfCheck, summaryOfCheck } from "./checks.js";
import type { DrillService } from "./service.js";

export const drillsResponseOf = async (
  drills: DrillService,
  subject?: string,
): Promise<DrillsResponse> => {
  // A subject of a kind with no adapter reads as not configured (spec 082): only IP_DRILL_ARCHIVE
  // set means VM pages say so while service pages work, and the reverse.
  const kinds = drills.kinds?.();
  if (kinds && subject?.startsWith("service:") && !kinds.archive) return NO_DRILLS;
  if (kinds && subject?.startsWith("vm:") && !kinds.vm) return NO_DRILLS;
  const [listed, leftovers] = await Promise.all([drills.list(subject), drills.leftovers()]);
  return {
    configured: true,
    declared: drills
      .declared()
      .filter((d) => subject === undefined || d.subject === subject)
      .map((d) => ({
        subject: d.subject,
        bootTimeoutSec: d.bootTimeoutSec,
        files: d.files.map((f) => (f.sha256 === undefined ? { path: f.path } : { ...f })),
        checks: (d.checks ?? []).map((c) => ({
          kind: c.kind,
          summary: summaryOfCheck(c),
          login: loginOfCheck(c),
          required: isRequired(c),
        })),
      })),
    drills: [...listed.drills],
    leftovers: leftovers.map((l) => ({
      targetId: l.targetId,
      label: l.label,
      planId: l.planId,
      at: l.at === null ? null : l.at.toISOString(),
    })),
  };
};

/** The body when drills are not configured. */
export const NO_DRILLS: DrillsResponse = {
  configured: false,
  declared: [],
  drills: [],
  leftovers: [],
};
