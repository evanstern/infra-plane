// Shared reading for the miners (spec 177): the assistant turns a window touched, and their answer
// records. A turn is known to the window only through an audit row that carries its `turnId`, so
// that row is the evidence a finding cites. Reads only; nothing here writes.
import { type AnswerRecord, parseAnswerRecord } from "../../../domain/answer.js";
import type { AuditEntry } from "../../../domain/audit.js";
import type { AuditWindow, EvidenceRef, MinerContext } from "../types.js";

export interface WindowTurn {
  readonly turnId: string;
  readonly answer: AnswerRecord;
  /** The turn's audit rows in the window, oldest first. */
  readonly rows: readonly AuditEntry[];
}

export const refOf = (r: AuditEntry): EvidenceRef => ({ seq: r.seq, hash: r.hash });

/** The turns with at least one assistant audit row in the window, with their answer records. */
export const windowTurns = async (
  window: AuditWindow,
  ctx: Pick<MinerContext, "records">,
): Promise<WindowTurn[]> => {
  const byTurn = new Map<string, AuditEntry[]>();
  for (const r of window.rows) {
    if (r.via !== "assistant" || r.turnId === undefined) continue;
    const list = byTurn.get(r.turnId);
    if (list) list.push(r);
    else byTurn.set(r.turnId, [r]);
  }
  const out: WindowTurn[] = [];
  for (const [turnId, rows] of byTurn) {
    const raw = await ctx.records.get("answer", turnId);
    if (raw === null) continue;
    try {
      out.push({ turnId, answer: parseAnswerRecord(raw), rows });
    } catch {
      // A record that fails its schema is not evidence of anything; skip it.
    }
  }
  return out.sort((a, b) => (a.rows[0]?.seq ?? 0) - (b.rows[0]?.seq ?? 0));
};

/** True when any evidence turn was a tainted one (D5). */
export const anyTainted = async (
  turnIds: readonly string[],
  ctx: Pick<MinerContext, "turnTainted">,
): Promise<boolean> => {
  if (!ctx.turnTainted) return false;
  for (const id of turnIds) if (await ctx.turnTainted(id)) return true;
  return false;
};
