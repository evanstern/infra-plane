// Folder adapter of the wiki port (spec 096, ADR-0081). It imports the core only. It reads a
// folder of Markdown notes (front matter, `[[wikilinks]]`, an `INDEX.md`) once at start and serves
// them from memory: no network, no clock, deterministic. `validate()` reports what is wrong with
// the wiki; a note whose front matter is unusable is reported and not served, every other note is.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  WIKI_NOTE_KINDS,
  type WikiDescription,
  type WikiIndexEntry,
  type WikiIndexSection,
  type WikiNote,
  type WikiNoteKind,
  type WikiPort,
  type WikiReadResult,
  type WikiSearchHit,
} from "@infra-plane/core";

export interface WikiFolderOptions {
  /** The folder that holds `INDEX.md` and the notes (`<name>.md`). Unreadable: construction throws. */
  readonly dir: string;
  /** Stable name the tools address the wiki by, for example "app-docs". */
  readonly name: string;
  /** Name shown to the operator, for example "App docs". */
  readonly label: string;
  /**
   * The version every citation of this wiki carries: a text (the app's release version), or
   * `{ basis: "mtime" }`, the modification time of the newest `.md` file as an ISO timestamp,
   * read when the wiki is loaded (spec 121).
   */
  readonly version: string | { readonly basis: "mtime" };
  /** The app paths a `page` may name. Absent: only the null-ness of `page` is checked. */
  readonly pages?: readonly string[];
}

/** The rule of a `validate()` problem. */
export type WikiRule =
  | "front-matter"
  | "name"
  | "kind"
  | "page"
  | "index"
  | "index-entry"
  | "index-duplicate"
  | "not-in-index"
  | "link"
  | "related"
  | "orphan";

export interface WikiProblem {
  readonly rule: WikiRule;
  /** The note the problem is in; null for the index as a whole. */
  readonly note: string | null;
  readonly message: string;
}

export interface WikiFolder extends WikiPort {
  /** Everything wrong with the wiki, in file order. Empty when it is valid. */
  validate(): readonly WikiProblem[];
}

/** Words that carry no topic in a how-to question. */
const STOP_WORDS = new Set([
  "a",
  "about",
  "all",
  "an",
  "and",
  "any",
  "are",
  "as",
  "at",
  "be",
  "by",
  "can",
  "did",
  "do",
  "does",
  "for",
  "from",
  "has",
  "have",
  "how",
  "i",
  "in",
  "is",
  "it",
  "me",
  "my",
  "of",
  "on",
  "or",
  "that",
  "the",
  "there",
  "this",
  "to",
  "was",
  "we",
  "were",
  "what",
  "when",
  "where",
  "which",
  "who",
  "whom",
  "whose",
  "why",
  "with",
  "you",
]);

const wordsOf = (s: string): string[] => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

/** A light stem so "schedules" and "schedule" match. */
const stem = (w: string): string =>
  w.length > 4 && w.endsWith("es")
    ? w.slice(0, -2)
    : w.length > 3 && w.endsWith("s")
      ? w.slice(0, -1)
      : w;

const termsOf = (s: string): Set<string> =>
  new Set(
    wordsOf(s)
      .filter((w) => !STOP_WORDS.has(w))
      .map(stem),
  );

const slugOf = (s: string): string =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "");

const unquote = (s: string): string => {
  const t = s.trim();
  return t.length >= 2 && (t[0] === '"' || t[0] === "'") && t.endsWith(t[0] as string)
    ? t.slice(1, -1)
    : t;
};

export interface ParsedNote {
  /** `key: value` pairs of the front matter, values as written (`null` stays "null"). */
  readonly meta: Map<string, string>;
  /** Keys whose value is a list: a block of `- item` lines, or `[a, b]` inline. */
  readonly lists: Map<string, string[]>;
  /** False when the text has no front matter block. */
  readonly hasFrontMatter: boolean;
  readonly body: string;
}

