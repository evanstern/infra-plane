// Starting an investigation of a subject (spec 053 D2, D3): resolves what infra-plane knows about
// it (an inbox item's title and evidence, or just an entity reference) and hands that to the run
// service, which builds the task from its template. Shared by the API route and the chat
// operation, so both start the same run.
import type { Actor } from "../../domain/audit.js";
import { GateError } from "../../domain/plan.js";
import { INBOX_KINDS } from "../inbox/kinds.js";
import type { InboxService } from "../inbox/service.js";
import type { InvestigationContext } from "./investigation-task.js";
import type { AgentRunRecord, AgentRunService } from "./runs.js";

/** True when `subject` is shaped like an inbox item id: `<known kind>:<subject>`. */
export const isInboxSubject = (subject: string): boolean => {
  const i = subject.indexOf(":");
  return i > 0 && INBOX_KINDS.some((k) => k.id === subject.slice(0, i));
};

/** What the task template needs about a subject. Throws GateError not-found for an unknown item. */
export const resolveInvestigationContext = async (
  inbox: Pick<InboxService, "item">,
  subject: string,
): Promise<InvestigationContext> => {
  if (!isInboxSubject(subject)) return { contextIds: [subject] };
  const { item } = await inbox.item(subject);
  return {
    title: item.title,
    evidence: item.evidence.map((e, i) => ({
      id: `${subject}#${i + 1}`,
      fact: `${e.fact} (${e.source})`,
    })),
    contextIds: [`${item.entity.kind}:${item.entity.id}`],
  };
};

export interface InvestigateDeps {
  readonly agentRuns: Pick<AgentRunService, "startInvestigation">;
  readonly inbox: Pick<InboxService, "item">;
}

export const investigateSubject = async (
  deps: InvestigateDeps,
  actor: Actor,
  input: { readonly subject: string; readonly runtimeId?: string | undefined },
): Promise<AgentRunRecord> => {
  const subject = input.subject.trim();
  if (subject === "") throw new GateError("bad-input", "the subject must not be empty");
  const context = await resolveInvestigationContext(deps.inbox, subject);
  return deps.agentRuns.startInvestigation(actor, {
    subject,
    runtimeId: input.runtimeId,
    context,
  });
};
