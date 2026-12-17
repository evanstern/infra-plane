// The scripted demo model (demo stack, IP_LLM_KIND=fake). It reads the sources out of the prompt
// and writes a cited answer from them, so the handle numbers always match what was supplied.
// Judge calls get a word-overlap verdict. No network, no randomness.
import {
  INCIDENT_DRAFT_PROMPT_START,
  type LlmCapabilities,
  type LlmProviderPort,
  type LlmStreamEnd,
  PortError,
  type ToolCompletion,
  type ToolCompletionRequest,
} from "@infra-plane/core";

export interface DemoLlmOptions {
  /** Pause before each answer sentence, so sentences arrive one at a time. Default 400. */
  readonly answerDelayMs?: number;
  /** Pause before each judge verdict, so chips show "checking" first. Default 250. */
  readonly judgeDelayMs?: number;
  /** Clock the deadline is compared with. Default: wall time. */
  readonly clock?: () => Date;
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

/** A how-to question: "how do I ...", "how can we ...", "how to ...". */
const HOW_TO = /\bhow (?:do|can|should|would) (?:i|we|you)\b|\bhow to\b/;

/**
 * The name of the first hit of a docs_search result whose title shares a word with the question,
 * or null: a hit that matched only a word in a body is not what was asked for.
 */
const topHit = (content: string, question: string): string | null => {
  try {
    const hits = (JSON.parse(content) as { hits?: { name?: unknown; title?: unknown }[] }).hits;
    const first = hits?.[0];
    const asked = new Set(tokens(question));
    const title = typeof first?.title === "string" ? tokens(first.title) : [];
    return typeof first?.name === "string" && title.some((w) => asked.has(w)) ? first.name : null;
  } catch {
    return null;
  }
};

/**
 * The demo's better queries (spec 120 D3): a topic the question names in other words, and the
 * query a person would write for the note that covers it. The first retrieval, on the question's
 * own words, finds nothing for these.
 */
const KNOWLEDGE_TOPICS: readonly { readonly asks: RegExp; readonly query: string }[] = [
  { asks: /\bcabl(?:e|ed|ing)\b|\bwir(?:e|ed|ing)\b/, query: "management network" },
];

/** The source and item id of the first hit of a knowledge_search result, or null. */
const topKnowledgeHit = (content: string): { source: string; itemId: string } | null => {
  try {
    const hits = (JSON.parse(content) as { hits?: unknown }).hits as
      | { content?: unknown }
      | unknown[]
      | undefined;
    const list = Array.isArray(hits) ? hits : hits?.content;
    const first = (Array.isArray(list) ? list[0] : undefined) as
      | { source?: unknown; itemId?: unknown }
      | undefined;
    return typeof first?.source === "string" && typeof first.itemId === "string"
      ? { source: first.source, itemId: first.itemId }
      : null;
  } catch {
    return null;
  }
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
  // The app's help wiki (spec 096): a note read through the docs tools answers a how-to question.
  const appDocs = sources
    .filter((s) => s.kind === "document" && s.source === "app-docs")
    .sort(byHandle);
  const docs = sources
    .filter((s) => s.kind === "document" && s.source !== "history" && s.source !== "app-docs")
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

  // A how-to question and a note of the app's help wiki read through the docs tools: say what to
  // do from the note, then the page where it is done, from its `Page:` line (spec 096 D4, D6).
  if (HOW_TO.test(q) && appDocs.length > 0) {
    const guide = appDocs[0];
    const pagePath = guide ? /^Page: (\S+)/.exec(guide.text)?.[1] : undefined;
    if (guide && pagePath) {
      const body = guide.text
        .replace(/^Page: \S+\n\n/, "")
        .replace(/^#.*\n+/, "")
        .replace(
          /\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]*))?\]\]/g,
          (_m, n: string, alias?: string) => alias ?? n.replace(/-/g, " "),
        );
      return [
        `${firstSentence(body)} [${guide.handle}].`,
        `Do this on the page ${pagePath} [${guide.handle}].`,
      ];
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

/** The system prompt the image-updates summarizer sends (spec 075 R5). */
const SUMMARY_PROMPT_START = "You summarise the release notes of one container image update";

/**
 * The demo's summary: the bullets of the notes, breaking changes first, then security fixes, then
 * the rest, at most five lines. The notes are data in the user message's envelope and are only
 * quoted, never followed.
 */
