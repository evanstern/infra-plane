// List filtering by scope (spec 113 D9c). Every list that names entities goes through one of these
// helpers: each takes `allow`, which answers whether the caller may read one entity key (null asks
// about an item that names no entity, which only an unscoped reader may see). The helpers are pure,
// so the API routes and the operations share them, and each has a test.
import { ENTITY_KEY_RE } from "@infra-plane/contracts";
import { ESTATE_RESOURCE } from "../../ports/authorization.js";
import { planResourceKey, resourceKeyOfInput, resourceKeyOfTarget } from "./resources.js";

export type Allow = (entityKey: string | null) => Promise<boolean>;

const keep = async <T>(
  items: readonly T[],
  allow: Allow,
  keysOf: (item: T) => readonly (string | null)[],
): Promise<T[]> => {
  const out: T[] = [];
  // One answer per entity key for the whole list: a long list names few distinct entities, and
  // each answer reads the person's record and bindings.
  const memo = new Map<string | null, Promise<boolean>>();
  const ask = (k: string | null): Promise<boolean> => {
    let hit = memo.get(k);
    if (hit === undefined) {
      hit = allow(k);
      memo.set(k, hit);
    }
    return hit;
  };
  for (const item of items) {
    const keys = keysOf(item);
    let ok = true;
    for (const k of keys.length === 0 ? [null] : keys) {
      if (!(await ask(k))) {
        ok = false;
        break;
      }
    }
    if (ok) out.push(item);
  }
  return out;
};

export const filterNodes = <T extends { readonly name: string }>(
  nodes: readonly T[],
  allow: Allow,
) => keep(nodes, allow, (n) => [`node:${n.name}`]);

/** VMs as the wire shows them (`vmid`). */
export const filterVms = <T extends { readonly vmid: number }>(vms: readonly T[], allow: Allow) =>
  keep(vms, allow, (v) => [`vm:${v.vmid}`]);

export const filterPlans = <T extends Parameters<typeof planResourceKey>[0]>(
  plans: readonly T[],
  allow: Allow,
) =>
  keep(plans, allow, (p) => {
    const k = planResourceKey(p);
    return [k === ESTATE_RESOURCE ? null : k];
  });

export const filterTimelineEvents = <T extends { readonly entity: string | null }>(
  events: readonly T[],
  allow: Allow,
) => keep(events, allow, (e) => [e.entity]);

/** The entity an audit entry names, or null when it names none (sign-in, estate-level calls). */
export const auditEntryKey = (e: {
  readonly target: Readonly<Record<string, unknown>> | null;
  readonly vmid?: number | null | undefined;
}): string | null =>
  resourceKeyOfTarget(e.target) ?? (typeof e.vmid === "number" ? `vm:${e.vmid}` : null);

export const filterAuditEntries = <
  T extends {
    readonly target: Readonly<Record<string, unknown>> | null;
    readonly vmid?: number | null | undefined;
  },
>(
  entries: readonly T[],
  allow: Allow,
) => keep(entries, allow, (e) => [auditEntryKey(e)]);

/** An inbox item's entity as a key; null for an entity kind with no place in the tree. */
export const inboxEntityKey = (e: {
  readonly kind: string;
  readonly id: string;
}): string | null => {
  const key = `${e.kind}:${e.id}`;
  return ENTITY_KEY_RE.test(key) ? key : null;
};

interface InboxItemLike {
  readonly entity: { readonly kind: string; readonly id: string };
}
interface InboxListLike<I extends InboxItemLike> {
  readonly groups: readonly { readonly group: string; readonly items: readonly I[] }[];
  readonly counts: Record<string, number>;
  readonly hidden: {
    readonly snoozed: readonly { readonly item: I }[];
    readonly dismissed: readonly { readonly item: I }[];
    readonly dismissedThisWeek: number;
  };
}

