// The bump edit (spec 075, R6): for each declared line that uses the image, change its tag from the
// current to the candidate and nothing else. Pure over the declared files it is handed. A line
// written with a variable is refused `image.not_literal` naming it; a finding whose lines already
// use the candidate is refused `image.up_to_date`. A digest pin (`tag@sha256:...`) is dropped, and
// the result says so, because the digest names the old image.
import type { ImageUse } from "@infra-plane/contracts";
import { GateError } from "../../domain/plan.js";
import type { StackFile, StackRef } from "../../ports/desired-state.js";
import { splitImageRef } from "./tags.js";

export interface BumpEdit {
  /** The declared path under the desired-state source's root. */
  readonly path: string;
  /** The path in the repository: the source's `bump.pathPrefix` and `path`. */
  readonly repoPath: string;
  readonly before: string;
  readonly after: string;
  /** 1-based lines that changed. */
  readonly lines: readonly number[];
  readonly stacks: readonly string[];
}

export interface BumpResult {
  readonly edits: readonly BumpEdit[];
  readonly droppedDigest: boolean;
}

export interface BumpInput {
  readonly image: string;
  readonly current: string;
  readonly candidate: string;
  readonly uses: readonly ImageUse[];
  /** The stack's declared files at the source's current revision. */
  readonly files: (ref: StackRef) => Promise<readonly StackFile[]>;
  readonly pathPrefix: string;
}

/** `image: <ref>`, `Image=<ref>` or `FROM <ref>`; the reference is group 3. */
const REF_LINE = /^(\s*(?:-\s*)?(?:image\s*[:=]\s*|FROM\s+(?:--\S+\s+)*))(["']?)(\S+?)\2(\s|#|$)/i;

const joinPath = (prefix: string, path: string): string =>
  [...prefix.split("/"), ...path.split("/")].filter((s) => s !== "").join("/");

interface LineMatch {
  readonly index: number;
  readonly token: string;
  readonly start: number;
}

const refOnLine = (line: string): LineMatch | null => {
  const m = REF_LINE.exec(line);
  if (!m?.[1] || m[3] === undefined) return null;
  return { index: 0, token: m[3], start: m[1].length + (m[2]?.length ?? 0) };
};

const hasVariable = (token: string): boolean => token.includes("$") || token.includes("{{");

export const computeBump = async (input: BumpInput): Promise<BumpResult> => {
  const byFile = new Map<string, { stacks: Set<string>; refs: StackRef[]; lines: Set<number> }>();
  for (const u of input.uses) {
    const entry = byFile.get(`${u.host}/${u.stack}\n${u.file}`) ?? {
      stacks: new Set<string>(),
      refs: [],
      lines: new Set<number>(),
    };
    entry.stacks.add(`${u.host}/${u.stack}`);
    entry.refs.push({ host: u.host, stack: u.stack });
    if (u.line !== null) entry.lines.add(u.line);
    byFile.set(`${u.host}/${u.stack}\n${u.file}`, entry);
  }

  const edits = new Map<string, BumpEdit>();
  let droppedDigest = false;
  let alreadyAtCandidate = 0;

  for (const [key, entry] of byFile) {
    const file = key.slice(key.indexOf("\n") + 1);
    const ref = entry.refs[0] as StackRef;
    const declared = (await input.files(ref)).find((f) => f.path === file);
    if (!declared) {
      throw new GateError("image.unknown", `the declared file ${file} is not there any more`);
    }
    const lines = declared.content.split("\n");
    // The declared lines when they still hold the image; else every line that does.
    const holds = (i: number): boolean => {
      const m = refOnLine(lines[i] ?? "");
      return m !== null && splitImageRef(m.token).image === input.image;
    };
    const declaredIdx = [...entry.lines].map((l) => l - 1).filter((i) => i >= 0 && holds(i));
    const candidates =
      declaredIdx.length > 0 && declaredIdx.length === entry.lines.size
        ? declaredIdx
        : lines.map((_, i) => i).filter(holds);

    const changed: number[] = [];
    for (const i of candidates) {
      const line = lines[i] as string;
      const m = refOnLine(line) as LineMatch;
      if (hasVariable(m.token)) {
        throw new GateError(
          "image.not_literal",
          `${file}:${i + 1} writes the image with a variable, so its tag cannot be changed here`,
        );
      }
      const parts = splitImageRef(m.token);
      if (parts.tag === input.candidate) {
        alreadyAtCandidate++;
        continue;
      }
      if (parts.tag !== input.current) continue;
      if (parts.digest !== null) droppedDigest = true;
      lines[i] =
        `${line.slice(0, m.start)}${parts.image}:${input.candidate}${line.slice(m.start + m.token.length)}`;
      changed.push(i + 1);
    }
    if (changed.length === 0) continue;
    const prior = edits.get(file);
    edits.set(file, {
      path: file,
      repoPath: joinPath(input.pathPrefix, file),
      before: prior?.before ?? declared.content,
      after: lines.join("\n"),
      lines: [...(prior?.lines ?? []), ...changed].sort((a, b) => a - b),
      stacks: [...new Set([...(prior?.stacks ?? []), ...entry.stacks])].sort(),
    });
  }

  if (edits.size === 0) {
    if (alreadyAtCandidate > 0) {
      throw new GateError("image.up_to_date", "the declared lines already use the candidate tag");
    }
    throw new GateError("image.unknown", "no declared line uses this image at the current tag");
  }
  return {
    edits: [...edits.values()].sort((a, b) => a.path.localeCompare(b.path)),
    droppedDigest,
  };
};

const slug = (s: string): string =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9.]+/g, "-")
    .replace(/\.(?=\.)|^[-.]+|[-.]+$/g, "")
    .replace(/-{2,}/g, "-")
    .slice(0, 60);

/** One branch per finding: `infra-plane/bump-<image-slug>-<candidate>`. */
export const bumpBranchOf = (image: string, candidate: string): string =>
  `infra-plane/bump-${slug(image).replace(/\./g, "-")}-${candidate.replace(/[^A-Za-z0-9.]+/g, "-")}`;
