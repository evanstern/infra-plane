// Coverage service (spec 046, research R3): one row per catalogued service, one cell per column
// the configured sources can speak to. A column exists only when its source is configured; a cell
// is absent when its evidence is (a stack the runtime has not seen, a runtime that reports no log
// cap). Nothing is stored: the matrix is computed from the sources' last reads on every call.
//
// The Needs you column (research R3) is first, from the Inbox, when an inbox service is given: a
// count of the shown Inbox items that sit on the service, its backup subject or its placement.
import type {
  BackupFlag,
  CheckState,
  Coverage,
  CoverageCell,
  CoverageColumn,
  CoverageRow,
  ExpiryItemView,
  ExpiryState,
} from "@infra-plane/contracts";
import type { CatalogEntry } from "../ports/service-catalog.js";
import type { Workload } from "../ports/workload-runtime.js";
import type { BackupState } from "./backups.js";
import type { CatalogService } from "./catalog.js";
import type { ExpiryService } from "./expiry/service.js";
import type { HealthService } from "./health.js";
import type { InboxService } from "./inbox/service.js";
import type { RuntimeInventoryService } from "./runtime-inventory.js";

export interface CoverageServiceOptions {
  readonly catalog: CatalogService;
  readonly clock: () => Date;
  /** Present: the Monitored column. */
  readonly health?: Pick<HealthService, "worstByEntity" | "report">;
  /** Present: the Backed up and Restore-tested columns. */
  readonly backups?: {
    state(): BackupState;
    refreshNow?(): Promise<void>;
  };
  /** Present: the Needs you column. A failed read leaves the column out. */
  readonly inbox?: Pick<InboxService, "list">;
  /** Present: the Expiry column (spec 065). A failed read, or no source, leaves the column out. */
  readonly expiry?: Pick<ExpiryService, "report">;
  /** Present: the Image-pinned and Log-capped columns. */
  readonly runtime?: Pick<RuntimeInventoryService, "stack" | "hosts">;
  /**
   * Whether a doc ref resolves (the context engine's answer). Default: a URL or `akashic:<id>`
   * resolves by shape alone.
   */
  readonly docResolves?: (ref: string) => boolean;
}

export interface CoverageService {
  get(): Promise<Coverage>;
}

const BACKED_UP_FLAGS: readonly BackupFlag[] = [
  "no-backup",
  "verification-failed",
  "overdue",
  "unscheduled",
  "size-drop",
];
const RESTORE_FLAGS: readonly BackupFlag[] = ["restore-failed", "unproven", "proof-stale"];

const FLAG_LABEL: Record<BackupFlag, string> = {
  "no-backup": "No backup",
  "restore-failed": "Restore failed",
  "verification-failed": "Verification failed",
  overdue: "Overdue",
  unscheduled: "Not scheduled",
  "size-drop": "Size drop",
  unproven: "Unproven",
  "proof-stale": "Proof stale",
};
const CHECK_LABEL: Record<CheckState, string> = {
  up: "Up",
  down: "Down",
  flapping: "Flapping",
  silent: "Silent",
};
const VERIFICATION_LABEL: Record<string, string> = {
  verified: "Verified",
  failed: "Verification failed",
  unverified: "Unverified",
  pending: "Pending",
};

const DEFAULT_DOC = /^(https?:\/\/\S+|akashic:\S+)$/;

const hrefOf = (service: string, tab: string): string => `/estate/services/${service}/${tab}`;

const gap = (
  column: CoverageColumn,
  service: string,
  tab: string,
  label: string,
  reason: string,
): CoverageCell => ({
  column,
  family: "coverage",
  state: "gap",
  label,
  href: hrefOf(service, tab),
  reason,
});
const covered = (
  column: CoverageColumn,
  service: string,
  tab: string,
  label: string,
): CoverageCell => ({
  column,
  family: "coverage",
  state: "covered",
  label,
  href: hrefOf(service, tab),
  reason: null,
});
const notApplicable = (
  column: CoverageColumn,
  service: string,
  tab: string,
  reason: string,
): CoverageCell => ({
  column,
  family: "coverage",
  state: "not-applicable",
  label: "Not applicable",
  href: hrefOf(service, tab),
  reason,
});

