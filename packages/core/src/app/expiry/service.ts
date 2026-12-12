// The expiry service (spec 065, ADR-0044): collects every configured source into one stored
// reading, serves the newest reading with states derived from the windows and the clock, and
// layers the app's window overrides over the file (one audited record, ADR-0043 style).
//
// A failing source keeps its last items, marked stale with the error word (D5). Nothing here holds
// a credential: adapters hold them, and messages are never stored, only words.
import {
  EXPIRY_KINDS,
  type ExpiryErrorWord,
  type ExpiryItemView,
  type ExpiryReportView,
  type ExpiryTunnelView,
  type ExpiryWindowsPatch,
  type ExpiryWindowsView,
  expiryWindowsPatchSchema,
} from "@infra-plane/contracts";
import { type Actor, actorKeyOf } from "../../domain/audit.js";
import { GateError } from "../../domain/plan.js";
import { isPortError, PortError } from "../../ports/errors.js";
import type { ExpirySourcePort } from "../../ports/expiry.js";
import type { RecordStorePort } from "../../ports/record-store.js";
import {
  createExpiryReadingStore,
  type ExpiryReadingRecord,
  type ExpiryWindowsRecord,
  type StoredExpiryItem,
  type StoredSourceStatus,
  type StoredTunnel,
  windowsRecordId,
} from "./records.js";
import { deriveExpiryState, deriveTunnelState, layerWindows, windowProblems } from "./state.js";

export interface ExpiryCollectResult {
  readonly at: Date;
  readonly sources: readonly StoredSourceStatus[];
  readonly items: number;
  readonly tunnels: number;
}

export interface ExpiryService {
  /** The newest reading with states at the clock's time; `configured: false` without a source. */
  report(): Promise<ExpiryReportView>;
  /** Reads every source once and stores one reading. */
  collect(deadline: Date): Promise<ExpiryCollectResult>;
  /**
   * Reads every source now (waiting out a read already in flight, so the result is not older than
   * this call) and returns the item's row as the new reading holds it; null when the item is not
   * in it. Used after a certificate renewal (spec 111) to see the new not-after.
   */
  recheck(itemId: string, deadline: Date): Promise<ExpiryItemView | null>;
  windows(): Promise<ExpiryWindowsView>;
  /**
   * Operator only. Replaces the app's overrides (an empty object clears them). `expectedVersion`
   * null means "no override record yet"; a number must match the stored version.
   */
  setWindows(
    actor: Actor,
    windows: ExpiryWindowsPatch,
    expectedVersion: number | null,
  ): Promise<ExpiryWindowsView & { readonly previous: ExpiryWindowsPatch }>;
  /** Names of the configured sources. */
  sourceNames(): readonly string[];
}

export interface ExpiryServiceOptions {
  readonly store: RecordStorePort;
  readonly clock: () => Date;
  readonly sources: readonly ExpirySourcePort[];
  /** The file's windows (the baseline the app overrides). */
  readonly fileWindows?: ExpiryWindowsPatch;
  readonly tunnelDownAfterMinutes?: number;
  /** Ids of the items a renewal entry covers (spec 111); their rows say `renewable`. */
  readonly renewableItems?: () => readonly string[];
  /** The longest one source may take. Default 60 s. */
  readonly sourceDeadlineMs?: number;
}

const wordOf = (err: unknown): ExpiryErrorWord => {
  if (isPortError(err, "Forbidden")) return "forbidden";
  if (isPortError(err, "NotFound")) return "not-found";
  if (isPortError(err, "Invalid")) return "invalid";
  if (isPortError(err, "Unsupported")) return "unsupported";
  if (err instanceof PortError && /timed? ?out|deadline/i.test(err.message)) return "timeout";
  return "unreachable";
};

