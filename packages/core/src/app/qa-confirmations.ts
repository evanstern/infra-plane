// Confirm, cancel and undo of a record write the assistant asked for (spec 040, ADR-0022 item 6).
//
// The tool phase never runs a `record` operation: it stores a pending confirmation on the answer.
// Here the operator who asked settles it.
//   confirm  claims the confirmation, then runs the operation through invokeOperation (surface ui,
//            via assistant, the reason on the audit entries); a reason is required when the
//            preview said so.
//   cancel   settles it with nothing written and nothing audited.
//   undo     runs the declared inverse; both writes are in the audit log.
// Only the operator whose conversation it is may settle it; an agent or another operator is refused.
import type { ConfirmationView } from "@infra-plane/contracts";
import type { AnswerRecord, ConfirmationRecord } from "../domain/answer.js";
import { type Actor, actorKeyOf } from "../domain/audit.js";
import { parseId } from "../domain/ids.js";
import { isPortError } from "../ports/errors.js";
import type { RecordStorePort } from "../ports/record-store.js";
import { confirmationView } from "./confirmation-view.js";
import { invokeOperation } from "./operations/invoke.js";
import type { OperationRegistry } from "./operations/registry.js";
import type { OperationServices } from "./operations/types.js";
import { QaError } from "./qa.js";
import { getAnswerRecord } from "./qa-records.js";

export interface QaConfirmationsOptions {
  readonly store: RecordStorePort;
  /** Every operation a confirmation may name, including the inverses. */
  readonly registry: OperationRegistry;
  readonly services: () => OperationServices;
  readonly clock: () => Date;
}

export interface QaConfirmations {
  confirm(
    actor: Actor,
    answerId: string,
    confirmationId: string,
    input?: { readonly reason?: string },
  ): Promise<ConfirmationView>;
  cancel(actor: Actor, answerId: string, confirmationId: string): Promise<ConfirmationView>;
  undo(actor: Actor, answerId: string, confirmationId: string): Promise<ConfirmationView>;
}

/** A settled link is a path of this app, or an https URL, or a knowledge URN (shown, not followed). */
const settledLinkOk = (href: string): boolean =>
  href.startsWith("/") || /^https?:\/\//.test(href) || href.startsWith("urn:infra-plane:");

