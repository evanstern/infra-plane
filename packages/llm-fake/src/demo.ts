// The scripted demo model (demo stack, IP_LLM_KIND=fake). It reads the sources out of the prompt
// and writes a cited answer from them, so the handle numbers always match what was supplied.
// Judge calls get a word-overlap verdict. No network, no randomness.
import {
  type LlmCapabilities,
  type LlmProviderPort,
  type LlmStreamEnd,
  PortError,
} from "@infra-plane/core";

export interface DemoLlmOptions {
  /** Pause before each answer sentence, so sentences arrive one at a time. Default 400. */
  readonly answerDelayMs?: number;
  /** Pause before each judge verdict, so chips show "checking" first. Default 250. */
  readonly judgeDelayMs?: number;
}

interface PromptSource {
  readonly handle: string;
  readonly kind: "document" | "live";
  /** The source's name, for example `docs` or `history`. */
  readonly source: string;
  readonly title: string;
  readonly text: string;
}

const HEADER =
  /^\[(S\d+)\] kind=(document|live) source=(\S+) title=("(?:[^"\\]|\\.)*") version=\S*\n([\s\S]*)$/;

/** Sources and question out of the user message built by the core's answer prompt. */
const readPrompt = (user: string): { sources: PromptSource[]; question: string } => {
  const split = user.lastIndexOf("\n\nQuestion: ");
  const question = split >= 0 ? user.slice(split + "\n\nQuestion: ".length) : user;
  const body = split >= 0 ? user.slice(0, split).replace(/^Sources:\n\n/, "") : "";
  const sources: PromptSource[] = [];
  for (const block of body.split(/\n\n(?=\[S\d+\] kind=)/)) {
    const m = HEADER.exec(block);
    if (!m) continue;
    sources.push({
      handle: m[1] as string,
      kind: m[2] as "document" | "live",
      source: m[3] as string,
      title: JSON.parse(m[4] as string) as string,
      text: m[5] as string,
    });
  }
  return { sources, question };
};

const num = (handle: string): number => Number(handle.slice(1));
const list = (names: readonly string[]): string =>
  names.length <= 1
    ? (names[0] ?? "")
    : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

/** Rows of the live inventory: "name | vmid 1 | node node-a | status running | ...". */
const liveRows = (s: PromptSource): { name: string; node: string; status: string }[] =>
  s.text.split("\n").flatMap((line) => {
    const node = /\| node (\S+) \|/.exec(line)?.[1];
    const status = /\| status (\S+) \|/.exec(line)?.[1];
    const name = line.split(" | ")[0]?.trim();
    return node && status && name ? [{ name, node, status }] : [];
  });

/** The live source that says where VM `name` runs, and the node it names: a VM sheet or an inventory row. */
const liveNodeOf = (
  name: string,
  live: readonly PromptSource[],
): { handle: string; node: string } | null => {
  for (const s of live) {
    const sheet = /^VM (\S+) \(vmid \d+\) on node (\S+)/m.exec(s.text);
    if (sheet?.[1] === name && sheet[2]) return { handle: s.handle, node: sheet[2] };
  }
  for (const s of live) {
    const row = liveRows(s).find((r) => r.name === name);
    if (row) return { handle: s.handle, node: row.node };
  }
  return null;
};

const firstSentence = (text: string): string =>
  (text.split(/(?<=\.)\s/)[0] ?? text).trim().replace(/\.$/, "");
const lastSentence = (text: string): string =>
  (
    text
      .trim()
      .split(/(?<=\.)\s/)
      .pop() ?? text
  )
    .trim()
    .replace(/\.$/, "");

