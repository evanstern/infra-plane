// The docs tools (spec 096 D4, ADR-0081): three read operations over the configured wikis. The
// app's own operator docs are the wiki `app-docs`; other wikis of the same format are added by
// configuration later. `docs_index` and `docs_search` navigate; `docs_read` returns a note and is
// the one result that cites, as a document with the app's release version, not as live state.
import { z } from "zod";
import type { WikiPort } from "../../ports/wiki.js";
import { defineOperation } from "./registry.js";
import { type OperationContext, OperationRefusal } from "./types.js";

export const DOCS_INDEX_OPERATION_ID = "docs_index";
export const DOCS_SEARCH_OPERATION_ID = "docs_search";
export const DOCS_READ_OPERATION_ID = "docs_read";

/** The wiki the tools address when none is named. */
export const DEFAULT_DOCS_WIKI = "app-docs";
const DEFAULT_LIMIT = 5;
const MAX_LIMIT = 10;

const READ_ONLY = { readOnly: true, destructive: false, idempotent: true } as const;
const REQUIRES = { port: "wikis", feature: "configured" } as const;

const wikiName = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .optional()
  .describe(
    `The wiki's name; default ${DEFAULT_DOCS_WIKI}. docs_index lists the configured wikis.`,
  );

const wikiOf = ({ services }: OperationContext, wanted: string | undefined): WikiPort => {
  const wikis = services.wikis;
  if (!wikis || wikis.size === 0) {
    throw new OperationRefusal("no wiki is configured", "unsupported");
  }
  const name = wanted ?? DEFAULT_DOCS_WIKI;
  const wiki = wikis.get(name);
  if (!wiki) {
    throw new OperationRefusal(
      `no wiki is named ${name}; the wikis are ${[...wikis.keys()].join(", ")}`,
      "not-found",
    );
  }
  return wiki;
};

export const docsIndex = defineOperation({
  id: DOCS_INDEX_OPERATION_ID,
  description:
    "Lists the app's help wiki: every note under its headings (Pages, Tasks, Concepts), each " +
    "with its title, kind and a line on when to read it, and the configured wikis. Start here " +
    "for how-to questions when a search is not enough, then read a note with docs_read.",
  input: z.object({ wiki: wikiName }),
  effect: "read",
  hints: READ_ONLY,
  requires: REQUIRES,
  // Navigation only: a `document` hook that never cites, so the result makes no chunk.
  evidence: { target: (a) => `wiki ${a.wiki ?? DEFAULT_DOCS_WIKI} · index`, document: () => null },
  audit: { target: (a) => ({ wiki: a.wiki ?? DEFAULT_DOCS_WIKI }) },
  run: async (ctx, args) => {
    const wiki = wikiOf(ctx, args.wiki);
    const d = wiki.describe();
    return {
      wiki: d.name,
      label: d.label,
      version: d.version,
      wikis: [...(ctx.services.wikis?.values() ?? [])].map((w) => ({
        name: w.describe().name,
        label: w.describe().label,
      })),
      sections: wiki.index().map((s) => ({ heading: s.heading, notes: s.notes })),
    };
  },
});

export const docsSearch = defineOperation({
  id: DOCS_SEARCH_OPERATION_ID,
  description:
    "Searches the app's help wiki for a how-to question: ranked notes (name, title, " +
    "description, matching section, snippet). Question words (how, do, I) are ignored; search " +
    "the topic, for example 'create a schedule'. Read the best note with docs_read.",
  input: z.object({
    query: z.string().trim().min(1).max(300).describe("The topic to look up."),
    wiki: wikiName,
    limit: z
      .number()
      .int()
      .min(1)
      .max(MAX_LIMIT)
      .optional()
      .describe(`How many hits at most; default ${DEFAULT_LIMIT}.`),
  }),
  effect: "read",
  hints: READ_ONLY,
  requires: REQUIRES,
  evidence: { target: (a) => `wiki ${a.wiki ?? DEFAULT_DOCS_WIKI} · search`, document: () => null },
  audit: { target: (a) => ({ wiki: a.wiki ?? DEFAULT_DOCS_WIKI }) },
  run: async (ctx, args) => {
    const wiki = wikiOf(ctx, args.wiki);
    const hits = wiki.search(args.query, args.limit ?? DEFAULT_LIMIT);
    return { wiki: wiki.describe().name, query: args.query, count: hits.length, hits };
  },
});

export const docsRead = defineOperation({
  id: DOCS_READ_OPERATION_ID,
  description:
    "Reads one note of the app's help wiki by name, or one of its `##` sections: its text, the " +
    "app page where the task is done (`page`), related notes and the notes it links to. Follow " +
    "`links` when the note is not enough. A note you read can be cited; it is the app's own " +
    "documentation for the running version.",
  input: z.object({
    note: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .describe("The note's name, as the index or a search gave it."),
    section: z.string().trim().min(1).max(200).optional().describe("A `##` heading of the note."),
    wiki: wikiName,
  }),
  effect: "read",
  hints: READ_ONLY,
  requires: REQUIRES,
  evidence: {
    target: (a) =>
      `wiki ${a.wiki ?? DEFAULT_DOCS_WIKI} · ${a.note}${a.section ? `#${a.section}` : ""}`,
    document: (a, r) => {
      const note = r.note as { name: string; title: string; page: string | null; text: string };
      const label = String(r.label);
      return {
        source: String(r.wiki),
        itemId: a.section ? `${note.name}#${a.section}` : note.name,
        title: `${label}: ${note.title}`,
        version: String(r.version),
        locator: `wiki:${String(r.wiki)}/${note.name}`,
        text: `${note.page ? `Page: ${note.page}\n\n` : ""}${note.text}`,
      };
    },
  },
  audit: { target: (a) => ({ wiki: a.wiki ?? DEFAULT_DOCS_WIKI, note: a.note }) },
  run: async (ctx, args) => {
    const wiki = wikiOf(ctx, args.wiki);
    const found = wiki.read(args.note, args.section);
    if (!found.found) {
      const known =
        found.sections && found.sections.length > 0
          ? `; its sections are ${found.sections.join(", ")}`
          : "";
      throw new OperationRefusal(`${found.message}${known}`, "not-found");
    }
    const d = wiki.describe();
    return { wiki: d.name, label: d.label, version: d.version, note: found.note };
  },
});

export const docsOperations = [docsIndex, docsSearch, docsRead];
