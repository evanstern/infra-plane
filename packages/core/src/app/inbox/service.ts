// The Inbox service (spec 034): walks the kind registry over the built services, ranks the items,
// filters them by their dispositions (snooze, dismiss), and explains what is quiet.
//
// Dispositions are `inbox-disposition` records, one per item id, written with compare-and-set.
// The service does not write audit entries: each surface audits its own calls (the UI route's
// `audited` wrapper, the operation invoker), like the write gate, so nothing is audited twice.
import { type Actor, actorKeyOf } from "../../domain/audit.js";
import { newId } from "../../domain/ids.js";
import {
  type ActiveDisposition,
  activeDispositionOf,
  applyDispositions,
  countsOf,
  type Disposition,
  type DispositionKind,
  type HiddenItem,
  INBOX_GROUPS,
  type InboxCounts,
  type InboxGroup,
  type InboxItem,
  type InboxPill,
  rank,
  validateReason,
  validateUntil,
} from "../../domain/inbox.js";
import { effectiveStatus, GateError, type PlanRecord } from "../../domain/plan.js";
import {
  RESEARCH_QUESTION_MAX,
  RESEARCH_SCHEMA_VERSION,
  RESEARCH_SOURCES_MAX,
  type ResearchItemRecord,
} from "../../domain/research.js";
import { isPortError } from "../../ports/errors.js";
import type { RecordStorePort } from "../../ports/record-store.js";
import type { AgentRunService } from "../agent-runs/runs.js";
import type { BackupService } from "../backups.js";
import type { DeployService } from "../deploys.js";
import type { DiscoveryService } from "../discovery/service.js";
import type { DriftService } from "../drift.js";
import type { DriftCheckService } from "../drift-checks/service.js";
import type { DrillService } from "../drills/service.js";
import type { ContextEngineService } from "../engines/service.js";
import type { ExpiryService } from "../expiry/service.js";
import type { HealthService } from "../health.js";
import type { HygieneService } from "../hygiene/service.js";
import type { ImageUpdatesService } from "../image-updates/service.js";
import type { InventoryService } from "../inventory.js";
import type { MemoryService } from "../memory/service.js";
import type { NetworkService } from "../network/service.js";
import type { ProvisioningService } from "../provisioning/service.js";
import type { SandboxService } from "../sandbox/service.js";
import type { SecretsService } from "../secrets.js";
import type { StorageService } from "../storage/service.js";
import { withIncidentBodies } from "./kinds/incident-open.js";
import { INBOX_KINDS } from "./kinds.js";
import type { CollectContext, InboxKind, StorageFact } from "./types.js";

const DAY_MS = 86_400_000;
const PAGE = 100;
const MAX_PAGES = 50;

export interface InboxGroupView {
  readonly group: InboxGroup;
  readonly items: readonly InboxItem[];
}

export interface InboxList {
  /** All three groups in order; a group may hold no items. */
  readonly groups: readonly InboxGroupView[];
  /** Items shown (not snoozed or dismissed). */
  readonly counts: InboxCounts;
  readonly hidden: {
    readonly snoozed: readonly HiddenItem[];
    readonly dismissed: readonly HiddenItem[];
    /** Dismissals made within the last 7 days. */
    readonly dismissedThisWeek: number;
  };
}

export interface InboxItemDetail {
  readonly item: InboxItem;
  /** The snooze or dismissal in force; null when the item is shown. */
  readonly disposition: ActiveDisposition | null;
}

export interface QuietLine {
  readonly pill: InboxPill;
  readonly count: number;
  readonly text: string;
  readonly href: string;
}

export type CheckState = "up" | "down" | "silent";

export interface SourceLine {
  readonly name: string;
  readonly kind: "hypervisor" | "archive";
  /** What the line reads: the live inventory, or a backup source. One host can have both. */
  readonly reads: "inventory" | "backups";
  /** What the operator sees: the product and what is read, for example "Proxmox: VMs". */
  readonly label: string;
  readonly check: CheckState;
  /** Last successful read; null when there has been none. */
  readonly lastReadAt: Date | null;
  readonly reason: string | null;
}

export interface InboxQuiet {
  readonly lines: readonly QuietLine[];
  readonly sources: readonly SourceLine[];
  readonly reporting: { readonly up: number; readonly total: number };
  /** The ranking rule in plain words. */
  readonly rule: string;
}

