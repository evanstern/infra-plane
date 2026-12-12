// The fix pull requests an agent run opened (spec 117 D10), read from settled
// `forge_open_fix_pr` audit entries whose target names the run. The audit store matches only
// top-level fields, so the run is matched after the read; the page cap bounds the scan.
import type { RunPullRequestView } from "@infra-plane/contracts";
import type { AuditEntry } from "../domain/audit.js";
import type { RecordStorePort } from "../ports/record-store.js";
import { OPEN_FIX_PR_OPERATION_ID } from "./operations/fix-pr.js";

const PAGE = 100;
const MAX_PAGES = 50;

const text = (v: unknown): string => (typeof v === "string" ? v : "");

export const listRunPullRequests = async (
  store: RecordStorePort,
  runId: string,
): Promise<RunPullRequestView[]> => {
  const out: RunPullRequestView[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const res = await store.query<AuditEntry>(
      "audit",
      { where: { tool: OPEN_FIX_PR_OPERATION_ID, outcome: "succeeded" } },
      cursor === undefined ? { limit: PAGE } : { limit: PAGE, cursor },
    );
    for (const e of res.items) {
      const t = e.target ?? {};
      if (t.runId !== runId || typeof t.prUrl !== "string") continue;
      const args = (e.args ?? {}) as Record<string, unknown>;
      out.push({
        title: text(args.title),
        repo: text(t.repo),
        kind: text(args.kind),
        number: typeof t.prNumber === "number" ? t.prNumber : 0,
        url: t.prUrl,
        at: new Date(e.at).toISOString(),
      });
    }
    if (res.nextCursor === null) break;
    cursor = res.nextCursor;
  }
  return out.sort((a, b) => b.at.localeCompare(a.at));
};
