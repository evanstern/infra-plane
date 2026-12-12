// The renovate-pr image-updates adapter (ADR-0063, spec 075 FR-002): reads the open pull requests an
// update bot opened, through the forge-history port, and turns each update the bot names into a
// finding whose proposal is that pull request. Changed paths and image references map the update to
// the stacks that use it through the desired-state port. Read only; it opens nothing.
import {
  classifyUpdate,
  type DeclaredUnit,
  type DesiredStatePort,
  type ForgeHistoryPort,
  type ForgePullRequest,
  type ImageSourceDescription,
  type ImageSourceResult,
  type ImageUpdateSourcePort,
  type ImageUse,
  PortError,
  type SourceFinding,
  splitImageRef,
} from "@infra-plane/core";
import { type ParsedPackage, parseDependabot, parseRenovateBody } from "./parse.js";

export interface RenovateSourceOptions {
  readonly id: string;
  readonly forge: ForgeHistoryPort;
  readonly desiredState: DesiredStatePort;
  /** Repositories to search, `owner/name`. */
  readonly repos: readonly string[];
  /** The forge search. Default `is:pr is:open label:renovate`. */
  readonly query?: string;
  readonly bot?: "renovate" | "dependabot";
  /** Most pull requests read. Default 50. */
  readonly limit?: number;
}

/** Type words that say a package is a container image even when no declared unit uses it. */
const IMAGE_TYPES = new Set([
  "docker",
  "dockerfile",
  "docker-compose",
  "image",
  "container",
  "service",
]);

const sameImage = (unitImage: string, name: string): boolean =>
  unitImage === name || unitImage.endsWith(`/${name}`) || name.endsWith(`/${unitImage}`);

const pathMatches = (prPaths: readonly string[], file: string): boolean =>
  prPaths.some((p) => p === file || p.endsWith(`/${file}`) || file.endsWith(`/${p}`));

const shortDigest = (d: string): string => d.slice(0, 19);

/** `current` and `candidate` of a change, handling tags with digests (`1.2.0@sha256:...`). */
const versionsOf = (
  from: string,
  to: string,
): { current: string; candidate: string; digestOnly: boolean } => {
  const a = splitImageRef(`x:${from}`);
  const b = splitImageRef(`x:${to}`);
  const digestOf = (s: string, r: ReturnType<typeof splitImageRef>): string | null =>
    r.digest ?? (s.startsWith("sha256:") ? s : null);
  const da = digestOf(from, a);
  const db = digestOf(to, b);
  const ta = from.startsWith("sha256:") ? null : a.tag;
  const tb = to.startsWith("sha256:") ? null : b.tag;
  if ((ta === tb || ta === null || tb === null) && da && db && da !== db) {
    return { current: shortDigest(da), candidate: shortDigest(db), digestOnly: true };
  }
  return { current: ta ?? from, candidate: tb ?? to, digestOnly: false };
};

export const createRenovateSource = (opts: RenovateSourceOptions): ImageUpdateSourcePort => {
  const bot = opts.bot ?? "renovate";
  const query = opts.query ?? "is:pr is:open label:renovate";

  const toFindings = (
    pr: ForgePullRequest,
    pkg: ParsedPackage,
    units: readonly (DeclaredUnit & { host: string; stack: string })[],
  ): SourceFinding | null => {
    const v = versionsOf(pkg.from, pkg.to);
    if (v.current === v.candidate) return null;
    const matched = units.filter(
      (u) => u.image !== null && sameImage(splitImageRef(u.image).image, pkg.name),
    );
    const isImage = matched.length > 0 || (pkg.type !== null && IMAGE_TYPES.has(pkg.type));
    if (!isImage) return null;
    const byPath = matched.filter((u) => pathMatches(pr.paths, u.file));
    const used = byPath.length > 0 ? byPath : matched;
    const image = matched[0]?.image ? splitImageRef(matched[0].image).image : pkg.name;
    const uses: ImageUse[] = used.map((u) => ({
      host: u.host,
      stack: u.stack,
      unit: u.name,
      file: u.file,
      line: u.line,
    }));
    return {
      image,
      current: v.current,
      candidate: v.candidate,
      updateType: v.digestOnly
        ? "digest"
        : (pkg.updateType ?? classifyUpdate(v.current, v.candidate)),
      uses,
      notes: { text: pkg.notesText, url: pkg.notesUrl },
      proposal: {
        kind: "pull-request",
        repo: pr.repo,
        number: pr.number,
        url: pr.url ?? "",
        state: pr.state,
      },
    };
  };

  /** A pull request whose body cannot be read: one finding with its title and the reason. */
  const unparsed = (pr: ForgePullRequest, reason: string): SourceFinding => ({
    image: `${pr.repo}#${pr.number}`,
    current: "unknown",
    candidate: `pr-${pr.number}`,
    updateType: "other",
    uses: [],
    notes: {
      text: `${pr.title}\n\nThe pull request body could not be read: ${reason}.`,
      url: null,
    },
    proposal: {
      kind: "pull-request",
      repo: pr.repo,
      number: pr.number,
      url: pr.url ?? "",
      state: pr.state,
    },
  });

  return {
    describe(): ImageSourceDescription {
      return { id: opts.id, adapter: "renovate-pr", proposes: true };
    },

    async listFindings(deadline: Date): Promise<ImageSourceResult> {
      if (deadline.getTime() <= Date.now())
        throw new PortError("Unreachable", "the deadline had passed");
      const found = await opts.forge.searchPullRequests(
        query,
        { repos: opts.repos, limit: opts.limit ?? 50 },
        deadline,
      );
      const list = await opts.desiredState.list();
      const units = list.stacks.flatMap((s) =>
        s.units.map((u) => ({ ...u, host: s.host, stack: s.stack })),
      );
      const out = new Map<string, SourceFinding>();
      const sorted = [...found].sort((a, b) => a.number - b.number);
      for (const searched of sorted) {
        const pr =
          searched.paths.length === 0
            ? ((await opts.forge.getPullRequest(searched.repo, searched.number, deadline)) ??
              searched)
            : searched;
        const parsed =
          bot === "dependabot" ? parseDependabot(pr.title, pr.body) : parseRenovateBody(pr.body);
        if (!parsed.ok) {
          const f = unparsed(pr, parsed.reason);
          out.set(`${f.image}@${f.candidate}`, f);
          continue;
        }
        for (const pkg of parsed.packages) {
          const f = toFindings(pr, pkg, units);
          if (!f) continue;
          const key = `${f.image}@${f.candidate}`;
          if (!out.has(key)) out.set(key, f);
        }
      }
      return { findings: [...out.values()], notChecked: [], notComparable: 0 };
    },
  };
};
