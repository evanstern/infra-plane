// Bundled app-docs context source (spec 096, ADR-0081, ADR-0015). It imports the core only. It
// reads the operator guides (`docs/help/*.md`) from a folder given at start, once, and serves them
// from memory: no network, no clock, deterministic. An item is one `##` section of a guide; its id
// is `<page-file>#<section-slug>`. The version of every item is the app's release version, so a
// citation matches the running app.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  APP_DOCS_SOURCE_NAME,
  type ContextSourcePort,
  type CurrentVersion,
  type SourceCapabilities,
  type SourceHit,
  type SourceItem,
  type SourceRef,
} from "@infra-plane/core";

export { APP_DOCS_SOURCE_NAME };

export interface AppDocsSourceOptions {
  /** The folder that holds the guides (`*.md`). Unreadable: construction throws. */
  readonly dir: string;
  /** The app's release version: the version of every item. */
  readonly version: string;
  /** Stable name shown to the operator. Default "app-docs". */
  readonly name?: string;
  /** When the guides were built. Absent: each file's modification time (development). */
  readonly updatedAt?: Date;
}

const CAPABILITIES: SourceCapabilities = {
  currentVersion: true,
  versionBasis: "exact",
  kind: "document",
};

const MAX_HITS = 10;
const LOCATOR_PREFIX = "docs/help/";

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
    .replace(/^-+|-+$/g, "") || "section";

interface Entry {
  readonly id: string;
  readonly title: string;
  readonly body: string;
  readonly content: string;
  readonly locator: string;
  readonly updatedAt: Date;
  readonly titleTerms: Set<string>;
  readonly bodyTerms: Set<string>;
}

/** `key: value` lines between the leading `---` lines. Anything else is the body. */
const parsePage = (text: string): { meta: Map<string, string>; body: string } => {
  const meta = new Map<string, string>();
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  let start = 0;
  if (lines[0]?.trim() === "---") {
    const end = lines.indexOf("---", 1);
    if (end > 0) {
      for (const line of lines.slice(1, end)) {
        const m = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line);
        if (m?.[1]) meta.set(m[1], (m[2] ?? "").trim());
      }
      start = end + 1;
    }
  }
  return { meta, body: lines.slice(start).join("\n") };
};

const loadEntries = (opts: AppDocsSourceOptions): Entry[] => {
  let files: string[];
  try {
    files = readdirSync(opts.dir)
      .filter((f) => f.endsWith(".md"))
      .sort();
  } catch (e) {
    throw new Error(`app-docs: cannot read the guides folder: ${(e as Error).message}`);
  }
  const entries: Entry[] = [];
  for (const file of files) {
    const path = join(opts.dir, file);
    const stem0 = file.slice(0, -3);
    const { meta, body } = parsePage(readFileSync(path, "utf8"));
    const pageTitle = meta.get("title") || stem0;
    const page = meta.get("page") ?? "";
    const updatedAt = opts.updatedAt ?? statSync(path).mtime;
    // Split at `##` headings; the text before the first one (minus the `#` title) is the overview.
    const sections: { heading: string; text: string[] }[] = [{ heading: "Overview", text: [] }];
    for (const line of body.split("\n")) {
      const h2 = /^##\s+(.+?)\s*$/.exec(line);
      if (h2?.[1]) sections.push({ heading: h2[1], text: [] });
      else if (!/^#\s/.test(line)) sections[sections.length - 1]?.text.push(line);
    }
    const used = new Set<string>();
    for (const section of sections) {
      const text = section.text.join("\n").trim();
      if (text === "") continue;
      const base = slugOf(section.heading);
      let slug = base;
      for (let n = 2; used.has(slug); n++) slug = `${base}-${n}`;
      used.add(slug);
      const title = `${pageTitle}: ${section.heading}`;
      entries.push({
        id: `${stem0}#${slug}`,
        title,
        body: text,
        content: `${page ? `Page: ${page}\n\n` : ""}${text}`,
        locator: `${LOCATOR_PREFIX}${file}#${slug}`,
        updatedAt,
        titleTerms: termsOf(title),
        bodyTerms: termsOf(text),
      });
    }
  }
  return entries;
};

const snippetOf = (text: string): string => {
  const one = text.replace(/\s+/g, " ").trim();
  return one.length > 160 ? `${one.slice(0, 157)}...` : one;
};

export const createAppDocsSource = (opts: AppDocsSourceOptions): ContextSourcePort => {
  const entries = loadEntries(opts);
  const byId = new Map(entries.map((e) => [e.id, e]));
  const byLocator = new Map(entries.map((e) => [e.locator, e]));

  return {
    name: opts.name ?? APP_DOCS_SOURCE_NAME,
    capabilities: () => CAPABILITIES,

    async search(query: string): Promise<SourceHit[]> {
      const terms = termsOf(query);
      if (terms.size === 0) return [];
      const scored: { entry: Entry; score: number }[] = [];
      for (const entry of entries) {
        let score = 0;
        for (const t of terms) {
          if (entry.titleTerms.has(t)) score += 3;
          if (entry.bodyTerms.has(t)) score += 1;
        }
        if (score > 0) scored.push({ entry, score });
      }
      scored.sort((a, b) => b.score - a.score || (a.entry.id < b.entry.id ? -1 : 1));
      return scored.slice(0, MAX_HITS).map(({ entry }, i) => ({
        id: entry.id,
        title: entry.title,
        snippet: snippetOf(entry.body),
        rank: i + 1,
      }));
    },

    async fetch(id: string): Promise<SourceItem | null> {
      const entry = byId.get(id);
      if (!entry) return null;
      return {
        id: entry.id,
        title: entry.title,
        content: entry.content,
        ref: { locator: entry.locator, version: opts.version, url: null },
        updatedAt: entry.updatedAt,
        kind: "document",
      };
    },

    async currentVersion(ref: SourceRef): Promise<CurrentVersion> {
      return byLocator.has(ref.locator)
        ? { known: true, version: opts.version }
        : { known: false, reason: "gone" };
    },
  };
};
