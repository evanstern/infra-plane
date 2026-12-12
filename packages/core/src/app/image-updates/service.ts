// The image-updates service (spec 075 FR-004, R4): one read asks every configured source for
// findings, applies each source's filter, merges them by `image@candidate`, stores the read as an
// `image-update-check` and each finding as an `image-update` record, makes summaries through the
// summarizer, and leaves findings that were resolved. A source that fails is named by one word and
// the findings it served are kept, marked stale. It serves the Updates page and the Inbox kind and
// holds the bump bookkeeping the `image_open_bump_pr` operation uses. It holds no credential:
// adapters do, and only a one-word error is ever kept.
import { createHash } from "node:crypto";
import type {
  ImageBumpConfig,
  ImageNotChecked,
  ImageProposal,
  ImageSourceState,
  ImageSummary,
  ImageUpdateCheckView,
  ImageUpdateFinding,
  ImageUpdatesResponse,
  ImageUpdateView,
} from "@infra-plane/contracts";
import type { Actor } from "../../domain/audit.js";
import { GateError } from "../../domain/plan.js";
import { redactSecrets } from "../../domain/redact.js";
import type { DesiredStatePort } from "../../ports/desired-state.js";
import { isPortError } from "../../ports/errors.js";
import type { ForgeHistoryPort } from "../../ports/forge-history.js";
import {
  type ImageSourceResult,
  type ImageUpdateSourcePort,
  imageErrorWordOf,
} from "../../ports/image-updates.js";
import type { RecordStorePort } from "../../ports/record-store.js";
import { applyFilter, mergeFindings, type SourceFilter, typeRank } from "./merge.js";
import {
  type BumpRecord,
  createImageCheckStore,
  type ImageUpdateRecord,
  NOTES_STORED_MAX,
} from "./records.js";

export interface ImageSourceInstance {
  readonly port: ImageUpdateSourcePort;
  readonly filter?: Partial<SourceFilter>;
  /** Where a bump pull request goes, for a source whose findings can be bumped. */
  readonly bump?: ImageBumpConfig;
  /** The desired-state source the bump reads the declared files from. */
  readonly desiredState?: DesiredStatePort;
}

/** A stack.deploy plan that waits for approval, and the means to see what it declares. */
export interface PendingDeploy {
  readonly planId: string;
  readonly host: string;
  readonly stack: string;
  readonly revision: string;
}

export interface AbsorbSource {
  pending(): Promise<readonly PendingDeploy[]>;
  /** The stack's declared files at the revision, joined as text. */
  declaredText(host: string, stack: string, revision: string): Promise<string>;
}

/** Makes the changelog summary of a finding; null when none is made (no model, no notes). */
export interface ImageSummarizer {
  summarize(
    finding: Pick<ImageUpdateFinding, "id" | "image" | "current" | "candidate" | "notes">,
    prior: ImageSummary | null,
    deadline: Date,
  ): Promise<ImageSummary | null>;
}

export interface ImageUpdatesServiceOptions {
  readonly store: RecordStorePort;
  readonly clock?: () => Date;
  readonly sources: readonly ImageSourceInstance[];
  readonly summarizer?: ImageSummarizer;
  /** Reads the state of a bump pull request, so one that merged or closed leaves the Inbox. */
  readonly forge?: Pick<ForgeHistoryPort, "getPullRequest">;
  readonly absorb?: AbsorbSource;
  /** The whole read's deadline from its start. Default five minutes. */
  readonly readMs?: number;
}

export interface BumpContext {
  readonly view: ImageUpdateView;
  readonly sourceId: string;
  readonly bump: ImageBumpConfig;
  readonly desiredState: DesiredStatePort;
}

export interface BumpEntry {
  readonly id: string;
  readonly image: string;
  readonly candidate: string;
  readonly proposal: ImageProposal;
  readonly branch: string;
  readonly at: string;
  readonly actor: Actor;
  /** The first stack the update names, for the Timeline entity. */
  readonly stack: { readonly host: string; readonly stack: string } | null;
}

export interface ImageUpdatesService {
  /** The configured sources. */
  sourceInfo(): readonly {
    readonly id: string;
    readonly adapter: string;
    readonly proposes: boolean;
  }[];
  /** Reads every source now and stores the read. Never throws for a source that fails. */
  read(input?: { readonly deadline?: Date }): Promise<ImageUpdateCheckView>;
  /** The findings in the Inbox now (unresolved), the sources' state and the last read. */
  list(): Promise<ImageUpdatesResponse>;
  get(id: string): Promise<ImageUpdateView | null>;
  /** The Inbox's findings: unresolved and not carried by a pending deploy plan. */
  active(): Promise<readonly ImageUpdateView[]>;
  /** Unresolved findings that a pending deploy plan carries, by plan id. */
  absorbedBy(): Promise<ReadonlyMap<string, readonly ImageUpdateView[]>>;
  checks(limit?: number): Promise<readonly ImageUpdateCheckView[]>;
  /** What a bump needs: the finding, its source's bump settings and desired-state source. */
  bumpContext(id: string): Promise<BumpContext>;
  recordBump(
    id: string,
    bump: { proposal: ImageProposal; branch: string; actor: Actor },
  ): Promise<void>;
  /** Bump pull requests opened, newest first, for the Timeline. */
  bumps(limit?: number): Promise<readonly BumpEntry[]>;
}

