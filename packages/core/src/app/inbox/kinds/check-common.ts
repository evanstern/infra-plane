// Shared by the check kinds (spec 045, SPEC 6.2): where a check's entity lives in the web, and the
// common fields of an item about one check.
import type { HealthCheckView, HealthSourceStatus } from "@infra-plane/contracts";
import {
  type EvidenceRow,
  fingerprintOf,
  type InboxEntity,
  type InboxGroup,
  type InboxItem,
  type InboxLink,
} from "../../../domain/inbox.js";
import type { CollectContext } from "../types.js";

export const HEALTH_REPORT: InboxLink = {
  label: "Health report",
  href: "/estate/reports/health",
};

/** The check's own row in the report. */
export const checkHref = (checkId: string): string =>
  `${HEALTH_REPORT.href}#${encodeURIComponent(checkId)}`;

export interface EntityPage {
  readonly kind: string;
  readonly id: string;
  readonly name: string;
  readonly href: string;
}

/** The page an entity key has (a VM, node or stack); null for a host, a workload or no entity. */
export const pageOf = (key: string | null, ctx: CollectContext): EntityPage | null => {
  if (key === null) return null;
  const at = key.indexOf(":");
  const kind = key.slice(0, at);
  const rest = key.slice(at + 1);
  if (kind === "vm") {
    const vm = ctx.inventory.vms.find((v) => String(v.ref.vmid) === rest);
    return { kind, id: rest, name: vm?.name ?? `VM ${rest}`, href: `/estate/vms/${rest}` };
  }
  if (kind === "node") {
    return { kind, id: rest, name: rest, href: `/estate/nodes/${encodeURIComponent(rest)}` };
  }
  if (kind === "stack") {
    const slash = rest.indexOf("/");
    return {
      kind,
      id: rest,
      name: slash > 0 ? rest.slice(slash + 1) : rest,
      href: `/estate/stacks/${encodeURIComponent(rest)}`,
    };
  }
  return null;
};

export interface CheckItemParts {
  readonly kind: string;
  readonly group: InboxGroup;
  readonly check: HealthCheckView;
  readonly state: "down" | "silent";
  readonly title: string;
  readonly rankReason: string;
  /** Opens the entity's Health tab (down) or the check in the report (silent). */
  readonly action: (page: EntityPage | null, check: HealthCheckView) => InboxLink;
}

/**
 * A detector the expiry service declares for one threshold of one item or tunnel (spec 065 D9).
 * It exists only to push through alert routes; the Inbox shows the expiry.* item of the subject
 * instead, so the check kinds and the alert group item leave it out (D8).
 */
export const isExpiryDetectorCheck = (c: Pick<HealthCheckView, "source" | "name">): boolean =>
  c.source === "detectors" && c.name.startsWith("expiry:");

const sourceStatus = (ctx: CollectContext, name: string): HealthSourceStatus | undefined =>
  ctx.health?.sources.find((s) => s.name === name);

/** The health checks in `state`; an item about one check per entry. */
export const checkItems = (
  ctx: CollectContext,
  parts: Omit<CheckItemParts, "check">,
): InboxItem[] =>
  (ctx.health?.checks ?? [])
    .filter((c) => c.state === parts.state && !isExpiryDetectorCheck(c))
    .map((check) => {
      const page = pageOf(check.entity, ctx);
      const status = sourceStatus(ctx, check.source);
      const stale = status ? !status.reachable : false;
      const entity: InboxEntity = page ?? {
        kind: "check",
        id: check.id,
        name: check.name,
        href: checkHref(check.id),
      };
      const evidence: EvidenceRow[] = [];
      if (check.last) {
        evidence.push({
          fact: `Last result ${check.last.success ? "passed" : "failed"}${
            check.last.message ? `: ${check.last.message}` : ""
          }`,
          source: `health: ${check.source}`,
          at: new Date(check.last.at),
          stale,
        });
      }
      evidence.push({
        fact: `Check ${check.name} (${check.kind}) is ${check.state}${
          check.group ? ` in group ${check.group}` : ""
        }`,
        source: `health: ${check.source}`,
        at: status?.readAt ? new Date(status.readAt) : ctx.now,
        stale,
      });
      return {
        id: `${parts.kind}:${check.id}`,
        kind: parts.kind,
        group: parts.group,
        pill: { family: "Check", state: parts.state },
        title: parts.title.replace("{check}", check.name),
        entity,
        since: check.since ? new Date(check.since) : null,
        sinceWord: parts.state,
        deadline: null,
        rankReason: parts.rankReason.replace("{check}", check.name),
        fingerprint: fingerprintOf([parts.kind, check.id, check.state, check.since]),
        action: parts.action(page, check),
        secondary: null,
        evidence,
        report: HEALTH_REPORT,
        note: null,
      };
    });
