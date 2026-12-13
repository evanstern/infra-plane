// The household status view (spec 133, ADR-0126): for each service the operator marked for the
// household, one of four plain states and, only when a person wrote one, a reason. It reads the
// catalog, the health rollup, the open incidents and the operator's notes, and builds the answer
// field by field from them: no host, address, VM id, check name or error text can reach the view,
// because nothing here copies one and the wire schema has no field for one.
//
// State mapping (documented in docs/household-status.md): the Check family rolls a service's
// checks up to the worst of `down`, `flapping`, `silent`, `up` (spec 045). Down is "Not working".
// Flapping (the check keeps changing between pass and fail) is "Slow": the service answers, but
// not reliably. Silent (the monitor stopped reporting) and no checks at all are "Unknown", because
// neither says the service is fine. Up is "Working".
import {
  type CheckState,
  type HouseholdReason,
  type HouseholdService,
  type HouseholdState,
  type HouseholdStatusView,
  householdStatusSchema,
} from "@infra-plane/contracts";
import type { CatalogEntry } from "../../ports/service-catalog.js";
import type { CatalogService } from "../catalog.js";
import type { HealthService } from "../health.js";
import type { IncidentService } from "../incidents/service.js";
import type { StatusNoteService } from "./notes.js";

export interface HouseholdStatusService {
  view(): Promise<HouseholdStatusView>;
}

export interface HouseholdStatusOptions {
  readonly clock: () => Date;
  /** Absent: no service is marked for the household, so the list is empty. */
  readonly catalog?: Pick<CatalogService, "list">;
  /** Absent: every state is `unknown`. */
  readonly health?: Pick<HealthService, "worstByEntity" | "entity">;
  /** Absent: no incident reason is ever shown. */
  readonly incidents?: Pick<IncidentService, "list">;
  readonly notes?: Pick<StatusNoteService, "active">;
}

/** The household word for a service's worst check state; `undefined` means no check is placed on it. */
export const householdStateOf = (worst: CheckState | undefined): HouseholdState => {
  switch (worst) {
    case "up":
      return "working";
    case "flapping":
      return "slow";
    case "down":
      return "not-working";
    default:
      return "unknown";
  }
};

const placementEntity = (e: CatalogEntry): string | null => {
  const p = e.placement;
  if (!p) return null;
  if ("stack" in p) return `stack:${p.stack}`;
  if ("host" in p) return `host:${p.host}`;
  return `vm:${p.vmid}`;
};

const RANK: Readonly<Record<CheckState, number>> = { down: 0, flapping: 1, silent: 2, up: 3 };

export const createHouseholdStatusService = (
  opts: HouseholdStatusOptions,
): HouseholdStatusService => ({
  async view() {
    const readAt = opts.clock().toISOString();
    const snapshot = opts.catalog ? await opts.catalog.list() : null;
    const shown = (snapshot?.entries ?? []).filter((e) => e.household?.show === true);
    if (shown.length === 0) return householdStatusSchema.parse({ services: [], readAt });

    const worst = opts.health?.worstByEntity() ?? new Map<string, CheckState>();
    // Incidents are listed newest first; an unresolved one that names the service (or the place
    // the service runs) is a reason. A failed read of incidents hides the reason, not the page.
    const open = opts.incidents
      ? await opts.incidents
          .list()
          .then((l) => l.incidents.filter((i) => i.status !== "resolved"))
          .catch(() => [])
      : [];

    const services: HouseholdService[] = [];
    for (const e of shown) {
      const place = placementEntity(e);
      const state = householdStateOf(
        worst.get(`service:${e.name}`) ?? (place ? worst.get(place) : undefined),
      );

      // When the state began: the earliest `since` among the checks that hold the worst state.
      let since: string | null = null;
      if (place && opts.health && (state === "not-working" || state === "slow")) {
        try {
          const checks = opts.health.entity(place).checks;
          const top = checks.reduce<number>((acc, c) => Math.min(acc, RANK[c.state]), 9);
          for (const c of checks) {
            if (RANK[c.state] === top && c.since !== null && (since === null || c.since < since)) {
              since = c.since;
            }
          }
        } catch {
          since = null;
        }
      }

      let reason: HouseholdReason | null = null;
      const note = await opts.notes?.active(e.name);
      if (note) {
        reason = { kind: "note", text: note.text };
      } else {
        const hit = open.find(
          (i) => i.entities.includes(`service:${e.name}`) || (place && i.entities.includes(place)),
        );
        if (hit) reason = { kind: "incident", text: hit.title };
      }

      services.push({
        id: e.name,
        name: e.household?.name ?? e.displayName ?? e.name,
        description: e.household?.description ?? null,
        state,
        reason,
        since,
      });
    }
    services.sort((a, b) => a.name.localeCompare(b.name));
    // Parsing through the strict schema is the last guard: an unexpected field would throw here.
    return householdStatusSchema.parse({ services, readAt });
  },
});