const PAGE = 200;
const MAX_PAGES = 25;
const MAX_SUMMARIES_PER_READ = 10;
const DEFAULT_READ_MS = 300_000;

export const notesHashOf = (text: string): string =>
  createHash("sha256").update(text).digest("hex").slice(0, 16);

const emptyResult: ImageSourceResult = { findings: [], notChecked: [], notComparable: 0 };

export const createImageUpdatesService = (
  opts: ImageUpdatesServiceOptions,
): ImageUpdatesService => {
  const { store } = opts;
  const clock = opts.clock ?? (() => new Date());
  const checks = createImageCheckStore(store);
  const described = opts.sources.map((s) => s.port.describe());
  const byId = new Map(opts.sources.map((s, i) => [described[i]?.id ?? "", s]));
  let running: Promise<ImageUpdateCheckView> | null = null;

  const filterOf = (s: ImageSourceInstance): SourceFilter => ({
    ignore: s.filter?.ignore ?? [],
    ignoreStacks: s.filter?.ignoreStacks ?? [],
    majors: s.filter?.majors ?? "include",
  });

  const openRecords = async (): Promise<ImageUpdateRecord[]> => {
    const out: ImageUpdateRecord[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < MAX_PAGES; page++) {
      const res = await store.query<ImageUpdateRecord>(
        "image-update",
        { where: { open: true } },
        { limit: PAGE, ...(cursor !== undefined ? { cursor } : {}) },
      );
      out.push(...res.items);
      if (res.nextCursor === null) break;
      cursor = res.nextCursor;
    }
    return out;
  };

  const write = async (prior: ImageUpdateRecord | null, next: ImageUpdateRecord): Promise<void> => {
    try {
      if (prior) await store.compareAndSet("image-update", next.id, prior.version, next);
      else await store.put("image-update", next);
    } catch (e) {
      if (isPortError(e, "Unreachable")) {
        throw new GateError("unreachable", "record store unreachable; try again");
      }
      throw e;
    }
  };

  const proposalOf = (r: ImageUpdateRecord): ImageProposal | null =>
    r.finding.proposal ?? r.bump?.proposal ?? null;

  const viewOf = (r: ImageUpdateRecord): ImageUpdateView => {
    const separate = r.finding.sourceIds.some(
      (id) => (byId.get(id)?.filter?.majors ?? "include") === "separate",
    );
    return {
      ...r.finding,
      proposal: proposalOf(r),
      summary: r.summary,
      stale: r.staleSources.length > 0,
      needsCare: r.finding.updateType === "major" && separate,
      canBump:
        proposalOf(r) === null &&
        r.finding.sourceIds.some((id) => {
          const s = byId.get(id);
          return s?.bump !== undefined && s.desiredState !== undefined;
        }),
      absorbedBy: null,
    };
  };

  const sortViews = (views: ImageUpdateView[]): ImageUpdateView[] =>
    views.sort(
      (a, b) =>
        typeRank(a.updateType) - typeRank(b.updateType) ||
        a.image.localeCompare(b.image) ||
        a.candidate.localeCompare(b.candidate),
    );

  const settled = (p: ImageProposal | null): boolean =>
    p !== null && (p.state === "merged" || p.state === "closed");

  const runRead = async (deadline: Date): Promise<ImageUpdateCheckView> => {
    const started = clock();
    const nowIso = started.toISOString();
    const results = await Promise.all(
      opts.sources.map(async (s, i) => {
        const id = described[i]?.id ?? "";
        try {
          return {
            id,
            adapter: described[i]?.adapter ?? "",
            ok: true as const,
            r: await s.port.listFindings(deadline),
            s,
          };
        } catch (e) {
          return {
            id,
            adapter: described[i]?.adapter ?? "",
            ok: false as const,
            word: imageErrorWordOf(e),
            s,
          };
        }
      }),
    );
    const failed = new Set(results.filter((x) => !x.ok).map((x) => x.id));

    const perSource = results.map((x) => ({
      sourceId: x.id,
      findings: applyFilter(x.ok ? x.r.findings : emptyResult.findings, filterOf(x.s)),
    }));
    const merged = mergeFindings(perSource);

    const existing = new Map((await openRecords()).map((r) => [r.id, r]));
    const reported = new Set<string>();
    const reportedCount = new Map<string, number>();
    for (const p of perSource) reportedCount.set(p.sourceId, p.findings.length);

    // Findings reported now: create or update, reopening one that had left.
    for (const m of merged) {
      reported.add(m.id);
      const prior =
        existing.get(m.id) ?? (await store.get<ImageUpdateRecord>("image-update", m.id));
      const keptStale = (prior?.seenBy ?? []).filter((id) => failed.has(id));
      const finding: ImageUpdateFinding = {
        id: m.id,
        sourceIds: [...new Set([...m.sourceIds, ...keptStale])].sort(),
        image: m.image,
        current: m.current,
        candidate: m.candidate,
        updateType: m.updateType,
        uses: [...m.uses],
        notes: {
          text:
            m.notes.text === null ? null : redactSecrets(m.notes.text).slice(0, NOTES_STORED_MAX),
          url: m.notes.url,
        },
        proposal: m.proposal,
        firstSeen: prior?.finding.firstSeen ?? nowIso,
        lastSeen: nowIso,
      };
      const next: ImageUpdateRecord = {
        id: m.id,
        version: (prior?.version ?? 0) + 1,
        createdAt: prior?.createdAt ?? started,
        open: true,
        finding,
        seenBy: finding.sourceIds,
        staleSources: keptStale,
        summary: prior?.summary ?? null,
        bump: prior?.bump ?? null,
        resolvedAt: null,
      };
      await write(prior ?? null, next);
      existing.set(m.id, next);
    }

    // Findings not reported now: kept (stale) when a source that served them failed, else resolved.
    for (const [id, r] of existing) {
      if (reported.has(id)) continue;
      const staleSources = r.seenBy.filter((s) => failed.has(s));
      const next: ImageUpdateRecord =
        staleSources.length > 0
          ? { ...r, version: r.version + 1, staleSources }
          : { ...r, version: r.version + 1, open: false, staleSources: [], resolvedAt: nowIso };
      await write(r, next);
      existing.set(id, next);
    }

    // A bump pull request's state: one that merged or closed ends the finding.
    if (opts.forge) {
      for (const [id, r] of existing) {
        const p = r.bump?.proposal;
        if (!r.open || !p || r.finding.proposal || p.state !== "open") continue;
        try {
          const pr = await opts.forge.getPullRequest(p.repo, p.number, deadline);
          if (pr && pr.state !== "open") {
            const bump: BumpRecord = {
              ...(r.bump as BumpRecord),
              proposal: { ...p, state: pr.state },
            };
            const next: ImageUpdateRecord = {
              ...r,
              version: r.version + 1,
              bump,
              open: false,
              resolvedAt: nowIso,
            };
            await write(r, next);
            existing.set(id, next);
          }
        } catch {
          // an unreadable pull request leaves the finding as it was
        }
      }
    }

    // A proposal that merged or closed ends the finding.
    for (const [id, r] of existing) {
      if (!r.open || !settled(proposalOf(r))) continue;
      const next: ImageUpdateRecord = {
        ...r,
        version: r.version + 1,
        open: false,
        resolvedAt: nowIso,
      };
      await write(r, next);
      existing.set(id, next);
    }

    // Summaries: once per finding, again only when the notes change; a model that fails is skipped.
    if (opts.summarizer) {
      let made = 0;
      for (const [id, r] of existing) {
        if (!r.open || r.finding.notes.text === null || made >= MAX_SUMMARIES_PER_READ) continue;
        if (r.summary?.notesHash === notesHashOf(r.finding.notes.text)) continue;
        try {
          const s = await opts.summarizer.summarize(r.finding, r.summary, deadline);
          made++;
          if (s) {
            const next: ImageUpdateRecord = { ...r, version: r.version + 1, summary: s };
            await write(r, next);
            existing.set(id, next);
          }
        } catch {
          // a failed summary leaves the raw notes
        }
      }
    }

    const sources: ImageSourceState[] = results.map((x) => {
      const base = { id: x.id, adapter: x.adapter };
      if (!x.ok) {
        return {
          ...base,
          state: "failed" as const,
          error: x.word,
          findings: [...existing.values()].filter((r) => r.open && r.staleSources.includes(x.id))
            .length,
          notChecked: [] as ImageNotChecked[],
          notComparable: 0,
          stale: true,
        };
      }
      return {
        ...base,
        state: "ok" as const,
        error: null,
        findings: reportedCount.get(x.id) ?? 0,
        notChecked: [...x.r.notChecked],
        notComparable: x.r.notComparable,
        stale: false,
      };
    });
    const finished = clock();
    return checks.append({
      at: nowIso,
      durationMs: Math.max(0, finished.getTime() - started.getTime()),
      sources,
      findingIds: merged.map((m) => m.id),
    });
  };

  const absorption = async (
    views: readonly ImageUpdateView[],
  ): Promise<Map<string, { planId: string; stack: string }>> => {
    const out = new Map<string, { planId: string; stack: string }>();
    if (!opts.absorb) return out;
    let pending: readonly PendingDeploy[];
    try {
      pending = await opts.absorb.pending();
    } catch {
      return out;
    }
    const texts = new Map<string, string | null>();
    const textOf = async (p: PendingDeploy): Promise<string | null> => {
      const key = `${p.planId}`;
      if (!texts.has(key)) {
        texts.set(
          key,
          (await opts.absorb?.declaredText(p.host, p.stack, p.revision).catch(() => null)) ?? null,
        );
      }
      return texts.get(key) ?? null;
    };
    for (const v of views) {
      for (const p of pending) {
        if (!v.uses.some((u) => u.host === p.host && u.stack === p.stack)) continue;
        const text = await textOf(p);
        if (text === null) continue;
        const esc = `${v.image}:${v.candidate}`.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        if (new RegExp(`${esc}(?![\\w.-])`).test(text)) {
          out.set(v.id, { planId: p.planId, stack: `${p.host}/${p.stack}` });
          break;
        }
      }
    }
    return out;
  };

  const views = async (): Promise<ImageUpdateView[]> => {
    const base = sortViews(
      (await openRecords()).filter((r) => !settled(proposalOf(r))).map(viewOf),
    );
    const abs = await absorption(base);
    return base.map((v) => ({ ...v, absorbedBy: abs.get(v.id) ?? null }));
  };

  return {
    sourceInfo: () => described,

    async read(input) {
      if (running) return running;
      const deadline =
        input?.deadline ?? new Date(clock().getTime() + (opts.readMs ?? DEFAULT_READ_MS));
      running = runRead(deadline).finally(() => {
        running = null;
      });
      return running;
    },

    async list() {
      const [findings, recent] = await Promise.all([views(), checks.recent(1)]);
      const last = recent[0] ?? null;
      const sources: ImageSourceState[] =
        last?.sources ??
        described.map((d) => ({
          id: d.id,
          adapter: d.adapter,
          state: "ok" as const,
          error: null,
          findings: 0,
          notChecked: [],
          notComparable: 0,
          stale: false,
        }));
      return { findings, sources, lastCheck: last ? { id: last.id, at: last.at } : null };
    },

    async get(id) {
      return (await views()).find((v) => v.id === id) ?? null;
    },

    async active() {
      return (await views()).filter((v) => v.absorbedBy === null);
    },

    async absorbedBy() {
      const out = new Map<string, ImageUpdateView[]>();
      for (const v of await views()) {
        if (!v.absorbedBy) continue;
        out.set(v.absorbedBy.planId, [...(out.get(v.absorbedBy.planId) ?? []), v]);
      }
      return out;
    },

    async checks(limit) {
      return checks.recent(limit);
    },

    async bumpContext(id) {
      const rec = await store.get<ImageUpdateRecord>("image-update", id);
      if (!rec || !rec.open) throw new GateError("image.unknown", "no such image update");
      const view = viewOf(rec);
      if (view.proposal !== null) {
        throw new GateError("image.has_proposal", "this update already has a pull request");
      }
      for (const sid of rec.finding.sourceIds) {
        const s = byId.get(sid);
        if (s?.bump && s.desiredState) {
          return { view, sourceId: sid, bump: s.bump, desiredState: s.desiredState };
        }
      }
      throw new GateError(
        "unsupported",
        "no source of this update is configured to open bump pull requests",
      );
    },

    async recordBump(id, bump) {
      const rec = await store.get<ImageUpdateRecord>("image-update", id);
      if (!rec) throw new GateError("image.unknown", "no such image update");
      const at = clock().toISOString();
      await write(rec, {
        ...rec,
        version: rec.version + 1,
        bump: { proposal: bump.proposal, branch: bump.branch, at, actor: bump.actor },
      });
    },

    async bumps(limit = 100) {
      const out: BumpEntry[] = [];
      let cursor: string | undefined;
      for (let page = 0; page < MAX_PAGES; page++) {
        const res = await store.query<ImageUpdateRecord>(
          "image-update",
          {},
          { limit: PAGE, ...(cursor !== undefined ? { cursor } : {}) },
        );
        for (const r of res.items) {
          if (r.bump) {
            out.push({
              id: r.id,
              image: r.finding.image,
              candidate: r.finding.candidate,
              proposal: r.bump.proposal,
              branch: r.bump.branch,
              at: r.bump.at,
              actor: r.bump.actor,
              stack: r.finding.uses[0]
                ? { host: r.finding.uses[0].host, stack: r.finding.uses[0].stack }
                : null,
            });
          }
        }
        if (res.nextCursor === null) break;
        cursor = res.nextCursor;
      }
      return out.sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, limit);
    },
  };
};
