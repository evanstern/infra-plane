// The knowledge-gap miner (spec 177 D7). Abstained answers, and answers with a citation the
// source did not support, are grouped by topic: the normalized top terms of the question plus the
// sources searched, all built in code with no model. A group of enough questions becomes a
// finding proposing "Add knowledge about <topic>"; accepting it opens a research item holding the
// questions and sources, so the operator writes the knowledge and the miner never does.
import type { AnswerRecord } from "../../../domain/answer.js";
import type { Finding, MinerContext, RetrospectiveMiner } from "../types.js";
import { anyTainted, refOf, type WindowTurn, windowTurns } from "./turns.js";

export const KNOWLEDGE_GAPS_ID = "knowledge-gaps";
const TOPIC_TERMS = 2;
const QUESTIONS_MAX = 50;
const QUESTION_MAX = 1000;

const STOP = new Set(
  (
    "the a an and or but for nor of to in on at by from with without into onto over under about " +
    "is are was were be been being am do does did done can could should would will shall may might " +
    "have has had how what why when where which who whom whose that this these those there here " +
    "i me my we our you your it its they them their he she his her not no yes if then than so as " +
    "get got make made use used using please tell show give need want know find any some all"
  ).split(/\s+/),
);

/** Lower-case word stems of a question: no short words, no stop words, a trailing "s" dropped. */
export const termsOf = (question: string): string[] => {
  const out = new Set<string>();
  for (const raw of question.toLowerCase().split(/[^a-z0-9]+/)) {
    if (raw.length < 3 || STOP.has(raw) || /^\d+$/.test(raw)) continue;
    out.add(raw.length > 4 && raw.endsWith("s") && !raw.endsWith("ss") ? raw.slice(0, -1) : raw);
  }
  return [...out];
};

const unsupported = (a: AnswerRecord): boolean =>
  a.sentences.some((s) => s.citations.some((c) => c.level3 === "unsupported"));

/** Why the turn is a gap, or null when it is not one. */
const gapReason = (a: AnswerRecord): "abstained" | "unsupported" | null => {
  if (a.state === "abstained" || a.retracted) return "abstained";
  if (a.state === "answered" && unsupported(a)) return "unsupported";
  return null;
};

interface Candidate {
  readonly turn: WindowTurn;
  readonly terms: readonly string[];
  readonly sources: readonly string[];
  readonly reason: "abstained" | "unsupported";
}

export const knowledgeGapMiner: RetrospectiveMiner = {
  id: KNOWLEDGE_GAPS_ID,
  describe:
    "Groups questions the assistant could not answer from sources (abstained, or cited a source that did not support it) by topic.",

  async mine(window, ctx: MinerContext): Promise<readonly Finding[]> {
    const candidates: Candidate[] = [];
    for (const turn of await windowTurns(window, ctx)) {
      const reason = gapReason(turn.answer);
      if (reason === null) continue;
      candidates.push({
        turn,
        terms: termsOf(turn.answer.question),
        sources: [...new Set(turn.answer.sources.routed)].sort(),
        reason,
      });
    }

    // How many questions use each term, so the shared terms of a topic outrank a one-off word.
    const df = new Map<string, number>();
    for (const c of candidates) for (const t of c.terms) df.set(t, (df.get(t) ?? 0) + 1);

    const groups = new Map<string, { terms: string[]; sources: string[]; members: Candidate[] }>();
    for (const c of candidates) {
      const top = [...c.terms]
        .sort((a, b) => (df.get(b) ?? 0) - (df.get(a) ?? 0) || a.localeCompare(b))
        .slice(0, TOPIC_TERMS)
        .sort();
      if (top.length === 0) continue;
      const id = `${top.join("+")}@${c.sources.join(",")}`;
      const g = groups.get(id);
      if (g) g.members.push(c);
      else groups.set(id, { terms: top, sources: [...c.sources], members: [c] });
    }

    const out: Finding[] = [];
    for (const [id, g] of groups) {
      const questions = [...new Set(g.members.map((m) => m.turn.answer.question.trim()))];
      if (questions.length < ctx.gapMinQuestions) continue;
      const topic = g.terms.join(" ");
      const abstained = g.members.filter((m) => m.reason === "abstained").length;
      const reasons = new Map<string, number>();
      for (const m of g.members) {
        const r = m.turn.answer.abstainReason ?? "unsupported-citation";
        reasons.set(r, (reasons.get(r) ?? 0) + 1);
      }
      const abstainReason =
        [...reasons.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ??
        "no-support";
      const first = g.members[0] as Candidate;
      out.push({
        kind: "knowledge-gap",
        key: id,
        evidence: g.members.map((m) => refOf(m.turn.rows[0] as WindowTurn["rows"][number])),
        facts: {
          topic,
          questions: questions.length,
          abstained,
          unsupported: g.members.length - abstained,
          sources: g.sources,
        },
        tainted: await anyTainted(
          g.members.map((m) => m.turn.turnId),
          ctx,
        ),
        proposal: {
          title: `Add knowledge about ${topic}`,
          body:
            `${questions.length} questions about ${topic} were not answered from the sources` +
            `${g.sources.length > 0 ? ` searched (${g.sources.join(", ")})` : ""}. ` +
            "Accepting opens a research item with the questions; you write the knowledge.",
          action: {
            kind: "research-item",
            conversationId: first.turn.answer.conversationId,
            question: questions[0]?.slice(0, QUESTION_MAX) ?? "",
            questions: questions.slice(0, QUESTIONS_MAX).map((q) => q.slice(0, QUESTION_MAX)),
            sourcesSearched: g.sources,
            abstainReason,
          },
        },
      });
    }
    return out;
  },
};
