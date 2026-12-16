// The web side of image updates (spec 075): the words the Updates page, the stack section and the
// Inbox evidence use, and the filters and grouping over the findings. Pure helpers plus one small
// loader; no React. Release notes and summaries are third-party or model text: they are shown as
// text only, and a link is followed only when it is an http(s) address.
import type { ImageSourceState, ImageUpdateType } from "@infra-plane/contracts";
import { getImageUpdates, type ImageUpdatesResponse, type ImageUpdateView } from "~/lib/api";

export const NO_SOURCE_HINT =
  "No image-update source is configured. List one in the file IP_IMAGE_UPDATES_FILE points to (see docs/image-updates.md).";
export const NO_READ_HINT =
  'No read has run yet. Add a schedule of kind "Read available image updates" on Automation and press Run now (see docs/image-updates.md).';

const TYPE_ORDER: readonly ImageUpdateType[] = ["major", "minor", "patch", "digest", "other"];
export const UPDATE_TYPES = TYPE_ORDER;

const rank = (t: ImageUpdateType): number => TYPE_ORDER.indexOf(t);

/** The update type as a word; a major a source set apart says it needs care. */
export const typeWord = (f: Pick<ImageUpdateView, "updateType" | "needsCare">): string =>
  f.updateType === "major" && f.needsCare ? "major (needs care)" : f.updateType;

/** `host/stack` of each stack the update uses, once each, in the order the update lists them. */
export const stacksOf = (f: Pick<ImageUpdateView, "uses">): string[] => [
  ...new Set(f.uses.map((u) => `${u.host}/${u.stack}`)),
];

export interface UpdateFilter {
  /** An update type, or "" for every type. */
  readonly type: ImageUpdateType | "";
  /** A source id, or "" for every source. */
  readonly source: string;
}

export const filterUpdates = (
  findings: readonly ImageUpdateView[],
  filter: UpdateFilter,
): ImageUpdateView[] =>
  findings.filter(
    (f) =>
      (filter.type === "" || f.updateType === filter.type) &&
      (filter.source === "" || f.sourceIds.includes(filter.source)),
  );

export interface StackGroup {
  /** `host/stack`, or "" for updates no declared stack uses. */
  readonly key: string;
  readonly findings: readonly ImageUpdateView[];
}

const byTypeThenImage = (a: ImageUpdateView, b: ImageUpdateView): number =>
  rank(a.updateType) - rank(b.updateType) ||
  a.image.localeCompare(b.image) ||
  a.candidate.localeCompare(b.candidate);

/** The findings by stack, stacks in name order and updates major first; an update with no stack last. */
export function groupByStack(findings: readonly ImageUpdateView[]): StackGroup[] {
  const groups = new Map<string, ImageUpdateView[]>();
  for (const f of findings) {
    const keys = stacksOf(f);
    for (const key of keys.length === 0 ? [""] : keys) {
      groups.set(key, [...(groups.get(key) ?? []), f]);
    }
  }
  return [...groups.entries()]
    .sort(([a], [b]) => (a === "" ? 1 : b === "" ? -1 : a.localeCompare(b)))
    .map(([key, list]) => ({ key, findings: [...list].sort(byTypeThenImage) }));
}

/** One stack's pending updates, major first. */
export const updatesForStack = (
  findings: readonly ImageUpdateView[],
  host: string,
  stack: string,
): ImageUpdateView[] =>
  findings
    .filter((f) => f.uses.some((u) => u.host === host && u.stack === stack))
    .sort(byTypeThenImage);

/** What a source did at the last read, in a few words. */
export function sourceWord(s: Pick<ImageSourceState, "state" | "error" | "stale">): string {
  if (s.state === "ok") return "read";
  return `failed: ${s.error ?? "error"}${s.stale ? " (last result kept)" : ""}`;
}

/** The link to follow for an address from a source, or null when it is not an http(s) address. */
export function safeHref(url: string | null | undefined): string | null {
  if (url === null || url === undefined) return null;
  try {
    const u = new URL(url);
    return u.protocol === "https:" || u.protocol === "http:" ? u.href : null;
  } catch {
    return null;
  }
}

/** The Updates page's path for an update, which the Inbox item's action opens. */
export const updatePath = (id: string): string => `/updates?update=${encodeURIComponent(id)}`;

/** The whole read, or null when the server answers an error (the stack page then leaves the section out). */
export async function loadImageUpdatesOrNull(): Promise<ImageUpdatesResponse | null> {
  try {
    return await getImageUpdates();
  } catch {
    return null;
  }
}