/** The Inbox list cut to what the caller may read; counts are recomputed from what is left. */
export const filterInboxList = async <I extends InboxItemLike, L extends InboxListLike<I>>(
  list: L,
  allow: Allow,
): Promise<L> => {
  const groups = [];
  const counts: Record<string, number> = { ...list.counts, total: 0 };
  for (const g of list.groups) {
    const items = await keep(g.items, allow, (i) => [inboxEntityKey(i.entity)]);
    counts[g.group] = items.length;
    counts.total = (counts.total ?? 0) + items.length;
    groups.push({ ...g, items });
  }
  const snoozed = await keep(list.hidden.snoozed, allow, (h) => [inboxEntityKey(h.item.entity)]);
  const dismissed = await keep(list.hidden.dismissed, allow, (h) => [
    inboxEntityKey(h.item.entity),
  ]);
  return { ...list, groups, counts, hidden: { ...list.hidden, snoozed, dismissed } };
};

/**
 * The Inbox list cut to the items shown for one entity (spec 142, "Needs you"). `entity` is the
 * entity key, `<kind>:<id>` (for example `vm:9001`). Only shown items stay: hidden ones (snoozed,
 * dismissed) are emptied, since "Needs you" lists what is open. Counts are recomputed.
 */
export const filterInboxListToEntity = <I extends InboxItemLike, L extends InboxListLike<I>>(
  list: L,
  entity: string,
): L => {
  const counts: Record<string, number> = { ...list.counts, total: 0 };
  const groups = list.groups.map((g) => {
    const items = g.items.filter((i) => `${i.entity.kind}:${i.entity.id}` === entity);
    counts[g.group] = items.length;
    counts.total = (counts.total ?? 0) + items.length;
    return { ...g, items };
  });
  return {
    ...list,
    groups,
    counts,
    hidden: { snoozed: [], dismissed: [], dismissedThisWeek: 0 },
  };
};

/** A runbook run is readable when every entity its steps name is, and it names at least one. */
export const filterRunbookRuns = <
  T extends {
    readonly steps: readonly { readonly input: Readonly<Record<string, unknown>> | null }[];
  },
>(
  runs: readonly T[],
  allow: Allow,
) =>
  keep(runs, allow, (r) => {
    const keys = new Set<string>();
    for (const s of r.steps) {
      const k = resourceKeyOfInput(s.input);
      if (k !== ESTATE_RESOURCE) keys.add(k);
    }
    return [...keys].length === 0 ? [null] : [...keys];
  });

/** An agent run is about the entity its subject names, when the subject is an entity key. */
export const filterAgentRuns = <T extends { readonly subject: string | null }>(
  runs: readonly T[],
  allow: Allow,
) =>
  keep(runs, allow, (r) => [
    r.subject !== null && ENTITY_KEY_RE.test(r.subject) ? r.subject : null,
  ]);

/** Catalog services are placed through the tree as `service:<name>`. */
export const filterServices = <T extends { readonly name: string }>(
  services: readonly T[],
  allow: Allow,
) => keep(services, allow, (s) => [`service:${s.name}`]);

interface KnowledgeGraphLike {
  readonly entities: readonly { readonly key: string }[];
  readonly edges: readonly { readonly from: string; readonly to: string }[];
  readonly documents: readonly {
    readonly links: readonly { readonly key: string }[];
  }[];
}

/**
 * The knowledge graph cut to what the caller may read (spec 132): entities they may not read go,
 * with the edges that touch them; a document keeps only its links to readable entities and is
 * dropped when none is left, so a document about an out-of-scope entity never shows.
 */
export const filterKnowledgeGraph = async <V extends KnowledgeGraphLike>(
  view: V,
  allow: Allow,
): Promise<V> => {
  const entities = await keep(view.entities, allow, (e) => [e.key]);
  const readable = new Set(entities.map((e) => e.key));
  const edges = view.edges.filter((e) => readable.has(e.from) && readable.has(e.to));
  const documents = view.documents
    .map((d) => ({ ...d, links: d.links.filter((l) => readable.has(l.key)) }))
    .filter((d) => d.links.length > 0);
  return { ...view, entities, edges, documents };
};
