// The confirmation behind "Open draft PR" on the New VM form (spec 076 D13). `vm_propose` is a
// `record` operation: its confirm card (file diff, speculative plan, cloud-init preview, note)
// lives on a conversation answer and is settled by the existing confirm, cancel and settled-link
// flow (spec 040). The assistant proposes it inside a conversation; the form has none, so this
// makes a one-turn conversation owned by the operator who pressed the button and puts the pending
// confirmation on its answer. Nothing is written to the forge here: the preview only reads and
// plans speculatively. Operator only.
import type { CaptureSubmitResponse } from "@infra-plane/contracts";
import {
  ANSWER_SCHEMA_VERSION,
  type AnswerRecord,
  type ConfirmationRecord,
  type ConversationRecord,
} from "../../domain/answer.js";
import { type Actor, actorKeyOf } from "../../domain/audit.js";
import { newId } from "../../domain/ids.js";
import { isPortError } from "../../ports/errors.js";
import type { RecordStorePort } from "../../ports/record-store.js";
import { CONFIRMATION_TTL_MS, confirmationExtras, confirmationView } from "../confirmation-view.js";
import { VM_PROPOSE_OPERATION_ID } from "../operations/provisioning.js";
import type { OperationRegistry } from "../operations/registry.js";
import { OperationRefusal, type OperationServices } from "../operations/types.js";
import { QaError } from "../qa.js";

export interface VmProposerOptions {
  readonly store: RecordStorePort;
  readonly registry: OperationRegistry;
  readonly services: () => OperationServices;
  readonly clock: () => Date;
}

export interface VmProposer {
  /** Prepares the confirm card for a new VM; the answer it sits on settles it. */
  propose(
    actor: Actor,
    input: { readonly profile: string; readonly values: Readonly<Record<string, unknown>> },
  ): Promise<CaptureSubmitResponse>;
}

const oneLine = (s: string): string => s.replace(/\s+/g, " ").trim();

export const createVmProposer = (opts: VmProposerOptions): VmProposer => {
  const { store, registry, clock } = opts;
  return {
    async propose(actor, input) {
      if (actor.kind !== "operator") {
        throw new QaError("forbidden", "only an operator can propose a VM");
      }
      const services = opts.services();
      if (!services.provisioning) throw new QaError("bad-input", "provisioning is not configured");
      const op = registry.get(VM_PROPOSE_OPERATION_ID);
      if (!op?.preview || op.effect !== "record") {
        throw new QaError("bad-input", "proposing a VM is not available");
      }
      const conversationId = newId("conversation");
      const parsed = op.input.safeParse({
        profile: input.profile,
        values: input.values,
        conversationId,
      });
      if (!parsed.success)
        throw new QaError("bad-input", "the profile or the values are not valid");
      let preview: Awaited<ReturnType<NonNullable<typeof op.preview>>>;
      try {
        preview = await op.preview({ services, actor }, parsed.data);
      } catch (err) {
        if (err instanceof OperationRefusal) {
          throw new QaError(
            err.code === "not-found"
              ? "not-found"
              : err.code === "forbidden"
                ? "forbidden"
                : "bad-input",
            err.detail,
          );
        }
        if (isPortError(err)) throw new QaError("bad-input", "the target could not be read");
        throw err;
      }
      const at = clock();
      const question = oneLine(`Open a draft pull request for a new VM through ${input.profile}`);
      const actorKey = actorKeyOf(actor);
      const answerId = newId("answer");
      const confirmation: ConfirmationRecord = {
        id: newId("confirmation"),
        callId: "provisioning:propose",
        operation: op.id,
        input: parsed.data,
        summary: oneLine(preview.summary).slice(0, 300),
        records: preview.records.map((r) => ({
          kind: r.kind,
          id: r.id,
          label: oneLine(r.label),
          ...(r.state === undefined ? {} : { state: r.state }),
        })),
        reasonRequired: preview.reasonRequired,
        state: "pending",
        requestedAt: at.toISOString(),
        expiresAt: new Date(at.getTime() + CONFIRMATION_TTL_MS).toISOString(),
        reason: null,
        settledAt: null,
        ...confirmationExtras(preview),
      };
      const conversation: ConversationRecord = {
        id: conversationId,
        version: 1,
        createdAt: at,
        actorKey,
        actor,
        lastTurn: 1,
        lastHandle: 0,
        runningAnswerId: null,
        firstQuestion: question.slice(0, 200),
        lastTurnAt: at.toISOString(),
      };
      const answer: AnswerRecord = {
        id: answerId,
        version: 1,
        createdAt: at,
        schema: ANSWER_SCHEMA_VERSION,
        conversationId,
        turn: 1,
        actorKey,
        actor,
        question,
        state: "answered",
        sources: { routed: [], timedOut: [], failed: [] },
        handles: [],
        sentences: [],
        retracted: false,
        abstainReason: null,
        level3: "finished",
        finishedAt: at.toISOString(),
        cutOff: false,
        budgetSkipped: [],
        confirmation,
      };
      await store.transact(async (tx) => {
        await tx.put("conversation", conversation);
        await tx.put("answer", answer);
      });
      return { answerId, confirmation: confirmationView(confirmation) };
    },
  };
};