export const createQaConfirmations = (opts: QaConfirmationsOptions): QaConfirmations => {
  const { store, clock, registry } = opts;

  /** The answer and its confirmation, after the actor check. */
  const load = async (
    actor: Actor,
    answerId: string,
    confirmationId: string,
  ): Promise<{ answer: AnswerRecord; confirmation: ConfirmationRecord }> => {
    if (parseId(answerId)?.type !== "answer") throw new QaError("not-found", "no such answer");
    const answer = await getAnswerRecord(store, answerId);
    const confirmation = answer?.confirmation;
    if (!answer || !confirmation || confirmation.id !== confirmationId) {
      throw new QaError("not-found", "no such confirmation");
    }
    if (actor.kind !== "operator" || actorKeyOf(actor) !== answer.actorKey) {
      throw new QaError("forbidden", "only the operator who asked can settle this confirmation");
    }
    return { answer, confirmation };
  };

  /**
   * Moves the confirmation from `from` to the patched state, once. Re-reads on a version conflict
   * (the level-3 judge also writes the record) and refuses when the state is no longer `from`.
   */
  const settle = async (
    answerId: string,
    from: ConfirmationRecord["state"],
    patch: Partial<ConfirmationRecord>,
  ): Promise<ConfirmationRecord> => {
    for (let attempt = 0; ; attempt++) {
      const cur = await getAnswerRecord(store, answerId);
      const c = cur?.confirmation;
      if (!cur || !c) throw new QaError("not-found", "no such confirmation");
      if (c.state !== from) {
        throw new QaError("not-pending", `the confirmation is ${c.state}, not ${from}`);
      }
      const next: ConfirmationRecord = { ...c, ...patch };
      try {
        await store.compareAndSet("answer", answerId, cur.version, {
          ...cur,
          version: cur.version + 1,
          confirmation: next,
        });
        return next;
      } catch (e) {
        if (!isPortError(e, "VersionConflict") || attempt >= 3) throw e;
      }
    }
  };

  /** A confirm whose write did not happen: nothing was written, and the line says why. */
  const fail = (answerId: string, message: string) =>
    settle(answerId, "confirmed", {
      state: "failed",
      message,
      settledAt: clock().toISOString(),
    });

  const confirm: QaConfirmations["confirm"] = async (actor, answerId, confirmationId, input) => {
    const { answer, confirmation } = await load(actor, answerId, confirmationId);
    if (confirmation.state !== "pending") {
      throw new QaError("not-pending", `the confirmation is ${confirmation.state}, not pending`);
    }
    if (clock().getTime() >= Date.parse(confirmation.expiresAt)) {
      throw new QaError("expired", "the confirmation expired; ask again");
    }
    const reason = input?.reason?.trim() ?? "";
    if (confirmation.reasonRequired && reason === "") {
      throw new QaError("bad-input", "a reason is required for this write");
    }
    const op = registry.get(confirmation.operation);
    if (!op || op.effect !== "record") {
      throw new QaError("bad-input", "the confirmation names no record operation");
    }
    // Claim first: a second click finds it no longer pending, so the write runs at most once.
    await settle(answerId, "pending", {
      state: "confirmed",
      reason: reason === "" ? null : reason,
      settledAt: clock().toISOString(),
    });
    let message: string | null = null;
    let value: Record<string, unknown> = {};
    try {
      const out = await invokeOperation(registry, op.id, confirmation.input, {
        services: opts.services(),
        actor,
        surface: "ui",
        via: "assistant",
        conversationId: answer.conversationId,
        turnId: answer.id,
        ...(reason === "" ? {} : { reason }),
      });
      if (out.kind === "ok") value = out.value;
      else if (out.kind === "refused") message = out.detail;
      else if (out.kind === "failed") message = out.reason;
      else message = "the write could not run";
    } catch (err) {
      message = err instanceof Error ? err.message : "the write could not run";
    }
    if (message !== null) {
      return confirmationView(await fail(answerId, message));
    }
    // A write that starts a run links the run's page, so the answer can show where it went.
    const href = typeof value.href === "string" && value.href.startsWith("/") ? value.href : null;
    if (op.mark === "run" && href !== null) {
      await settle(answerId, "confirmed", { link: { href, label: "Open the run" } });
    }
    // A capture links the pull request or the entry's URN (spec 072).
    const settled = op.settledLink?.(value) ?? null;
    if (settled !== null && settledLinkOk(settled.href)) {
      await settle(answerId, "confirmed", { link: settled });
    }
    if (op.inverse) {
      const parsed = op.input.safeParse(confirmation.input);
      if (parsed.success) {
        const undo = {
          operation: op.inverse.operation,
          input: op.inverse.input(parsed.data, value),
        };
        const cur = await getAnswerRecord(store, answerId);
        if (cur?.confirmation) {
          const undoUntil =
            op.undoWindowMs === undefined
              ? {}
              : { undoUntil: new Date(clock().getTime() + op.undoWindowMs).toISOString() };
          return confirmationView(await settle(answerId, "confirmed", { undo, ...undoUntil }));
        }
      }
    }
    return confirmationView((await getAnswerRecord(store, answerId))?.confirmation ?? confirmation);
  };

  const cancel: QaConfirmations["cancel"] = async (actor, answerId, confirmationId) => {
    await load(actor, answerId, confirmationId);
    return confirmationView(
      await settle(answerId, "pending", { state: "cancelled", settledAt: clock().toISOString() }),
    );
  };

  const undo: QaConfirmations["undo"] = async (actor, answerId, confirmationId) => {
    const { answer, confirmation } = await load(actor, answerId, confirmationId);
    if (confirmation.state !== "confirmed" || !confirmation.undo) {
      throw new QaError("not-pending", "there is nothing to undo");
    }
    if (
      confirmation.undoUntil !== undefined &&
      clock().getTime() >= Date.parse(confirmation.undoUntil)
    ) {
      throw new QaError("expired", "Undo is no longer offered; remove the entry where it lives");
    }
    const inverse = registry.get(confirmation.undo.operation);
    // Undo runs a record write only; an inverse of any other effect never runs from here.
    if (!inverse || inverse.effect !== "record") {
      throw new QaError("bad-input", "the undo names no record operation");
    }
    // Claim first, as confirm does.
    const settledAt = clock().toISOString();
    const claimed = await settle(answerId, "confirmed", { state: "undone", settledAt });
    let message: string | null = null;
    try {
      const out = await invokeOperation(registry, inverse.id, confirmation.undo.input, {
        services: opts.services(),
        actor,
        surface: "ui",
        via: "assistant",
        conversationId: answer.conversationId,
        turnId: answer.id,
        reason: `undo of ${confirmation.operation}`,
      });
      if (out.kind === "refused") message = out.detail;
      else if (out.kind === "failed") message = out.reason;
      else if (out.kind !== "ok") message = "the undo could not run";
    } catch (err) {
      message = err instanceof Error ? err.message : "the undo could not run";
    }
    if (message === null) return confirmationView(claimed);
    // The undo did not run: the write stands, and the line says why.
    return confirmationView(
      await settle(answerId, "undone", {
        state: "confirmed",
        settledAt: confirmation.settledAt,
        message,
      }),
    );
  };

  return { confirm, cancel, undo };
};
