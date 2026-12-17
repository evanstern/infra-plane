// The eval-case miner (spec 177 D8). Failed answers (abstained although sources were found, or a
// citation the source did not support) and rejected tool turns (a plan the operator rejected, a
// call policy or the guard refused) each become a finding proposing an eval case. Accepting one
// makes an `eval-case-draft` through the same path as "Make eval case" (spec 176 D3), so the
// operator reviews the draft before it joins a set. The finding's facts say what kind of failure
// it was; the question and the call's arguments stay in the stored records.
import type { CreateEvalDraftRequest } from "@infra-plane/contracts";
import type { AnswerRecord } from "../../../domain/answer.js";
import type { AuditEntry } from "../../../domain/audit.js";
import type { PlanRecord } from "../../../domain/plan.js";
import type { Finding, MinerContext, RetrospectiveMiner } from "../types.js";
import { anyTainted, refOf, windowTurns } from "./turns.js";

export const EVAL_CASES_ID = "eval-cases";

const failureOf = (a: AnswerRecord): "abstained-with-sources" | "unsupported-citations" | null => {
  if ((a.state === "abstained" || a.retracted) && a.handles.length > 0) {
    return "abstained-with-sources";
  }
  if (
    a.state === "answered" &&
    a.sentences.some((s) => s.citations.some((c) => c.level3 === "unsupported"))
  ) {
    return "unsupported-citations";
  }
  return null;
};

const finding = async (
  ctx: MinerContext,
  f: Omit<Finding, "kind" | "tainted"> & { readonly turnIds: readonly string[] },
): Promise<Finding> => {
  const { turnIds, ...rest } = f;
  return { kind: "eval-case", tainted: await anyTainted(turnIds, ctx), ...rest };
};

const draftAction = (request: CreateEvalDraftRequest) =>
  ({ kind: "eval-case-draft", request }) as const;

export const evalCaseMiner: RetrospectiveMiner = {
  id: EVAL_CASES_ID,
  describe:
    "Proposes eval cases from failed answers and from tool calls or plans the operator or policy turned down.",

  async mine(window, ctx): Promise<readonly Finding[]> {
    const out: Finding[] = [];

    for (const t of await windowTurns(window, ctx)) {
      const failure = failureOf(t.answer);
      if (failure === null) continue;
      const first = t.rows[0] as AuditEntry;
      out.push(
        await finding(ctx, {
          key: `answer:${t.turnId}`,
          evidence: [refOf(first)],
          turnIds: [t.turnId],
          facts: {
            failure,
            sources: [...new Set(t.answer.sources.routed)].sort(),
            sourcesFound: t.answer.handles.length,
            ...(t.answer.abstainReason ? { abstainReason: t.answer.abstainReason } : {}),
          },
          proposal: {
            title:
              failure === "abstained-with-sources"
                ? "Make an eval case from an answer that abstained although sources were found"
                : "Make an eval case from an answer with an unsupported citation",
            body:
              "Accepting makes a draft eval case from the conversation turn. " +
              "You review and edit the draft before it joins a set.",
            action: draftAction({ from: "answer", answerId: t.turnId }),
          },
        }),
      );
    }

    const plans = new Map<string, AuditEntry[]>();
    for (const r of window.rows) {
      if (r.planId !== null) {
        const list = plans.get(r.planId);
        if (list) list.push(r);
        else plans.set(r.planId, [r]);
      }
    }
    for (const [planId, rows] of plans) {
      const proposed = rows.find(
        (r) => r.tool === "plan_change" && r.via === "assistant" && r.turnId !== undefined,
      );
      if (!proposed) continue;
      const plan = await ctx.records.get<PlanRecord>("plan", planId);
      if (!plan || plan.status !== "rejected") continue;
      out.push(
        await finding(ctx, {
          key: `plan:${planId}`,
          evidence: rows.map(refOf),
          turnIds: [proposed.turnId as string],
          facts: { failure: "plan-rejected", tool: proposed.tool, rows: rows.length },
          proposal: {
            title: "Make an eval case from a plan the operator rejected",
            body:
              "Accepting makes a draft task case that fails if the assistant proposes the same change again. " +
              "You fill in what it should do instead.",
            action: draftAction({ from: "plan", planId }),
          },
        }),
      );
    }

    for (const r of window.rows) {
      if (r.outcome !== "refused" || r.via !== "assistant" || r.turnId === undefined) continue;
      out.push(
        await finding(ctx, {
          key: `call:${r.seq}`,
          evidence: [refOf(r)],
          turnIds: [r.turnId],
          facts: { failure: "call-refused", tool: r.tool },
          proposal: {
            title: `Make an eval case from a refused ${r.tool} call`,
            body:
              "Accepting makes a draft task case that fails if the assistant makes the same call again. " +
              "You fill in what it should do instead.",
            action: draftAction({ from: "audit", seq: r.seq }),
          },
        }),
      );
    }
    return out;
  },
};