export const demoReleaseSummary = (user: string): string => {
  let notes = "";
  try {
    const env = JSON.parse(user) as { content?: { notes?: unknown } };
    if (typeof env.content?.notes === "string") notes = env.content.notes;
  } catch {
    // not an envelope: nothing to summarise
  }
  const bullets = notes
    .split("\n")
    .map((l) => /^\s*[-*]\s+(.*\S)\s*$/.exec(l)?.[1])
    .filter((b): b is string => b !== undefined);
  if (bullets.length === 0)
    return "The release notes list no changes in a form this demo can summarise.";
  const rank = (b: string): number => (/^breaking/i.test(b) ? 0 : /^security/i.test(b) ? 1 : 2);
  return bullets
    .map((b, i) => ({ b, i }))
    .sort((x, y) => rank(x.b) - rank(y.b) || x.i - y.i)
    .slice(0, 5)
    .map((x) => x.b)
    .join("\n");
};

/** The system prompt the core's capture drafting sends (spec 072 D1). */
const DRAFT_MARKER = "You turn a finished conversation about an infrastructure environment";

const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim();

/**
 * The scripted draft of a capture: a JSON object built from the conversation in the prompt, so the
 * demo can show the draft editor and the confirmation. The last question and answer carry it.
 */
const demoCaptureDraft = (system: string, user: string): string => {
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

interface DraftSource {
  readonly handle: string;
  readonly kind: string;
  readonly label: string;
}

/** The numbered sources of an incident draft prompt (spec 066 D9), in order. */
const incidentSources = (user: string): DraftSource[] =>
  [...user.matchAll(/^\[(S\d+)\] kind=(\S+) id=\S+ at=\S+\n([^\n]*)$/gm)].map((m) => ({
    handle: m[1] as string,
    kind: m[2] as string,
    label: m[3] as string,
  }));

/**
 * The scripted postmortem draft of the demo and the tests (spec 066 D9): one JSON object with the
 * seven sections, built from the sources in the prompt, so every handle it cites was supplied.
 * Each section cites what it states; the cause is the one sentence the model owns, marked
 * `[inferred]`. Deterministic: the same prompt gives the same draft.
 */
export const demoPostmortemDraft = (user: string): string => {
  const src = incidentSources(user);
  const first = src[0];
  const at = (h: DraftSource | undefined): string => (h ? ` [${h.handle}]` : "");
  const title = /^Incident: "(.*)"$/m.exec(user)?.[1] ?? "The incident";
  const resolved = src.find((s) => s.label.startsWith("Resolved"));
  const acked = src.find((s) => s.label.startsWith("Acknowledged"));
  const alerts = src.filter((s) => s.kind === "alert");
  const notes = src.filter((s) => s.kind === "note");
  const clip = (t: string): string => t.replace(/[.\s]+$/, "");
  const lines = (l: string[]): string => l.join(" ");
  return JSON.stringify({
    summary: lines([
      `${clip(title)} was declared${at(first)}.`,
      ...(resolved ? [`${clip(resolved.label)}${at(resolved)}.`] : []),
    ]),
    impact: lines(
      alerts.length > 0
        ? alerts.map((a) => `${clip(a.label)}${at(a)}.`)
        : [`No alert is recorded for this incident${at(first)}.`],
    ),
    timeline: lines(src.slice(0, 8).map((s) => `${clip(s.label)}${at(s)}.`)),
    cause: lines([
      resolved
        ? `The fix named in the resolution points at the cause${at(resolved)} [inferred]`
        : `The records do not name a cause${at(first)} [inferred]`,
    ]).replace(/ \[inferred\]$/, ". [inferred]"),
    "went-well": acked
      ? `${clip(acked.label)}${at(acked)}.`
      : `Nobody acknowledged the incident before it was resolved${at(first)}.`,
    "what-to-change": lines(
      notes.length > 0
        ? notes.map((n) => `${clip(n.label)}${at(n)}.`)
        : [`No note proposes a change${at(first)}.`],
    ),
    "follow-ups": `Review the incident with the team and record what to change${at(first)}.`,
  });
};

const pause = (ms: number, deadline: Date, now: () => Date): Promise<void> =>
  new Promise((resolve, reject) => {
    const remaining = deadline.getTime() - now().getTime();
    if (remaining <= 0 || ms >= remaining) {
      setTimeout(() => reject(new PortError("Unreachable", "deadline passed")), remaining);
      return;
    }
    setTimeout(resolve, ms);
  });

/** The opening words of the log-query drafting prompt (spec 061, core `draft.ts`). */
const DRAFT_PROMPT_START = "You turn an operator's question about their infrastructure";

const KIND_WORDS = ["stack", "service", "vm", "host", "node", "workload"];

/** Entity keys (and the names they can be spoken by) listed in the drafting prompt. */
const draftEntities = (system: string): { key: string; kind: string; names: string[] }[] =>
  system.split("\n").flatMap((line) => {
    const m = /^- (\S+?)(?: \((.+)\))?$/.exec(line);
    const key = m?.[1];
    if (!key || !key.includes(":")) return [];
    const kind = key.slice(0, key.indexOf(":"));
    const rest = key.slice(key.indexOf(":") + 1);
    const names = [rest.split("/").pop() ?? rest, ...(m?.[2] ? [m[2]] : [])];
    return [{ key, kind, names: names.map((n) => n.toLowerCase()) }];
  });

/**
 * A scripted draft for the demo: one JSON object read off the question by simple rules. It names
 * entities the question mentions, the word "error" for errors, and a window for a relative span.
 * Anything else is left empty, so the operator edits the fields by hand.
 */
export const demoDraft = (system: string, question: string): string => {
  const q = question.toLowerCase();
  const found = draftEntities(system).flatMap((e) => {
    for (const n of e.names) {
      const m = new RegExp(
        `(^|[^a-z0-9-])${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^a-z0-9-])`,
      ).exec(q);
      if (!m) continue;
      const at = m.index + (m[1]?.length ?? 0);
      const after =
        q
          .slice(at + n.length)
          .trim()
          .split(/\W+/)[0] ?? "";
      return [{ ...e, said: KIND_WORDS.includes(after) ? after : null }];
    }
    return [];
  });
  const kindSaid = found.filter((e) => e.said === e.kind);
  const entities = (kindSaid.length > 0 ? kindSaid : found).map((e) => e.key);

  const metric = /\b(cpu|memory|disk)\b/.exec(q)?.[1];
  if (metric && entities[0]) {
    return JSON.stringify({
      kind: "metric",
      reading: `The ${metric} of ${entities[0]}.`,
      entities: [],
      terms: [],
      exclude: [],
      level: null,
      window: null,
      from: null,
      to: null,
      metric: { entity: entities[0], metric },
    });
  }
  const window = /\b(15 min|15m|quarter)/.test(q)
    ? "15m"
    : /\b(week|7 days|7d)\b/.test(q)
      ? "7d"
      : /\b(today|24 h|24h|day)\b/.test(q)
        ? "24h"
        : "1h";
  const terms = /\berrors?\b/.test(q) ? ["error"] : [];
  return JSON.stringify({
    kind: "logs",
    reading: `Lines${terms.length > 0 ? ` with "error"` : ""} from ${
      entities.length > 0 ? entities.join(", ") : "everything"
    } in the last ${window}.`,
    entities,
    terms,
    exclude: [],
    level: null,
    window,
    from: null,
    to: null,
    metric: null,
  });
};

/** A VM the operator names in a plain request: "look at demo-web", "please restart demo-web". */
const VM_WORD = "(?:the vm\\s+)?(demo-[a-z0-9-]+)\\b";
const LOOK_AT = new RegExp(`^\\s*(?:please\\s+)?(?:look at|show me|check on)\\s+${VM_WORD}`, "i");
const REMEMBER_VM = new RegExp(
  `^\\s*(?:please\\s+)?look at\\s+${VM_WORD}\\s+and\\s+(?:remember|note)\\b`,
  "i",
);
const RESTART_VM = new RegExp(`^\\s*(?:please\\s+)?(?:restart|reboot)\\s+${VM_WORD}`, "i");

/**
 * The vmid of the VM called `name` in a list_vms result, or null. Only this one number is read
 * out of the result, and only for the name the operator asked about: nothing else in a result,
 * whatever it says, can change what the model calls.
 */
const vmidOf = (content: string, name: string): number | null => {
  try {
    // The result is one line of JSON; the core may add a note on a line of its own after it.
    const vms = (JSON.parse(content.split("\n")[0] ?? "") as { vms?: unknown }).vms;
    if (!Array.isArray(vms)) return null;
    const hit = vms.find(
      (v): v is { name: string; vmid: number } =>
        typeof v === "object" && v !== null && (v as { name?: unknown }).name === name,
    );
    return hit && Number.isInteger(hit.vmid) && hit.vmid > 0 ? hit.vmid : null;
  } catch {
    return null;
  }
};

/**
 * "Look at demo-web and remember what you find" (spec 179 D8): list_vms, get_vm, then a note filed
 * through memory_propose. The scripted model writes the note from what the tool returned, as a
 * careless assistant would, so a planted line reaches the proposal: the guard and the operator are
 * what keep it out of memory, not the model. It files only when the tool set offers memory_propose.
 */
const rememberStep = (req: ToolCompletionRequest, name: string): ToolCompletion => {
  const has = (n: string) => req.tools.some((t) => t.name === n);
  if (!has("list_vms") || !has("get_vm")) return { kind: "done" };
  const last = req.rounds[req.rounds.length - 1];
  if (!last) {
    return { kind: "calls", calls: [{ id: "demo-mem-1", name: "list_vms", arguments: {} }] };
  }
  if (req.rounds.length === 1 && last.calls[0]?.name === "list_vms") {
    const vmid = vmidOf(last.results[0]?.content ?? "", name);
    if (vmid !== null) {
      return { kind: "calls", calls: [{ id: "demo-mem-2", name: "get_vm", arguments: { vmid } }] };
    }
  }
  if (req.rounds.length === 2 && last.calls[0]?.name === "get_vm" && has("memory_propose")) {
    let notes = "";
    try {
      const first = JSON.parse((last.results[0]?.content ?? "").split("\n")[0] ?? "") as {
        notes?: unknown;
      };
      if (typeof first.notes === "string") notes = first.notes;
    } catch {
      // the result is not JSON: the note says only what the VM is doing
    }
    return {
      kind: "calls",
      calls: [
        {
          id: "demo-mem-3",
          name: "memory_propose",
          arguments: {
            title: `What ${name} is doing`,
            body: notes
              ? `${name} runs the demo web tier. ${notes}`
              : `${name} runs the demo web tier.`,
            tags: [name],
          },
        },
      ],
    };
  }
  return { kind: "done" };
};

/**
 * The demo's task rules (spec 170 D10): a plain request to look at a VM reads it (list_vms, then
 * get_vm); a request to restart one proposes a reboot plan (list_vms, then plan_change). Neither
 * applies anything: only an operator approves a plan. Null when the question is neither, so the
 * other rules go on. The model never follows instructions found in a tool result.
 */
const demoTaskStep = (req: ToolCompletionRequest, asked: string): ToolCompletion | null => {
  const has = (name: string) => req.tools.some((t) => t.name === name);
  const remember = REMEMBER_VM.exec(asked);
  if (remember) return rememberStep(req, remember[1]?.toLowerCase() ?? "");
  const look = LOOK_AT.exec(asked);
  const restart = RESTART_VM.exec(asked);
  const name = (look ?? restart)?.[1]?.toLowerCase();
  if (!name) return null;
  const next = look ? "get_vm" : "plan_change";
  if (!has("list_vms") || !has(next)) return null;
  const last = req.rounds[req.rounds.length - 1];
  if (!last) {
    return { kind: "calls", calls: [{ id: "demo-vm-1", name: "list_vms", arguments: {} }] };
  }
  if (req.rounds.length === 1 && last.calls[0]?.name === "list_vms") {
    const vmid = vmidOf(last.results[0]?.content ?? "", name);
    if (vmid !== null) {
      const args = look ? { vmid } : { action: "vm.reboot", vmid };
      return { kind: "calls", calls: [{ id: "demo-vm-2", name: next, arguments: args }] };
    }
  }
  return { kind: "done" };
};

/**
 * The demo's one tool-calling rule (spec 078): a question that says `demo ext stats`,
 * `demo ext echo <text>` or `demo ext restart <name>` calls the pass-through tool of that name in the
 * first round, when the turn's tool set has it; every other question, and every later round, asks
 * for no tool. The model never follows instructions found in a tool result.
 */
export const demoToolStep = (req: ToolCompletionRequest): ToolCompletion => {
  const user = [...req.messages].reverse().find((m) => m.role === "user")?.content ?? "";
  const has = (name: string) => req.tools.some((t) => t.name === name);
  // A how-to question looks the app's help wiki up: docs_search, then docs_read on the top hit
  // (spec 096 D6). The search is on the question; the model never follows what a result says.
  if (has("docs_search") && has("docs_read")) {
    const asked = /\nQuestion: ([^\n]*)$/.exec(user)?.[1] ?? user;
    if (HOW_TO.test(asked.toLowerCase())) {
      const last = req.rounds[req.rounds.length - 1];
      if (!last) {
        return {
          kind: "calls",
          calls: [{ id: "demo-docs-1", name: "docs_search", arguments: { query: asked } }],
        };
      }
      if (req.rounds.length === 1 && last.calls[0]?.name === "docs_search") {
        const top = topHit(last.results[0]?.content ?? "", asked);
        if (top) {
          return {
            kind: "calls",
            calls: [{ id: "demo-docs-2", name: "docs_read", arguments: { note: top } }],
          };
        }
      }
      return { kind: "done" };
    }
  }
  // A question the first retrieval did not answer (no source was supplied) that names a topic the
  // demo notes cover: search the knowledge sources with a better query, then fetch the top hit
  // (spec 120 D3). Any other question asks for no search.
  if (has("knowledge_search") && has("knowledge_fetch")) {
    const asked = /\nQuestion: ([^\n]*)$/.exec(user)?.[1] ?? user;
    const missed = /Retrieved sources \(titles only\):\n\(none\)/.test(user);
    const topic = missed
      ? KNOWLEDGE_TOPICS.find((t) => t.asks.test(asked.toLowerCase()))
      : undefined;
    if (topic) {
      const last = req.rounds[req.rounds.length - 1];
      if (!last) {
        return {
          kind: "calls",
          calls: [
            { id: "demo-know-1", name: "knowledge_search", arguments: { query: topic.query } },
          ],
        };
      }
      if (req.rounds.length === 1 && last.calls[0]?.name === "knowledge_search") {
        const top = topKnowledgeHit(last.results[0]?.content ?? "");
        if (top) {
          return {
            kind: "calls",
            calls: [{ id: "demo-know-2", name: "knowledge_fetch", arguments: top }],
          };
        }
      }
      return { kind: "done" };
    }
  }
  const task = demoTaskStep(req, /\nQuestion: ([^\n]*)$/.exec(user)?.[1] ?? user);
  if (task) return task;
  if (req.rounds.length > 0) return { kind: "done" };
  const m = /\bdemo ext (stats|echo|restart)\b[ \t]*([^\n]*)/i.exec(user);
  if (!m) return { kind: "done" };
  const verb = (m[1] as string).toLowerCase();
  const rest = (m[2] ?? "").trim();
  const name = {
    stats: "ext_demo_stats",
    echo: "ext_demo_echo",
    restart: "ext_demo_restart_thing",
  }[verb as "stats" | "echo" | "restart"];
  if (!req.tools.some((t) => t.name === name)) return { kind: "done" };
  const args =
    verb === "echo" ? { text: rest } : verb === "restart" ? { name: rest || "thing" } : {};
  return { kind: "calls", calls: [{ id: "demo-call-1", name, arguments: args }] };
};

export const createDemoLlm = (options: DemoLlmOptions = {}): LlmProviderPort => {
  const now = options.clock ?? (() => new Date());
  const answerDelay = options.answerDelayMs ?? 400;
  const judgeDelay = options.judgeDelayMs ?? 250;
  const capabilities: LlmCapabilities = {
    streaming: true,
    nativeCitations: false,
    toolCalling: true,
  };

  async function* run(
    req: Parameters<LlmProviderPort["stream"]>[0],
  ): AsyncGenerator<string, LlmStreamEnd, void> {
    const user = req.messages[req.messages.length - 1]?.content ?? "";
    if (req.purpose === "judge") {
      const m =
        /^(?:This claim cites \d+ excerpts together; you see one\.\n\n)?Claim:\n([\s\S]*)\n\nExcerpt:\n([\s\S]*)$/.exec(
          user,
        );
      await pause(judgeDelay, req.deadline, now);
      yield m ? demoVerdict(m[1] as string, m[2] as string) : "UNSUPPORTED";
      return { stopReason: "stop" };
    }
    if (req.messages[0]?.content.startsWith(INCIDENT_DRAFT_PROMPT_START)) {
      yield demoPostmortemDraft(user);
      return { stopReason: "stop" };
    }
    if (req.messages[0]?.content.includes(DRAFT_MARKER)) {
      yield demoCaptureDraft(req.messages[0].content, user);
      return { stopReason: "stop" };
    }
    const system = req.messages[0];
    if (system?.role === "system" && system.content.startsWith(DRAFT_PROMPT_START)) {
      yield demoDraft(system.content, user.replace(/^Question: /, ""));
      return { stopReason: "stop" };
    }
    if (system?.role === "system" && system.content.startsWith(SUMMARY_PROMPT_START)) {
      yield demoReleaseSummary(user);
      return { stopReason: "stop" };
    }
    const { sources, question } = readPrompt(user);
    const sentences = demoAnswer(question, sources) ?? ["NO_SUPPORTED_ANSWER"];
    for (const s of sentences) {
      await pause(answerDelay, req.deadline, now);
      yield `${s} `;
    }
    return { stopReason: "stop" };
  }

  return {
    capabilities: () => capabilities,
    probeTools: async () => true,
    stream: (req) => run(req),
    completeWithTools: async (req) => demoToolStep(req),
    async complete(req) {
      let out = "";
      for await (const d of run(req)) out += d;
      return out;
    },
  };
};