/** Front matter between the leading `---` lines, then the body. */
export const parseNote = (text: string): ParsedNote => {
  const meta = new Map<string, string>();
  const lists = new Map<string, string[]>();
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  let start = 0;
  let hasFrontMatter = false;
  if (lines[0]?.trim() === "---") {
    const end = lines.indexOf("---", 1);
    if (end > 0) {
      hasFrontMatter = true;
      let openList: string[] | null = null;
      for (const line of lines.slice(1, end)) {
        if (line.trim() === "") continue;
        const item = /^\s*-\s+(.*)$/.exec(line);
        if (item && openList) {
          openList.push(unquote(item[1] ?? ""));
          continue;
        }
        openList = null;
        const m = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line);
        if (!m?.[1]) continue;
        const value = (m[2] ?? "").trim();
        const inline = /^\[(.*)\]$/.exec(value);
        if (inline) {
          lists.set(
            m[1],
            (inline[1] ?? "")
              .split(",")
              .map(unquote)
              .filter((v) => v !== ""),
          );
        } else if (value === "") {
          openList = [];
          lists.set(m[1], openList);
        } else {
          meta.set(m[1], unquote(value));
        }
      }
      start = end + 1;
    }
  }
  return { meta, lists, hasFrontMatter, body: lines.slice(start).join("\n").trim() };
};

export interface WikiLink {
  readonly name: string;
  readonly section?: string;
}