/** True for a ref that pins an image: a digest, or a tag other than `latest`. */
export const isPinnedImage = (ref: string): boolean => {
  if (ref.includes("@")) return true;
  const last = ref.slice(ref.lastIndexOf("/") + 1);
  const colon = last.lastIndexOf(":");
  if (colon < 0) return false;
  const tag = last.slice(colon + 1);
  return tag !== "" && tag !== "latest";
};

const INBOX_HREF = "/inbox";

const EXPIRY_LABEL: Record<ExpiryState, string> = {
  valid: "Valid",
  expiring: "Expiring",
  expired: "Expired",
};

/** The Expiry cell: the nearest item's state, or not applicable when none sits on the service. */
const EXPIRY_HREF = "/estate/reports/expiry";
const expiryCell = (name: string, nearest: ExpiryItemView | undefined): CoverageCell =>
  nearest
    ? {
        column: "expiry",
        family: "expiry",
        state: nearest.state,
        label: EXPIRY_LABEL[nearest.state],
        href: EXPIRY_HREF,
        reason: null,
      }
    : {
        ...notApplicable(
          "expiry",
          name,
          "health",
          "Nothing that expires is placed on this service.",
        ),
        href: EXPIRY_HREF,
      };

/** `<kind>:<id>` of an Inbox item's entity; a service item's id already carries its prefix. */
const itemKey = (entity: { kind: string; id: string }): string =>
  entity.id.startsWith(`${entity.kind}:`) ? entity.id : `${entity.kind}:${entity.id}`;

const needsYou = (n: number): CoverageCell => ({
  column: "needs-you",
  family: "count",
  state: String(n),
  label: n === 0 ? "Nothing" : n === 1 ? "1 needs you" : `${n} need you`,
  href: INBOX_HREF,
  reason: null,
});

const isGap = (c: CoverageCell): boolean => c.family === "backup-flag" || c.state === "gap";

const placementEntity = (e: CatalogEntry): string | null => {
  const p = e.placement;
  if (!p) return null;
  if ("stack" in p) return `stack:${p.stack}`;
  if ("host" in p) return `host:${p.host}`;
  return `vm:${p.vmid}`;
};