export const RANKING_RULE =
  "Items sit in the group their kind belongs to, and the oldest comes first within a group; an item never moves to another group by itself.";

export interface InboxService {
  list(): Promise<InboxList>;
  /** Throws GateError not-found when no item has this id. */
  item(id: string): Promise<InboxItemDetail>;
  /** Hides the item until `until`. Throws GateError bad-input, not-found, not-operator. */
  snooze(
    actor: Actor,
    id: string,
    input: { reason: unknown; until: unknown },
  ): Promise<InboxItemDetail>;
  /** Hides the item until its facts change. */
  dismiss(actor: Actor, id: string, input: { reason: unknown }): Promise<InboxItemDetail>;
  /** Returns a snoozed or dismissed item to its group. */
  undo(actor: Actor, id: string): Promise<InboxItemDetail>;
  /**
   * Opens a `research.open` item for an abstained question (spec 072 D5). The same question of the
   * same conversation opens one item, however many times it is asked for. Throws GateError
   * bad-input and not-operator.
   */
  openResearch(
    actor: Actor,
    input: {
      readonly conversationId: string;
      readonly question: string;
      readonly sourcesSearched: readonly string[];
      readonly abstainReason: string;
      /** All the questions of a retrospective knowledge-gap proposal (spec 177 D7). */
      readonly questions?: readonly string[];
    },
  ): Promise<InboxItemDetail>;
  quiet(): Promise<InboxQuiet>;
  counts(): Promise<InboxCounts>;
}

export interface InboxServiceOptions {
  readonly store: RecordStorePort;
  readonly clock: () => Date;
  readonly backups: Pick<BackupService, "state" | "refreshNow">;
  readonly inventory: Pick<InventoryService, "snapshot">;
  /** The hypervisor product named in the Quiet panel, for example "Proxmox". Required: no default. */
  readonly hypervisorLabel: string;
  /** The agent runs held in input-required, for `run.waiting` (spec 052). Absent: none. */
  readonly runs?: Pick<AgentRunService, "waiting">;
  /** The health service (spec 045); without it the check kinds collect nothing. */
  readonly health?: Pick<HealthService, "report">;
  /** The storage service (spec 060); without it `storage.will-fill` collects nothing. */
  readonly storage?: Pick<StorageService, "report" | "forecast">;
  /** The drift service (spec 056); without it the drift kind collects nothing. */
  readonly drift?: Pick<DriftService, "report">;
  /** The drift checks (spec 073); without them the config evidence and `iac.drifted` are absent. */
  readonly driftChecks?: Pick<DriftCheckService, "latestSucceeded">;
  /** The secrets service (spec 057); without it the secret kind collects nothing. */
  readonly secrets?: Pick<SecretsService, "inventory">;
  /** The host hygiene service (spec 048); without it the hygiene kind collects nothing. */
  readonly hygiene?: Pick<HygieneService, "report">;
  /** The expiry service (spec 065); without it the expiry kinds collect nothing. */
  readonly expiry?: Pick<ExpiryService, "report">;
  /** The discovery service (spec 129); without it `device.unknown` collects nothing. */
  readonly discovery?: Pick<DiscoveryService, "devices">;
  /** The restore-drill service (spec 049); without it no drill item or action appears. */
  /** Sandboxes the reaper could not close (spec 181). */
  readonly sandbox?: Pick<SandboxService, "stuck">;
  readonly drills?: Pick<DrillService, "leftovers"> & Partial<Pick<DrillService, "kinds">>;
  /** The deploy records (spec 058); without them the deploy kind collects nothing. */
  readonly deploys?: Pick<DeployService, "failures">;
  /** The network service (spec 074); without it `network.out-of-sync` collects nothing. */
  readonly network?: Pick<NetworkService, "drift">;
  /** The "Declare incident" suggestion threshold in ms (spec 066 D3); default 15 minutes. */
  readonly incidentSuggestAfterMs?: number;
  /** The provisioning service (spec 076); without it `vm.proposal` collects nothing. */
  readonly provisioning?: Pick<ProvisioningService, "list">;
  /** The image-updates service (spec 075); without it `image.update` collects nothing. */
  readonly imageUpdates?: Pick<ImageUpdatesService, "active" | "absorbedBy">;
  /** The context engines (spec 085); without them `engine.unreachable` collects nothing. */
  readonly engines?: Pick<ContextEngineService, "unreachable">;
  /** The memory wiki (spec 179); without it no memory item exists. */
  readonly memory?: Pick<MemoryService, "pending" | "expiring">;
  /** Defaults to the built kinds; a slice (or a test) passes its own list. */
  readonly kinds?: readonly InboxKind[];
}