/** The `[[name]]`, `[[name#Section]]`, `[[name|alias]]` links of a text, in order. */
export const parseWikiLinks = (text: string): WikiLink[] => {
  const out: WikiLink[] = [];
  for (const m of text.matchAll(/\[\[([^\]|#]+?)(?:#([^\]|]+?))?(?:\|[^\]]*)?\]\]/g)) {
    const name = (m[1] ?? "").trim();
    const section = m[2]?.trim();
    if (name !== "") out.push(section ? { name, section } : { name });
  }
  return out;
};

interface Section {
  /** Null for the text before the first `##`. */
  readonly heading: string | null;
  /** The section's text with its heading line. */
  readonly text: string;
  readonly terms: Set<string>;
  readonly headingTerms: Set<string>;
}

interface Entry {
  readonly name: string;
  readonly title: string;
  readonly description: string;
  readonly kind: WikiNoteKind;
  readonly page: string | null;
  readonly related: readonly string[];
  readonly body: string;
  readonly sections: readonly Section[];
  readonly titleTerms: Set<string>;
  readonly descriptionTerms: Set<string>;
}

const splitSections = (body: string): Section[] => {
  const raw: { heading: string | null; lines: string[] }[] = [{ heading: null, lines: [] }];
  for (const line of body.split("\n")) {
    const h2 = /^##\s+(.+?)\s*$/.exec(line);
    if (h2?.[1]) raw.push({ heading: h2[1], lines: [line] });
    else raw[raw.length - 1]?.lines.push(line);
  }
  return raw
    .map((s) => ({ heading: s.heading, text: s.lines.join("\n").trim() }))
    .filter((s) => s.text !== "")
    .map((s) => ({
      ...s,
      terms: termsOf(s.heading === null ? s.text : s.text.split("\n").slice(1).join("\n")),
      headingTerms: termsOf(s.heading ?? ""),
    }));
};

const snippetOf = (text: string): string => {
  const one = text.replace(/\s+/g, " ").trim();
  return one.length > 160 ? `${one.slice(0, 157)}...` : one;
};

const sectionOf = (entry: Entry, wanted: string): Section | undefined => {
  const w = wanted.trim().toLowerCase();
  const slug = slugOf(wanted);
  return entry.sections.find(
    (s) => s.heading !== null && (s.heading.toLowerCase() === w || slugOf(s.heading) === slug),
  );
};

interface IndexEntryLine {
  readonly heading: string;
  readonly name: string;
}

/** The `## heading` groups of the INDEX and the first `[[link]]` of each list line. */
const parseIndex = (text: string): { start: string | null; lines: IndexEntryLine[] } => {
  const lines: IndexEntryLine[] = [];
  let heading: string | null = null;
  let start: string | null = null;
  for (const line of text.replace(/\r\n/g, "\n").split("\n")) {
    const h2 = /^##\s+(.+?)\s*$/.exec(line);
    if (h2?.[1]) {
      heading = h2[1];
      continue;
    }
    if (heading === null) {
      if (start === null && /start at/i.test(line)) start = parseWikiLinks(line)[0]?.name ?? null;
      continue;
    }
    if (/^\s*[-*]\s/.test(line)) {
      const link = parseWikiLinks(line)[0];
      if (link) lines.push({ heading, name: link.name });
    }
  }
  return { start, lines };
};

/** The newest modification time among the files, as an ISO timestamp; "unversioned" for none. */
const newestMtime = (dir: string, files: readonly string[]): string => {
  let newest = 0;
  for (const f of files) {
    try {
      newest = Math.max(newest, statSync(join(dir, f)).mtimeMs);
    } catch {
      // A file that vanished between the listing and now does not set the version.
    }
  }
  return newest > 0 ? new Date(newest).toISOString() : "unversioned";
};

export const createWikiFolder = (opts: WikiFolderOptions): WikiFolder => {
  let files: string[];
  try {
    files = readdirSync(opts.dir).sort();
  } catch (e) {
    throw new Error(`wiki ${opts.name}: cannot read the wiki folder: ${(e as Error).message}`);
  }
  const version =
    typeof opts.version === "string"
      ? opts.version
      : newestMtime(
          opts.dir,
          files.filter((f) => f.endsWith(".md")),
        );
  const problems: WikiProblem[] = [];
  const problem = (rule: WikiRule, note: string | null, message: string) =>
    problems.push({ rule, note, message });

  const entries = new Map<string, Entry>();
  for (const file of files) {
    if (!file.endsWith(".md") || file === "INDEX.md") continue;
    const fileName = file.slice(0, -3);
    const parsed = parseNote(readFileSync(join(opts.dir, file), "utf8"));
    const { meta } = parsed;
    const missing = ["name", "title", "description", "kind", "page"].filter(
      (k) => !meta.has(k) || (k !== "page" && meta.get(k) === ""),
    );
    if (!parsed.hasFrontMatter || missing.length > 0 || !parsed.lists.has("related")) {
      const gone = !parsed.hasFrontMatter
        ? "no front matter"
        : `front matter lacks ${[...missing, ...(parsed.lists.has("related") ? [] : ["related"])].join(", ")}`;
      problem("front-matter", fileName, `${file}: ${gone}`);
      continue;
    }
    if (meta.get("name") !== fileName) {
      problem(
        "name",
        fileName,
        `${file}: name is "${meta.get("name")}", the file name is "${fileName}"`,
      );
      continue;
    }
    const kind = meta.get("kind") as WikiNoteKind;
    if (!(WIKI_NOTE_KINDS as readonly string[]).includes(kind)) {
      problem(
        "kind",
        fileName,
        `${file}: kind "${kind}" is not one of ${WIKI_NOTE_KINDS.join(", ")}`,
      );
      continue;
    }
    const rawPage = meta.get("page") ?? "null";
    const page = rawPage === "null" || rawPage === "" ? null : rawPage;
    const needsPage = kind === "page" || kind === "task";
    if (needsPage && page === null) {
      problem("page", fileName, `${file}: a ${kind} note needs a page`);
    } else if (!needsPage && page !== null) {
      problem("page", fileName, `${file}: a ${kind} note has page null`);
    } else if (page !== null && opts.pages && !opts.pages.includes(page)) {
      problem("page", fileName, `${file}: page "${page}" is not a page the app serves`);
    }
    const title = meta.get("title") ?? fileName;
    const description = meta.get("description") ?? "";
    entries.set(fileName, {
      name: fileName,
      title,
      description,
      kind,
      page,
      related: parsed.lists.get("related") ?? [],
      body: parsed.body,
      sections: splitSections(parsed.body),
      titleTerms: termsOf(title),
      descriptionTerms: termsOf(description),
    });
  }

  // The INDEX: every served note once, every entry a note.
  let indexed: IndexEntryLine[] = [];
  let start: string | null = null;
  try {
    const parsed = parseIndex(readFileSync(join(opts.dir, "INDEX.md"), "utf8"));
    indexed = parsed.lines;
    start = parsed.start;
  } catch {
    problem("index", null, "INDEX.md is missing or unreadable");
  }
  const seen = new Set<string>();
  for (const line of indexed) {
    if (seen.has(line.name))
      problem("index-duplicate", line.name, `[[${line.name}]] is listed twice in INDEX.md`);
    seen.add(line.name);
    if (!entries.has(line.name))
      problem("index-entry", line.name, `INDEX.md lists [[${line.name}]], which is not a note`);
  }
  if (indexed.length > 0 || problems.every((p) => p.rule !== "index")) {
    for (const name of entries.keys()) {
      if (!seen.has(name)) problem("not-in-index", name, `${name}.md is not listed in INDEX.md`);
    }
  }

  // Links and related entries; the inbound count feeds the orphan rule.
  const inbound = new Map<string, number>();
  for (const e of entries.values()) {
    for (const link of parseWikiLinks(e.body)) {
      const target = entries.get(link.name);
      if (!target) {
        problem("link", e.name, `${e.name}.md links to [[${link.name}]], which is not a note`);
        continue;
      }
      if (link.section && !sectionOf(target, link.section)) {
        problem(
          "link",
          e.name,
          `${e.name}.md links to [[${link.name}#${link.section}]], which has no such section`,
        );
      }
      if (target.name !== e.name) inbound.set(target.name, (inbound.get(target.name) ?? 0) + 1);
    }
    for (const rel of e.related) {
      if (!entries.has(rel)) {
        problem("related", e.name, `${e.name}.md lists related [${rel}], which is not a note`);
      } else if (rel !== e.name) {
        inbound.set(rel, (inbound.get(rel) ?? 0) + 1);
      }
    }
  }
  for (const e of entries.values()) {
    if (e.kind === "overview" || e.name === start) continue;
    if (!inbound.has(e.name)) problem("orphan", e.name, `no note links to ${e.name}.md`);
  }

  const entryOf = (e: Entry): WikiIndexEntry => ({
    name: e.name,
    title: e.title,
    description: e.description,
    kind: e.kind,
  });

  const linksIn = (text: string, self: string): { name: string; title: string }[] => {
    const out = new Map<string, { name: string; title: string }>();
    for (const link of parseWikiLinks(text)) {
      const target = entries.get(link.name);
      if (target && target.name !== self && !out.has(target.name)) {
        out.set(target.name, { name: target.name, title: target.title });
      }
    }
    return [...out.values()];
  };

  return {
    describe: (): WikiDescription => ({
      name: opts.name,
      label: opts.label,
      version,
    }),

    index(): readonly WikiIndexSection[] {
      const sections: { heading: string; notes: WikiIndexEntry[] }[] = [];
      const listed = new Set<string>();
      for (const line of indexed) {
        const e = entries.get(line.name);
        if (!e || listed.has(e.name)) continue;
        listed.add(e.name);
        let section = sections.find((s) => s.heading === line.heading);
        if (!section) {
          section = { heading: line.heading, notes: [] };
          sections.push(section);
        }
        section.notes.push(entryOf(e));
      }
      return sections;
    },

    search(query: string, limit: number): readonly WikiSearchHit[] {
      const terms = termsOf(query);
      if (terms.size === 0 || limit <= 0) return [];
      const scored: {
        entry: Entry;
        score: number;
        section: Section | null;
        sectionScore: number;
      }[] = [];
      for (const entry of entries.values()) {
        let score = 0;
        let best: Section | null = null;
        let bestScore = 0;
        for (const t of terms) {
          if (entry.titleTerms.has(t)) score += 5;
          if (entry.descriptionTerms.has(t)) score += 2;
        }
        for (const section of entry.sections) {
          let s = 0;
          for (const t of terms) {
            if (section.terms.has(t)) s += 1;
            if (section.headingTerms.has(t)) s += 2;
          }
          score += s;
          if (s > bestScore) {
            best = section;
            bestScore = s;
          }
        }
        if (score > 0) scored.push({ entry, score, section: best, sectionScore: bestScore });
      }
      scored.sort((a, b) => b.score - a.score || (a.entry.name < b.entry.name ? -1 : 1));
      return scored.slice(0, limit).map(({ entry, section }) => {
        const body = section
          ? section.heading === null
            ? section.text
            : section.text.split("\n").slice(1).join("\n")
          : entry.description;
        return {
          name: entry.name,
          title: entry.title,
          description: entry.description,
          ...(section?.heading ? { section: section.heading } : {}),
          snippet: snippetOf(body),
        };
      });
    },

    read(name: string, section?: string): WikiReadResult {
      const entry = entries.get(name.trim());
      if (!entry) {
        return { found: false, missing: "note", message: `no note is named "${name}"` };
      }
      let text = entry.body;
      if (section !== undefined && section.trim() !== "") {
        const s = sectionOf(entry, section);
        if (!s) {
          return {
            found: false,
            missing: "section",
            message: `${entry.name} has no section "${section}"`,
            sections: entry.sections.flatMap((x) => (x.heading === null ? [] : [x.heading])),
          };
        }
        text = s.text;
      }
      const note: WikiNote = {
        name: entry.name,
        title: entry.title,
        description: entry.description,
        kind: entry.kind,
        page: entry.page,
        related: [...entry.related],
        text,
        links: linksIn(text, entry.name),
      };
      return { found: true, note };
    },

    validate: () => problems,
  };
};