export const createCoverageService = (opts: CoverageServiceOptions): CoverageService => {
  const { catalog, health, backups, runtime } = opts;
  const docResolves = opts.docResolves ?? ((ref: string) => DEFAULT_DOC.test(ref));

  const monitored = (e: CatalogEntry, worst: ReadonlyMap<string, CheckState>): CoverageCell => {
    const key = placementEntity(e);
    const state = worst.get(`service:${e.name}`) ?? (key ? worst.get(key) : undefined);
    if (state === undefined) {
      return gap(
        "monitored",
        e.name,
        "health",
        "No checks",
        key === null
          ? "The service has no placement, so no check can be matched to it."
          : "No check is placed on this service.",
      );
    }
    return {
      column: "monitored",
      family: "check",
      state,
      label: CHECK_LABEL[state],
      href: hrefOf(e.name, "health"),
      reason: null,
    };
  };

  const backupCells = (e: CatalogEntry, state: BackupState): CoverageCell[] => {
    if (e.backup?.expected === "none") {
      return (["backed-up", "restore-tested"] as const).map((c) =>
        notApplicable(c, e.name, "backups", (e.backup as { reason: string }).reason),
      );
    }
    const key = e.backup?.expected === "subject" ? e.backup.subject : `service:${e.name}`;
    const s = state.subjects.find((x) => x.subject.key === key);
    if (!s) {
      const reason =
        e.backup === null
          ? "The catalog declares no backup and no backup subject is known for this service."
          : `The backup service does not know the subject ${key}.`;
      return [
        gap("backed-up", e.name, "backups", "No backup", reason),
        gap("restore-tested", e.name, "backups", "Not tested", reason),
      ];
    }
    const flagCell = (column: CoverageColumn, flag: BackupFlag): CoverageCell => ({
      column,
      family: "backup-flag",
      state: flag,
      label: FLAG_LABEL[flag],
      href: hrefOf(e.name, "backups"),
      reason: null,
    });
    const backedFlag = BACKED_UP_FLAGS.find((f) => s.flags.includes(f));
    const restoreFlag = RESTORE_FLAGS.find((f) => s.flags.includes(f));

    let backed: CoverageCell;
    if (backedFlag) backed = flagCell("backed-up", backedFlag);
    else if (s.newest === null) {
      backed = gap("backed-up", e.name, "backups", "No backup", "No successful backup is held.");
    } else {
      const v = s.newest.verification.state;
      backed = {
        column: "backed-up",
        family: "verification",
        state: v,
        label: VERIFICATION_LABEL[v] ?? v,
        href: hrefOf(e.name, "backups"),
        reason: null,
      };
    }
    let restore: CoverageCell;
    if (restoreFlag) restore = flagCell("restore-tested", restoreFlag);
    else if (s.proof.newestPassed === null) {
      restore = gap(
        "restore-tested",
        e.name,
        "backups",
        "Not tested",
        "No restore has been proven.",
      );
    } else {
      restore = {
        column: "restore-tested",
        family: "restore-proof",
        state: "passed",
        label: "Passed",
        href: hrefOf(e.name, "backups"),
        reason: null,
      };
    }
    return [backed, restore];
  };

  const documented = (e: CatalogEntry): CoverageCell => {
    if (e.docs.length === 0) {
      return gap("documented", e.name, "docs", "No docs", "The service lists no documentation.");
    }
    return e.docs.some((d) => docResolves(d.ref))
      ? covered("documented", e.name, "docs", "Documented")
      : gap(
          "documented",
          e.name,
          "docs",
          "Docs missing",
          "None of the listed documents can be found.",
        );
  };

  /** The workloads of the service's stack; "none" when the placement has no stack, null when unseen. */
  const workloadsOf = (e: CatalogEntry): Workload[] | "none" | null => {
    if (!runtime) return null;
    const p = e.placement;
    if (!p || !("stack" in p)) return "none";
    const slash = p.stack.indexOf("/");
    const detail = runtime.stack(p.stack.slice(0, slash), p.stack.slice(slash + 1));
    return detail ? [...detail.workloads] : null;
  };

  const imagePinned = (e: CatalogEntry, ws: Workload[] | "none"): CoverageCell => {
    if (ws === "none") {
      return notApplicable(
        "image-pinned",
        e.name,
        "overview",
        "The service is not placed on a stack.",
      );
    }
    const bad = ws.filter((w) => w.image === null || !isPinnedImage(w.image.ref));
    if (bad.length === 0) return covered("image-pinned", e.name, "overview", "Pinned");
    const names = bad.map((w) => w.image?.ref ?? `${w.name} (no image)`);
    return gap(
      "image-pinned",
      e.name,
      "overview",
      "Unpinned",
      `Not pinned to a tag or digest: ${names.join(", ")}.`,
    );
  };

  const logCapped = (e: CatalogEntry, ws: Workload[]): CoverageCell | null => {
    const reported = ws.filter((w) => w.logCap !== undefined && w.logCap !== null);
    if (reported.length === 0) return null;
    const uncapped = reported.filter((w) => w.logCap?.maxBytes === null);
    if (uncapped.length === 0) return covered("log-capped", e.name, "logs", "Capped");
    return gap(
      "log-capped",
      e.name,
      "logs",
      "Uncapped",
      `Logs grow without a cap: ${uncapped.map((w) => w.name).join(", ")}.`,
    );
  };

  /** Shown Inbox items per entity key, or null when there is no inbox or it cannot be read. */
  const inboxCounts = async (): Promise<Map<string, number> | null> => {
    if (!opts.inbox) return null;
    try {
      const list = await opts.inbox.list();
      const counts = new Map<string, number>();
      for (const g of list.groups) {
        for (const item of g.items) {
          const key = itemKey(item.entity);
          counts.set(key, (counts.get(key) ?? 0) + 1);
        }
      }
      return counts;
    } catch {
      return null;
    }
  };

  /** Expiry items by entity key, nearest first; null when there is no source or it cannot be read. */
  const expiryByEntity = async (): Promise<Map<string, ExpiryItemView[]> | null> => {
    if (!opts.expiry) return null;
    try {
      const report = await opts.expiry.report();
      if (!report.configured) return null;
      const by = new Map<string, ExpiryItemView[]>();
      for (const i of report.items) {
        if (i.entity === null) continue;
        by.set(i.entity, [...(by.get(i.entity) ?? []), i]);
      }
      return by;
    } catch {
      return null;
    }
  };

  return {
    async get() {
      const snap = await catalog.list();
      const inboxByEntity = await inboxCounts();
      const expiryBy = await expiryByEntity();
      if (backups && backups.state().readAt === null)
        await backups.refreshNow?.().catch(() => undefined);
      const worst = health ? health.worstByEntity() : new Map<string, CheckState>();
      const backupState = backups?.state() ?? null;

      const columns: CoverageColumn[] = [
        ...(inboxByEntity ? (["needs-you"] as const) : []),
        ...(health ? (["monitored"] as const) : []),
        ...(backups ? (["backed-up", "restore-tested"] as const) : []),
        ...(expiryBy ? (["expiry"] as const) : []),
        "documented",
        ...(runtime ? (["image-pinned", "log-capped"] as const) : []),
      ];

      const rows: CoverageRow[] = snap.entries.map((e) => {
        const cells: CoverageCell[] = [];
        const byColumn = new Map<CoverageColumn, CoverageCell>();
        if (inboxByEntity) {
          const keys = new Set([`service:${e.name}`]);
          const place = placementEntity(e);
          if (place) keys.add(place);
          if (e.backup?.expected === "subject") keys.add(e.backup.subject);
          let n = 0;
          for (const k of keys) n += inboxByEntity.get(k) ?? 0;
          byColumn.set("needs-you", needsYou(n));
        }
        if (health) byColumn.set("monitored", monitored(e, worst));
        if (backupState) for (const c of backupCells(e, backupState)) byColumn.set(c.column, c);
        if (expiryBy) {
          const keys = new Set([`service:${e.name}`]);
          const place = placementEntity(e);
          if (place) keys.add(place);
          const mine = [...keys].flatMap((k) => expiryBy.get(k) ?? []);
          mine.sort((a, b) => Date.parse(a.notAfter) - Date.parse(b.notAfter));
          byColumn.set("expiry", expiryCell(e.name, mine[0]));
        }
        byColumn.set("documented", documented(e));
        const ws = workloadsOf(e);
        if (ws !== null) {
          byColumn.set("image-pinned", imagePinned(e, ws));
          if (ws !== "none") {
            const lc = logCapped(e, ws);
            if (lc) byColumn.set("log-capped", lc);
          }
        }
        for (const column of columns) {
          const c = byColumn.get(column);
          if (c) cells.push(c);
        }
        return {
          service: e.name,
          displayName: e.displayName,
          entity: `service:${e.name}`,
          cells,
          gaps: cells.filter(isGap).length,
        };
      });
      rows.sort(
        (a, b) => b.gaps - a.gaps || (a.service < b.service ? -1 : a.service > b.service ? 1 : 0),
      );

      const iso = (d: Date | null) => (d === null ? null : d.toISOString());
      const sources: Coverage["sources"] = [
        {
          name: catalog.sourceName,
          reachable: snap.unreachable === null,
          readAt: iso(snap.readAt),
        },
        ...(health
          ? health.report({ findingsOnly: true }).sources.map((s) => ({
              name: s.name,
              reachable: s.reachable,
              readAt: s.readAt,
            }))
          : []),
        ...(backupState
          ? backupState.sources.map((s) => ({
              name: s.name,
              reachable: s.reachable,
              readAt: iso(s.lastReadAt),
            }))
          : []),
        ...(runtime
          ? runtime
              .hosts()
              .map((h) => ({ name: h.name, reachable: h.reachable, readAt: iso(h.readAt) }))
          : []),
      ];
      return { columns, rows, sources };
    },
  };
};
