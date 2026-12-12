// The update-bot body parser (spec 075 FR-002, R1): the one module that knows what a Renovate or a
// Dependabot pull request looks like. Formats are an assumption until a live read (W3-OC-3), so
// everything here is fixture-tested and a body that does not parse returns a reason, never a guess.
import type { ImageUpdateType } from "@infra-plane/core";

export interface ParsedPackage {
  /** The package as the bot names it: for an image, its repository. */
  readonly name: string;
  readonly from: string;
  readonly to: string;
  /** The bot's own update word, when it gives one. */
  readonly updateType: ImageUpdateType | null;
  /** The bot's type column (`docker`, `service`, `dependencies`), when it has one. */
  readonly type: string | null;
  readonly notesText: string | null;
  readonly notesUrl: string | null;
}

export type ParsedBody =
  | { readonly ok: true; readonly packages: readonly ParsedPackage[] }
  | { readonly ok: false; readonly reason: string };

const UPDATE_WORDS: Readonly<Record<string, ImageUpdateType>> = {
  major: "major",
  minor: "minor",
  patch: "patch",
  digest: "digest",
  pindigest: "digest",
  pin: "digest",
};

const unlink = (s: string): string => s.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1");
const unwrap = (s: string): string => unlink(s).replace(/`/g, "").trim();

const ARROW = /(?:->|→|&rarr;|-&gt;)/;

/** `a -> b` from a Change cell, with backticks and links removed; null when it has no arrow. */
const changeOf = (cell: string): { from: string; to: string } | null => {
  const plain = unlink(cell);
  const ticked = new RegExp(`\`([^\`]+)\`\\s*${ARROW.source}\\s*\`([^\`]+)\``).exec(plain);
  if (ticked?.[1] && ticked[2]) return { from: ticked[1].trim(), to: ticked[2].trim() };
  const bare = new RegExp(`(\\S+)\\s*${ARROW.source}\\s*(\\S+)`).exec(plain);
  if (bare?.[1] && bare[2]) return { from: bare[1], to: bare[2] };
  return null;
};

const cellsOf = (line: string): string[] =>
  line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((c) => c.trim());

const linkUrl = (s: string): string | null => /\]\((https?:\/\/[^)\s]+)\)/.exec(s)?.[1] ?? null;
const hrefUrl = (s: string): string | null => /href="(https?:\/\/[^"\s]+)"/.exec(s)?.[1] ?? null;
const firstUrl = (s: string): string | null =>
  linkUrl(s) ?? hrefUrl(s) ?? /(https?:\/\/[^\s)<>"]+)/.exec(s)?.[1] ?? null;

interface Details {
  readonly summary: string;
  readonly body: string;
}

const detailsIn = (text: string): Details[] => {
  const out: Details[] = [];
  const re = /<details>\s*<summary>([\s\S]*?)<\/summary>([\s\S]*?)<\/details>/g;
  for (const m of text.matchAll(re)) out.push({ summary: m[1] ?? "", body: (m[2] ?? "").trim() });
  return out;
};

/** The release-notes blocks of a Renovate body: those after the "Release Notes" heading. */
const renovateNotes = (body: string): Details[] => {
  const h = /^#{1,6}\s*Release Notes\s*$/im.exec(body);
  if (!h) return [];
  return detailsIn(body.slice(h.index + h[0].length));
};

const lastSegment = (name: string): string => name.split("/").pop() ?? name;

const notesFor = (
  name: string,
  blocks: readonly Details[],
  onlyPackage: boolean,
): { text: string | null; url: string | null } => {
  const seg = lastSegment(name);
  const hit =
    blocks.find((b) => b.summary.includes(name)) ??
    blocks.find((b) => b.summary.includes(seg)) ??
    (onlyPackage && blocks.length === 1 ? blocks[0] : undefined);
  if (!hit) return { text: null, url: null };
  return {
    text: hit.body === "" ? null : hit.body,
    url: firstUrl(hit.body) ?? firstUrl(hit.summary),
  };
};

/** A Renovate body: a Markdown table with `Package` and `Change` columns, then release notes. */
export const parseRenovateBody = (body: string): ParsedBody => {
  const lines = body.split(/\r?\n/);
  const head = lines.findIndex((l) => {
    if (!l.trim().startsWith("|")) return false;
    const c = cellsOf(l).map((x) => x.toLowerCase());
    return c.includes("package") && c.includes("change");
  });
  if (head < 0) return { ok: false, reason: "no update table with Package and Change columns" };
  const cols = cellsOf(lines[head] ?? "").map((c) => c.toLowerCase());
  const iPackage = cols.indexOf("package");
  const iChange = cols.indexOf("change");
  const iUpdate = cols.indexOf("update");
  const iType = cols.indexOf("type");
  const rows: string[][] = [];
  for (let i = head + 1; i < lines.length; i++) {
    const l = lines[i] ?? "";
    if (!l.trim().startsWith("|")) break;
    if (/^\s*\|?\s*:?-{2,}/.test(l)) continue;
    rows.push(cellsOf(l));
  }
  const blocks = renovateNotes(body);
  const raw = rows.flatMap((r) => {
    const name = unwrap(r[iPackage] ?? "");
    const change = changeOf(r[iChange] ?? "");
    if (name === "" || !change) return [];
    return [{ name, change, row: r }];
  });
  if (raw.length === 0) return { ok: false, reason: "the update table has no readable change" };
  const packages = raw.map(({ name, change, row }): ParsedPackage => {
    const word = iUpdate >= 0 ? unwrap(row[iUpdate] ?? "").toLowerCase() : "";
    const notes = notesFor(name, blocks, raw.length === 1);
    return {
      name,
      from: change.from,
      to: change.to,
      updateType: UPDATE_WORDS[word] ?? null,
      type: iType >= 0 ? unwrap(row[iType] ?? "").toLowerCase() || null : null,
      notesText: notes.text,
      notesUrl: notes.url,
    };
  });
  return { ok: true, packages };
};

const stripHtml = (s: string): string =>
  s
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|li|h[1-6]|blockquote)>/gi, "\n")
    .replace(/<li>/gi, "- ")
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

/** A Dependabot pull request: `Bump <name> from <a> to <b>` in the title, notes in a details block. */
export const parseDependabot = (title: string, body: string): ParsedBody => {
  const t =
    /\bBumps?\s+(?:\[)?([^\s\]]+)(?:\]\([^)]*\))?\s+from\s+(\S+)\s+to\s+([^\s.][^\s]*?)\.?(?:\s|$)/i.exec(
      title,
    );
  const b =
    t ?? /\bBumps\s+\[([^\]]+)\]\([^)]*\)\s+from\s+(\S+)\s+to\s+([^\s]+?)\.?(?:\s|$)/i.exec(body);
  if (!b?.[1] || !b[2] || !b[3])
    return { ok: false, reason: "no `Bump <name> from <a> to <b>` title" };
  const notes = detailsIn(body).find((d) => /release notes/i.test(d.summary));
  return {
    ok: true,
    packages: [
      {
        name: b[1],
        from: b[2],
        to: b[3],
        updateType: null,
        type: null,
        notesText: notes ? stripHtml(notes.body) || null : null,
        notesUrl: notes ? (hrefUrl(notes.body) ?? firstUrl(notes.body)) : null,
      },
    ],
  };
};
