// Wiki port (spec 096, ADR-0081): a folder of Markdown notes with front matter, `[[wikilinks]]`
// and an INDEX, read by the assistant through tools. The first adapter is `wiki-folder`; other
// wikis of the same format (a grounding wiki, a homelab wiki) are added by configuration.
//
// Everything is in memory and synchronous: an adapter loads its notes once at start. A lookup that
// finds nothing answers with a typed not-found; nothing throws across the port.
import { z } from "zod";

/** What a note is for: one app page, one task, one shared idea, or the entry note. */
export const WIKI_NOTE_KINDS = ["page", "task", "concept", "overview"] as const;
export const wikiNoteKindSchema = z.enum(WIKI_NOTE_KINDS);
export type WikiNoteKind = z.infer<typeof wikiNoteKindSchema>;

/** A wiki's name, its label for the operator, and the version every citation carries. */
export const wikiDescriptionSchema = z.object({
  name: z.string().min(1),
  label: z.string().min(1),
  version: z.string().min(1),
});
export type WikiDescription = z.infer<typeof wikiDescriptionSchema>;

/** One note as the index lists it. */
export const wikiIndexEntrySchema = z.object({
  name: z.string().min(1),
  title: z.string(),
  description: z.string(),
  kind: wikiNoteKindSchema,
});
export type WikiIndexEntry = z.infer<typeof wikiIndexEntrySchema>;

/** The INDEX: notes grouped under its headings, in file order. */
export const wikiIndexSectionSchema = z.object({
  heading: z.string(),
  notes: z.array(wikiIndexEntrySchema),
});
export type WikiIndexSection = z.infer<typeof wikiIndexSectionSchema>;

export const wikiSearchHitSchema = z.object({
  name: z.string().min(1),
  title: z.string(),
  description: z.string(),
  /** The heading of the section that matched best; absent when only the front matter matched. */
  section: z.string().optional(),
  snippet: z.string(),
});
export type WikiSearchHit = z.infer<typeof wikiSearchHitSchema>;

export const wikiNoteSchema = z.object({
  name: z.string().min(1),
  title: z.string(),
  description: z.string(),
  kind: wikiNoteKindSchema,
  /** The app path where the thing is done, or null for a concept or the overview. */
  page: z.string().nullable(),
  related: z.array(z.string()),
  /** The note's text without front matter, or one section's text when a section was asked for. */
  text: z.string(),
  /** Notes this text links to, resolved and de-duplicated. */
  links: z.array(z.object({ name: z.string().min(1), title: z.string() })),
});
export type WikiNote = z.infer<typeof wikiNoteSchema>;

export type WikiReadResult =
  | { readonly found: true; readonly note: WikiNote }
  | {
      readonly found: false;
      /** `note`: no such note. `section`: the note exists and has no such section. */
      readonly missing: "note" | "section";
      readonly message: string;
      /** For a missing section: the note's section headings, so the caller can choose one. */
      readonly sections?: readonly string[];
    };

export interface WikiPort {
  describe(): WikiDescription;
  /** The index sections, in file order. */
  index(): readonly WikiIndexSection[];
  /** Notes ranked by how well the query matches; empty for a query of only question words. */
  search(query: string, limit: number): readonly WikiSearchHit[];
  /** One note, or one of its sections (`section` is a heading, matched ignoring case). */
  read(name: string, section?: string): WikiReadResult;
}