const REPORT_BACKUPS = "/estate/reports/backups";

export const createInboxService = (opts: InboxServiceOptions): InboxService => {
  const { store, clock, backups, inventory, health, hygiene, drift } = opts;
  const kinds = opts.kinds ?? INBOX_KINDS;

  /** Plans whose effective status is `status` now: a live plan past its expiry is not. */
  const livePlans = async (status: "pending" | "approved", now: Date): Promise<PlanRecord[]> => {
    const out: PlanRecord[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < MAX_PAGES; page++) {
      const res = await store.query<PlanRecord>(
        "plan",
        { where: { status } },
        { limit: PAGE, ...(cursor !== undefined ? { cursor } : {}) },
      );
      out.push(...res.items.filter((p) => effectiveStatus(p, now) === status));
      if (res.nextCursor === null) break;
      cursor = res.nextCursor;
    }
    return out;
  };

  const loadDispositions = async (): Promise<Disposition[]> => {
    const out: Disposition[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < MAX_PAGES; page++) {
      const res = await store.query<Disposition>(
        "inbox-disposition",
        {},
        { limit: PAGE, ...(cursor !== undefined ? { cursor } : {}) },
      );
      out.push(...res.items);
      if (res.nextCursor === null) break;
      cursor = res.nextCursor;
    }
    return out;
  };

  /** The filling and full subjects with their forecasts; a storage read that fails gives none. */
  const storageFacts = async (): Promise<StorageFact[]> => {
    if (!opts.storage) return [];
    try {
      const report = await opts.storage.report();
      const facts: StorageFact[] = [];
      for (const subject of report.subjects) {
        if (subject.capacity !== "filling" && subject.capacity !== "full") continue;
        const instance = "instance" in subject ? subject.instance : null;
        const stale =
          instance !== null && report.instances.some((i) => i.name === instance && !i.reachable);
        facts.push({ subject, forecast: await opts.storage.forecast(subject.key), stale });
      }
      return facts;
    } catch {
      return [];
    }
  };

  /** Every item, ranked, before dispositions; plus the context the kinds saw. */
  const gather = async () => {
    const now = clock();
    if (backups.state().readAt === null) await backups.refreshNow().catch(() => undefined);
    // A drift report that cannot be built leaves its kind quiet; it never takes the Inbox down.
    const driftReport = drift ? await drift.report().catch(() => undefined) : undefined;
    // The latest check that succeeded; one that cannot be read leaves its evidence out.
    const driftCheck = opts.driftChecks
      ? await opts.driftChecks.latestSucceeded().catch(() => null)
      : null;
    // Likewise an unreadable inventory leaves the secret kind quiet.
    const secretInventory = opts.secrets
      ? await opts.secrets.inventory().catch(() => undefined)
      : undefined;
    const ctx: CollectContext = {
      now,
      pendingPlans: await livePlans("pending", now),
      approvedPlans: await livePlans("approved", now),
      backups: backups.state(),
      inventory: inventory.snapshot(),
      ...(opts.runs ? { waitingRuns: await opts.runs.waiting() } : {}),
      ...(health ? { health: health.report() } : {}),
      ...(opts.storage ? { storage: await storageFacts() } : {}),
      ...(driftReport ? { drift: driftReport } : {}),
      ...(driftCheck ? { driftCheck } : {}),
      ...(secretInventory ? { secrets: secretInventory } : {}),
      ...(hygiene ? { hygiene: await hygiene.report() } : {}),
      ...(opts.expiry ? await expiryFacts(opts.expiry) : {}),
      ...(opts.discovery
        ? { devices: await opts.discovery.devices({ state: "unknown" }).catch(() => []) }
        : {}),
      ...(opts.drills
        ? {
            drillsConfigured: opts.drills.kinds?.().vm ?? true,
            drillArchiveConfigured: opts.drills.kinds?.().archive ?? false,
            drillLeftovers: await opts.drills.leftovers().catch(() => []),
          }
        : {}),
      ...(opts.sandbox ? { sandboxStuck: await opts.sandbox.stuck().catch(() => []) } : {}),
      ...(opts.deploys ? { failedDeploys: await opts.deploys.failures().catch(() => []) } : {}),
      ...(opts.network ? { networkDrift: await opts.network.drift().catch(() => []) } : {}),
      ...(opts.incidentSuggestAfterMs !== undefined
        ? { incidentSuggestAfterMs: opts.incidentSuggestAfterMs }
        : {}),
      ...(opts.provisioning ? { vmProposals: await opts.provisioning.list().catch(() => []) } : {}),
      ...(opts.imageUpdates
        ? {
            imageUpdates: await opts.imageUpdates.active().catch(() => []),
            imageUpdatesByPlan: await opts.imageUpdates.absorbedBy().catch(() => new Map()),
          }
        : {}),
      ...(opts.engines ? { engines: await opts.engines.unreachable().catch(() => []) } : {}),
      ...(opts.memory ? { memory: await memoryFacts(opts.memory) } : {}),
      store,
    };
    const collected = await Promise.all(kinds.map((k) => k.collect(ctx)));
    const all = await withIncidentBodies(collected.flat(), store);
    return { now, ctx, items: rank(all) };
  };

  // A memory repository that cannot be read leaves its items out; it never takes the Inbox down.
  const memoryFacts = async (m: NonNullable<InboxServiceOptions["memory"]>) => ({
    pending: await m.pending().catch(() => []),
    expiring: await m.expiring().catch(() => []),
  });

  // An unreadable expiry report leaves its kinds quiet; it never takes the Inbox down.
  const expiryFacts = async (e: Pick<ExpiryService, "report">) => {
    const report = await e.report().catch(() => undefined);
    return report?.configured ? { expiry: report } : {};
  };

  const detailOf = async (id: string): Promise<InboxItemDetail> => {
    const { now, items } = await gather();
    const item = items.find((i) => i.id === id);
    if (!item) throw new GateError("not-found", `no such inbox item: ${id}`);
    const rec = await store.get<Disposition>("inbox-disposition", id);
    return { item, disposition: activeDispositionOf(item, rec ?? undefined, now) };
  };

  const write = async (
    actor: Actor,
    id: string,
    kind: DispositionKind,
    reason: string,
    until: Date | null,
  ): Promise<InboxItemDetail> => {
    const { now, items } = await gather();
    const item = items.find((i) => i.id === id);
    if (!item) throw new GateError("not-found", `no such inbox item: ${id}`);
    const existing = await store.get<Disposition>("inbox-disposition", id);
    if (kind === "cleared" && activeDispositionOf(item, existing ?? undefined, now) === null) {
      throw new GateError("bad-input", "the item is not snoozed or dismissed");
    }
    const next: Disposition = {
      id,
      version: existing ? existing.version + 1 : 1,
      createdAt: existing?.createdAt ?? now,
      itemId: id,
      kind,
      reason,
      until: until ? until.toISOString() : null,
      fingerprint: item.fingerprint,
      actor,
      at: now.toISOString(),
    };
    try {
      if (existing) await store.compareAndSet("inbox-disposition", id, existing.version, next);
      else await store.put("inbox-disposition", next);
    } catch (e) {
      if (isPortError(e, "VersionConflict") || isPortError(e, "Exists")) {
        throw new GateError("stale-version", "the item changed while you were writing; try again");
      }
      if (isPortError(e, "Unreachable")) {
        throw new GateError("unreachable", "record store unreachable; try again");
      }
      throw e;
    }
    return { item, disposition: activeDispositionOf(item, next, now) };
  };

  const requireActor = (actor: Actor): void => {
    if (actor.kind === "anonymous" || actor.kind === "system") {
      throw new GateError("not-operator", "only an operator or an agent key can change the inbox");
    }
  };

  const list = async (): Promise<InboxList> => {
    const { now, items } = await gather();
    const split = applyDispositions(items, await loadDispositions(), now);
    const weekAgo = now.getTime() - 7 * DAY_MS;
    return {
      groups: INBOX_GROUPS.map((group) => ({
        group,
        items: split.visible.filter((i) => i.group === group),
      })),
      counts: countsOf(split.visible),
      hidden: {
        snoozed: split.snoozed,
        dismissed: split.dismissed,
        dismissedThisWeek: split.dismissed.filter((h) => h.disposition.at.getTime() >= weekAgo)
          .length,
      },
    };
  };

  return {
    list,

    item: detailOf,

    async snooze(actor, id, input) {
      requireActor(actor);
      const reason = validateReason(input.reason);
      const until = validateUntil(input.until, clock());
      return write(actor, id, "snooze", reason, until);
    },

    async dismiss(actor, id, input) {
      requireActor(actor);
      return write(actor, id, "dismiss", validateReason(input.reason), null);
    },

    async undo(actor, id) {
      requireActor(actor);
      return write(actor, id, "cleared", "undone", null);
    },

    async openResearch(actor, input) {
      requireActor(actor);
      const question = input.question.trim();
      if (question === "" || question.length > RESEARCH_QUESTION_MAX) {
        throw new GateError("bad-input", "the question is empty or too long");
      }
      if (input.conversationId.trim() === "" || input.abstainReason.trim() === "") {
        throw new GateError("bad-input", "a conversation and an abstain reason are required");
      }
      if (input.sourcesSearched.length > RESEARCH_SOURCES_MAX) {
        throw new GateError("bad-input", "too many sources listed");
      }
      const found = await store.query<ResearchItemRecord>(
        "research-item",
        { where: { conversationId: input.conversationId } },
        { limit: PAGE },
      );
      let record = found.items.find((r) => r.question === question);
      if (!record) {
        record = {
          id: newId("research"),
          version: 1,
          createdAt: clock(),
          schema: RESEARCH_SCHEMA_VERSION,
          state: "open",
          conversationId: input.conversationId,
          question,
          sourcesSearched: [...input.sourcesSearched],
          abstainReason: input.abstainReason,
          createdBy: actorKeyOf(actor),
          ...(input.questions && input.questions.length > 1
            ? {
                questions: input.questions
                  .slice(0, 50)
                  .map((q) => q.slice(0, RESEARCH_QUESTION_MAX)),
              }
            : {}),
        };
        try {
          await store.put("research-item", record);
        } catch (e) {
          if (isPortError(e, "Unreachable")) {
            throw new GateError("unreachable", "record store unreachable; try again");
          }
          throw e;
        }
      }
      return detailOf(`research.open:${record.id}`);
    },

    async counts() {
      return (await list()).counts;
    },

    async quiet() {
      const { ctx, items } = await gather();
      const lines: QuietLine[] = [];
      const subjects = ctx.backups.subjects;
      if (subjects.length > 0) {
        const quiet = subjects.filter(
          (s) =>
            s.newest?.verification.state === "verified" &&
            !items.some((i) => i.id.endsWith(`:${s.subject.key}`)),
        ).length;
        lines.push({
          pill: { family: "Verification", state: "verified" },
          count: quiet,
          text: `${quiet} of ${subjects.length} backup subjects: newest backup verified`,
          href: REPORT_BACKUPS,
        });
      }
      if (ctx.pendingPlans.length === 0) {
        lines.push({
          pill: { family: "Plan", state: "pending" },
          count: 0,
          text: "No plan waiting",
          href: "/plans",
        });
      }

      const inv = ctx.inventory;
      const product = opts.hypervisorLabel;
      const sources: SourceLine[] = [
        {
          name: "hypervisor",
          kind: "hypervisor",
          reads: "inventory",
          label: `${product}: VMs`,
          check: inv.confirmedAt === null ? "silent" : inv.stale ? "down" : "up",
          lastReadAt: inv.confirmedAt,
          reason:
            inv.confirmedAt === null
              ? "no report yet"
              : inv.stale
                ? "the last read failed; showing the last good state"
                : null,
        },
        ...ctx.backups.sources.map((s): SourceLine => {
          const check: CheckState =
            s.error !== null ? "down" : s.lastReadAt === null ? "silent" : "up";
          return {
            name: s.name,
            kind: s.kind,
            reads: "backups",
            label:
              s.kind === "hypervisor"
                ? `${product}: backups`
                : s.name === "archive"
                  ? "Backup archive"
                  : `Backup archive: ${s.name}`,
            check,
            lastReadAt: s.lastReadAt,
            reason: check === "down" ? s.error : check === "silent" ? "no report yet" : null,
          };
        }),
      ];
      return {
        lines,
        sources,
        reporting: { up: sources.filter((s) => s.check === "up").length, total: sources.length },
        rule: RANKING_RULE,
      };
    },
  };
};
