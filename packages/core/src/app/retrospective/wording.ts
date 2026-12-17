// Wording a finding (spec 177 D4). T002 ships the fixed template only; the model wording lands
// with T003.
import type { Finding } from "./types.js";

export interface WordedFinding {
  readonly title: string;
  readonly body: string;
  readonly by: "model" | "template";
  /** The guard flagged or blocked the wording (D5). */
  readonly flagged: boolean;
  readonly reasons: readonly string[];
}

export type RetroWording = (finding: Finding) => Promise<WordedFinding> | WordedFinding;

/** The code-built title and body of the finding, as its miner wrote them. */
export const templateWording: RetroWording = (f) => ({
  title: f.proposal.title,
  body: f.proposal.body,
  by: "template",
  flagged: false,
  reasons: [],
});