/** The sentences of the answer, markers included. Null: the model declines. */
export const demoAnswer = (question: string, sources: readonly PromptSource[]): string[] | null => {
  const q = question.toLowerCase();
  const byHandle = (a: PromptSource, b: PromptSource) => num(a.handle) - num(b.handle);
  // Commits and pull requests of the history source (spec 070) are cited only by a why-question.
  const history = sources.filter((s) => s.kind === "document" && s.source === "history");
  const docs = sources
    .filter((s) => s.kind === "document" && s.source !== "history")
    .sort(byHandle);
  const live = sources.filter((s) => s.kind === "live");

  // Declines although sources were found.
  if (/\bowner\b|\bowns\b/.test(q)) return null;

  // A claim the cited source does not support: level 3 marks it unsupported.
  if (/\bgpu\b/.test(q) && sources[0]) {
    return [`demo-web has a dedicated GPU attached [${sources[0].handle}].`];
  }

  // The roster document names a node that live state contradicts: one sentence with both sides
  // and the disagreement marker (spec 069 D4).
  if (/\broster\b/.test(q)) {
    const rosterDoc = docs.find((d) => /\bplaces \S+ on node-[a-z0-9]+/.test(d.text));
    const places = rosterDoc ? /\bplaces (\S+) on (node-[a-z0-9]+)/.exec(rosterDoc.text) : null;
    if (rosterDoc && places) {
      const vm = places[1] as string;
      const where = liveNodeOf(vm, live);
      if (where && where.node !== places[2]) {
        return [
          `${vm} is on ${places[2]} in the roster and on ${where.node} live [${rosterDoc.handle} differs ${where.handle}].`,
        ];
      }
    }
  }

  // Why is something configured as it is: the document that records it, then the pull request
  // that changed it, each cited by its own handle (spec 070 AC 1).
  if (/\bwhy\b/.test(q) && /\bconfigured\b/.test(q)) {
    const decision = docs[0];
    const pr = history
      .filter((s) => /^Pull request #\d+/.test(s.text) && /^State: merged$/m.test(s.text))
      .sort(byHandle)[0];
    if (decision && pr) {
      const why = /^Description:\n(.*)$/m.exec(pr.text)?.[1] ?? "";
      const number = /^Pull request #(\d+)/.exec(pr.text)?.[1] ?? "";
      return [
        `${firstSentence(decision.text)} [${decision.handle}].`,
        `Pull request #${number} made the change: ${firstSentence(why)} [${pr.handle}].`,
      ];
    }
  }

  // A claim reasoned from a cited fact: the sentence the model owns carries the inference marker
  // (spec 069 D3).
  if (/\bnext\b/.test(q) && /\bbackups?\b/.test(q)) {
    const runbook = docs.find((d) => /\bnightly\b/.test(d.text));
    if (runbook) {
      const fact = (runbook.text.split(/(?<=\.)\s/).find((x) => /\bnightly\b/.test(x)) ?? "")
        .trim()
        .replace(/\.$/, "");
      return [
        `${fact} [${runbook.handle}].`,
        `So the next backups of demo-web and demo-db run at 02:00 [${runbook.handle}] [inferred].`,
      ];
    }
  }

  // A follow-up about the earlier runbook: cites the first and last document handles. When the
  // new chunk is deduplicated against the carried one (spec 021 FR-004), both are the carried
  // handle.
  if (/\bcurrent\b/.test(q) && docs.length > 0) {
    const first = docs[0] as PromptSource;
    const last = docs[docs.length - 1] as PromptSource;
    return [
      `The runbook says "${lastSentence(first.text)}" [${first.handle}].`,
      `Backups run nightly at 02:00 [${last.handle}].`,
    ];
  }

  const out: string[] = [];
  const status = /\b(running|stopped|paused)\b/.exec(q)?.[1];
  const node = /\bnode-[a-z0-9]+\b/.exec(q)?.[0];
  if (status) {
    const seen = new Set<string>();
    let cite: string | null = null;
    for (const s of live) {
      for (const r of liveRows(s)) {
        if (r.status !== status || (node && r.node !== node) || seen.has(r.name)) continue;
        seen.add(r.name);
        cite ??= s.handle;
      }
    }
    if (cite && seen.size > 0) {
      const names = [...seen];
      out.push(
        `${list(names)} ${names.length === 1 ? "is" : "are"} ${status}${node ? ` on ${node}` : ""} [${cite}].`,
      );
    }
  }
  const doc = docs[0];
  if (doc) out.push(`${firstSentence(doc.text)} [${doc.handle}].`);
  if (out.length === 0 && live[0]) {
    const line = live[0].text.split("\n")[0] ?? "";
    if (line) out.push(`${line.replace(/\.$/, "")} [${live[0].handle}].`);
  }
  return out.length > 0 ? out : null;
};

const STOP = new Set(["the", "and", "are", "was", "for", "has", "with", "that", "its"]);
const tokens = (s: string): string[] =>
  (s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => w.length >= 3 && !STOP.has(w));

/** SUPPORTED when at least 60% of the claim's words occur in the excerpt. */
export const demoVerdict = (claim: string, excerpt: string): "SUPPORTED" | "UNSUPPORTED" => {
  const have = new Set(tokens(excerpt));
  const want = tokens(claim);
  if (want.length === 0) return "SUPPORTED";
  return want.filter((w) => have.has(w)).length / want.length >= 0.6 ? "SUPPORTED" : "UNSUPPORTED";
};

/** The system prompt the core's capture drafting sends (spec 072 D1). */
const DRAFT_MARKER = "You turn a finished conversation about an infrastructure environment";

const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim();

/**
 * The scripted draft of a capture: a JSON object built from the conversation in the prompt, so the
 * demo can show the draft editor and the confirmation. The last question and answer carry it.
 */
const demoDraft = (system: string, user: string): string => {
  const conversation = user.slice(user.indexOf("Conversation:\n") + "Conversation:\n".length);
  const turns = [
    ...conversation.matchAll(
      /Question: ([^\n]*)\nAnswer: ([\s\S]*?)(?=\n\nQuestion: |\n\nFile: |$)/g,
    ),
  ];
  const last = turns[turns.length - 1];
  const question = oneLine(last?.[1] ?? "the question");
  const answer = oneLine(last?.[2] ?? "");
  const short = question.length > 80 ? `${question.slice(0, 79)}…` : question;
  const firstSentence = answer.split(/(?<=[.!?])\s/)[0] ?? answer;
  if (system.includes("Write a decision record")) {
    return JSON.stringify({
      title: `Decision: ${short}`,
      body: "",
      tags: ["demo", "decision"],
      context: question,
      options: [],
      choice: firstSentence,
      reasons: answer === firstSentence ? [] : [answer],
    });
  }
  if (system.includes("Write the new content of one runbook file")) {
    const file = /\n\nFile: ([^\n]+)/.exec(user)?.[1] ?? "runbook.md";
    const current = /Current content:\n"""\n([\s\S]*)\n"""/.exec(user)?.[1] ?? `# ${file}\n`;
    return JSON.stringify({
      title: `Runbook: ${short}`,
      body: `Adds what the conversation found about: ${question}`,
      content: `${current.trimEnd()}\n\n## Lesson from a conversation\n\n${answer || question}\n`,
    });
  }
  return JSON.stringify({
    title: `Lesson: ${short}`,
    body: answer || question,
    tags: ["demo", "lesson"],
  });
};

const pause = (ms: number, deadline: Date): Promise<void> =>
  new Promise((resolve, reject) => {
    const remaining = deadline.getTime() - Date.now();
    if (remaining <= 0 || ms >= remaining) {
      setTimeout(() => reject(new PortError("Unreachable", "deadline passed")), remaining);
      return;
    }
    setTimeout(resolve, ms);
  });

export const createDemoLlm = (options: DemoLlmOptions = {}): LlmProviderPort => {
  const answerDelay = options.answerDelayMs ?? 400;
  const judgeDelay = options.judgeDelayMs ?? 250;
  const capabilities: LlmCapabilities = {
    streaming: true,
    nativeCitations: false,
    toolCalling: false,
  };

  async function* run(
    req: Parameters<LlmProviderPort["stream"]>[0],
  ): AsyncGenerator<string, LlmStreamEnd, void> {
    const user = req.messages[req.messages.length - 1]?.content ?? "";
    if (req.purpose === "judge") {
      const m = /^Claim:\n([\s\S]*)\n\nExcerpt:\n([\s\S]*)$/.exec(user);
      await pause(judgeDelay, req.deadline);
      yield m ? demoVerdict(m[1] as string, m[2] as string) : "UNSUPPORTED";
      return { stopReason: "stop" };
    }
    if (req.messages[0]?.content.includes(DRAFT_MARKER)) {
      yield demoDraft(req.messages[0].content, user);
      return { stopReason: "stop" };
    }
    const { sources, question } = readPrompt(user);
    const sentences = demoAnswer(question, sources) ?? ["NO_SUPPORTED_ANSWER"];
    for (const s of sentences) {
      await pause(answerDelay, req.deadline);
      yield `${s} `;
    }
    return { stopReason: "stop" };
  }

  return {
    capabilities: () => capabilities,
    stream: (req) => run(req),
    async complete(req) {
      let out = "";
      for await (const d of run(req)) out += d;
      return out;
    },
  };
};