export const createExpiryService = (opts: ExpiryServiceOptions): ExpiryService => {
  const { store, clock } = opts;
  const readings = createExpiryReadingStore(store);
  const fileWindows = opts.fileWindows ?? {};
  const downAfter = opts.tunnelDownAfterMinutes ?? 30;
  const sourceMs = opts.sourceDeadlineMs ?? 60_000;
  let inflight: Promise<ExpiryCollectResult> | null = null;

  const loadWindows = async (): Promise<ExpiryWindowsRecord | null> =>
    store.get<ExpiryWindowsRecord>("expiry-windows", windowsRecordId);

  const appPatch = (r: ExpiryWindowsRecord | null): ExpiryWindowsPatch =>
    r && !r.removed ? r.windows : {};

  const viewOf = async (): Promise<ExpiryWindowsView> => {
    const rec = await loadWindows();
    const layered = layerWindows(fileWindows, appPatch(rec));
    const live = rec && !rec.removed ? rec : null;
    return {
      configured: opts.sources.length > 0,
      version: live ? live.version : null,
      effective: layered.effective,
      baseline: layered.baseline,
      overrides: appPatch(rec),
      sources: layered.sources,
      tunnelDownAfterMinutes: downAfter,
      updatedAt: live ? live.updatedAt : null,
      updatedBy: live ? live.updatedBy : null,
    };
  };

  const collectOnce = async (deadline: Date): Promise<ExpiryCollectResult> => {
    const at = clock();
    const prev = (await readings.recent())[0];
    const items: StoredExpiryItem[] = [];
    const tunnels: StoredTunnel[] = [];
    const statuses: StoredSourceStatus[] = [];
    const atIso = at.toISOString();
    await Promise.all(
      opts.sources.map(async (src, n) => {
        const limit = Math.max(0, Math.min(sourceMs, deadline.getTime() - at.getTime()));
        const srcDeadline = new Date(at.getTime() + limit);
        let timer: ReturnType<typeof setTimeout> | undefined;
        const timeout = new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new PortError("Unreachable", "source read timed out")),
            limit,
          );
        });
        const prevStatus = prev?.sources.find((s) => s.name === src.name);
        const mine = { items: [] as StoredExpiryItem[], tunnels: [] as StoredTunnel[] };
        const carry = (word: ExpiryErrorWord, only?: ReadonlySet<string>): void => {
          for (const i of prev?.items ?? [])
            if (i.source === src.name && (!only || only.has(i.id)))
              mine.items.push({ ...i, stale: true, error: word });
          for (const t of prev?.tunnels ?? [])
            if (t.source === src.name && (!only || only.has(t.id)))
              mine.tunnels.push({ ...t, stale: true, error: word });
        };
        let status: StoredSourceStatus;
        try {
          const read = await Promise.race([src.read(srcDeadline), timeout]);
          const failed = new Map(read.errors.map((e) => [e.id, e.word] as const));
          for (const i of read.items) {
            if (failed.has(i.id)) continue;
            mine.items.push({
              id: i.id,
              source: src.name,
              kind: i.kind,
              subject: i.subject,
              entity: i.entity ?? null,
              notAfter: i.notAfter.toISOString(),
              detail: i.detail,
              stale: false,
              error: null,
              readAt: atIso,
            });
          }
          for (const t of read.tunnels) {
            if (failed.has(t.id)) continue;
            mine.tunnels.push({
              id: t.id,
              source: src.name,
              subject: t.subject,
              entity: t.entity ?? null,
              online: t.online,
              lastSeen: t.lastSeen ? t.lastSeen.toISOString() : null,
              stale: false,
              error: null,
              readAt: atIso,
            });
          }
          // A subject that failed keeps its last row, stale, with its own word.
          for (const [id, word] of failed) carry(word, new Set([id]));
          const firstWord = read.errors[0]?.word ?? null;
          status = {
            name: src.name,
            adapter: src.kind,
            ok: read.errors.length === 0,
            error: firstWord,
            at: atIso,
            lastGoodAt: read.errors.length === 0 ? atIso : (prevStatus?.lastGoodAt ?? null),
          };
        } catch (err) {
          const word = wordOf(err);
          // Rows taken from a read that then failed are dropped: the last good rows stand instead,
          // so a subject is never listed twice.
          mine.items.length = 0;
          mine.tunnels.length = 0;
          carry(word);
          status = {
            name: src.name,
            adapter: src.kind,
            ok: false,
            error: word,
            at: atIso,
            lastGoodAt: prevStatus?.lastGoodAt ?? null,
          };
        } finally {
          clearTimeout(timer);
        }
        // Keep the configured order of sources in the stored rows.
        statuses[n] = status;
        items.push(...mine.items);
        tunnels.push(...mine.tunnels);
      }),
    );
    await readings.append({
      at,
      items,
      tunnels,
      sources: statuses.filter((s): s is StoredSourceStatus => s !== undefined),
    });
    return {
      at,
      sources: statuses.filter((s): s is StoredSourceStatus => s !== undefined),
      items: items.length,
      tunnels: tunnels.length,
    };
  };

  const reportOf = async (): Promise<ExpiryReportView> => {
    const now = clock();
    const win = await viewOf();
    const latest: ExpiryReadingRecord | undefined = (await readings.recent())[0];
    const renewable = new Set(opts.renewableItems?.() ?? []);
    const items: ExpiryItemView[] = (latest?.items ?? [])
      .map((i): ExpiryItemView => {
        const d = deriveExpiryState(new Date(i.notAfter), win.effective[i.kind], now);
        return {
          id: i.id,
          kind: i.kind,
          subject: i.subject,
          entity: i.entity,
          notAfter: i.notAfter,
          detail: i.detail,
          source: i.source,
          state: d.state,
          daysLeft: d.daysLeft,
          stale: i.stale,
          error: i.error,
          readAt: i.readAt,
          ...(i.kind === "certificate" && renewable.has(i.id) ? { renewable: true } : {}),
        };
      })
      .sort((a, b) => Date.parse(a.notAfter) - Date.parse(b.notAfter) || a.id.localeCompare(b.id));
    const tunnels: ExpiryTunnelView[] = (latest?.tunnels ?? [])
      .map(
        (t): ExpiryTunnelView => ({
          id: t.id,
          subject: t.subject,
          entity: t.entity,
          online: t.online,
          lastSeen: t.lastSeen,
          source: t.source,
          state: deriveTunnelState(
            { online: t.online, lastSeen: t.lastSeen ? new Date(t.lastSeen) : null },
            downAfter,
            now,
          ),
          stale: t.stale,
          error: t.error,
          readAt: t.readAt,
        }),
      )
      .sort((a, b) => a.id.localeCompare(b.id));
    return {
      configured: opts.sources.length > 0,
      readAt: latest?.at ?? null,
      items,
      tunnels,
      sources: [...(latest?.sources ?? [])],
      windows: win.effective,
      tunnelDownAfterMinutes: downAfter,
    };
  };

  const collect = (deadline: Date): Promise<ExpiryCollectResult> => {
    inflight ??= collectOnce(deadline).finally(() => {
      inflight = null;
    });
    return inflight;
  };

  return {
    report: reportOf,
    sourceNames: () => opts.sources.map((s) => s.name),

    collect,

    async recheck(itemId, deadline) {
      // A read already running began before this call; let it finish, then read again.
      if (inflight) await inflight.catch(() => undefined);
      await collect(deadline);
      return (await reportOf()).items.find((i) => i.id === itemId) ?? null;
    },

    windows: viewOf,

    async setWindows(actor, windows, expectedVersion) {
      if (actor.kind !== "operator") {
        throw new GateError("not-operator", "only an operator can change the expiry windows");
      }
      if (opts.sources.length === 0) {
        throw new GateError("expiry.not_configured", "No expiry source is configured.");
      }
      const parsed = expiryWindowsPatchSchema.safeParse(windows);
      if (!parsed.success) {
        throw new GateError(
          "expiry.invalid",
          `invalid expiry windows: ${[...new Set(parsed.error.issues.map((i) => i.path.join(".") || "(windows)"))].join(", ")}`,
        );
      }
      const trial = layerWindows(fileWindows, parsed.data).effective;
      const problems = windowProblems(trial);
      if (problems.length > 0) {
        throw new GateError("expiry.invalid", `invalid expiry windows: ${problems.join("; ")}`);
      }
      const existing = await loadWindows();
      const live = existing && !existing.removed ? existing : null;
      if ((live?.version ?? null) !== expectedVersion) {
        throw new GateError("expiry.conflict", "The expiry windows changed; reload and try again.");
      }
      const previous = appPatch(existing);
      // Drop empty per-kind objects so "cleared" is a tombstone.
      const clean: Record<string, unknown> = {};
      for (const k of EXPIRY_KINDS) {
        const v = parsed.data[k];
        if (v && Object.keys(v).length > 0) clean[k] = v;
      }
      const now = clock();
      const removed = Object.keys(clean).length === 0;
      if (removed && !existing) return { ...(await viewOf()), previous };
      const next: ExpiryWindowsRecord = {
        id: windowsRecordId,
        version: existing ? existing.version + 1 : 1,
        createdAt: existing?.createdAt ?? now,
        windows: clean as ExpiryWindowsPatch,
        removed,
        updatedAt: now.toISOString(),
        updatedBy: actorKeyOf(actor),
      };
      try {
        if (existing) {
          await store.compareAndSet("expiry-windows", windowsRecordId, existing.version, next);
        } else await store.put("expiry-windows", next);
      } catch (err) {
        if (isPortError(err, "Exists") || isPortError(err, "VersionConflict")) {
          throw new GateError(
            "expiry.conflict",
            "The expiry windows changed; reload and try again.",
          );
        }
        throw err;
      }
      return { ...(await viewOf()), previous };
    },
  };
};
