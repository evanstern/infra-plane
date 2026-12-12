// What the service layout route hands its tab routes (spec 046): the catalog entry, the stack it
// runs on when the runtime knows it, its coverage row and its health. The loader lives here, not in
// the route module (route-chunk splitting, spec 043 D15).
import type { CoverageRow, TimelineEventView } from "@infra-plane/contracts";
import {
  type CatalogEntry,
  type EntityHealth,
  type FactDisagreement,
  getBackupSubject,
  getCoverage,
  getInventory,
  getLogStore,
  getRuntimeHosts,
  getService,
  getServiceDisagreements,
  getStackDetail,
  type LogStore,
  listTimeline,
} from "~/lib/api";
import { hasDependencyEdges, loadDependenciesOrNull } from "~/lib/dependencies";
import { hasHealthContent, loadEntityHealthOrNull } from "~/lib/health";
import { loadNetworkTabsOrNull } from "~/lib/network";
import { parseStackKey } from "~/lib/runtime";
import { hasSecretRows, loadSecretsOrNull } from "~/lib/secrets";
import {
  backupSubjectKey,
  changesEntityKey,
  placementEntityKey,
  serviceTabs,
} from "~/lib/services";
import type { StackLayoutData } from "~/lib/stack-layout";

export interface ServiceLayoutData {
  name: string;
  /** Null when the catalog has no entry by that name. */
  entry: CatalogEntry | null;
  tabs: string[];
  /** The stack the service runs on; null when it has none, or the runtime does not report it. */
  stack: StackLayoutData | null;
  /** The placement names a stack the runtime does not report. */
  placementMissing: boolean;
  /** The VM the service runs on (through its stack, host or vmid), when the inventory knows it. */
  vm: { vmid: number; name: string; node: string } | null;
  /** Its row of the coverage matrix. */
  row: CoverageRow | null;
  /** The entity health the Health tab shows; null when nothing reports on the service. */
  health: EntityHealth | null;
  /** The backup subject the Backups tab shows; null when there is none. */
  backupKey: string | null;
  /** Catalog facts that live state contradicts (spec 056); empty when none, or when it could not be read. */
  disagreements: FactDisagreement[];
  /** The last few changes on the service (or its stack), newest first, for the Overview. */
  recent: TimelineEventView[];
  /** The log store (spec 061); null when none is configured. */
  logStore?: LogStore | null;
}

/** How many changes the Overview lists. */
export const RECENT_CHANGES = 5;

const EMPTY = (name: string): ServiceLayoutData => ({
  name,
  entry: null,
  tabs: [],
  stack: null,
  placementMissing: false,
  vm: null,
  row: null,
  health: null,
  backupKey: null,
  disagreements: [],
  recent: [],
  logStore: null,
});

/** Loads the service layout. A failed side read leaves its part out; only the entry is required. */
export async function loadServiceLayout(name: string): Promise<ServiceLayoutData> {
  const entry = await getService(name);
  if (!entry) return EMPTY(name);
  const placement = entry.placement;
  const placeKey = placementEntityKey(placement);
  const subject = backupSubjectKey(entry);
  const [
    coverage,
    inventory,
    hosts,
    ownHealth,
    placedHealth,
    backupKnown,
    recent,
    deps,
    disagreements,
    logStore,
    secrets,
    network,
  ] = await Promise.all([
    getCoverage().catch(() => null),
    getInventory().catch(() => null),
    getRuntimeHosts().catch(() => []),
    loadEntityHealthOrNull(`service:${name}`),
    placeKey ? loadEntityHealthOrNull(placeKey) : Promise.resolve(null),
    subject
      ? getBackupSubject(subject).then(
          () => true,
          () => false,
        )
      : Promise.resolve(false),
    listTimeline({ entity: changesEntityKey(entry), limit: RECENT_CHANGES }).then(
      (page) => page.events,
      () => [],
    ),
    loadDependenciesOrNull(`service:${name}`),
    getServiceDisagreements(name).catch((): FactDisagreement[] => []),
    getLogStore(),
    loadSecretsOrNull(name),
    loadNetworkTabsOrNull(name),
  ]);

  let stack: StackLayoutData | null = null;
  let placementMissing = false;
  let vmid: number | null = null;
  if (placement && "stack" in placement) {
    const parsed = parseStackKey(placement.stack);
    const host = parsed ? (hosts.find((h) => h.name === parsed.host) ?? null) : null;
    const detail =
      parsed && host ? await getStackDetail(parsed.host, parsed.stack).catch(() => null) : null;
    vmid = host?.vmid ?? null;
    if (host && detail) {
      const vm = inventory?.vms.find((v) => v.vmid === host.vmid) ?? null;
      stack = {
        host,
        detail,
        vm: vm ? { vmid: vm.vmid, name: vm.name, node: vm.node } : null,
        key: placement.stack,
      };
    } else {
      placementMissing = true;
    }
  } else if (placement && "host" in placement) {
    vmid = hosts.find((h) => h.name === placement.host)?.vmid ?? null;
  } else if (placement) {
    vmid = placement.vmid;
  }
  const vmRow = vmid === null ? null : (inventory?.vms.find((v) => v.vmid === vmid) ?? null);
  const vm = vmRow ? { vmid: vmRow.vmid, name: vmRow.name, node: vmRow.node } : null;

  // Health: what is placed on the service itself first, else what is placed on its stack, host or VM
  // (the coverage service's Monitored column reads them in the same order, deviation D14).
  const health = hasHealthContent(ownHealth)
    ? ownHealth
    : hasHealthContent(placedHealth)
      ? placedHealth
      : null;
  const backupKey = backupKnown ? subject : null;
  return {
    name,
    entry,
    tabs: serviceTabs({
      backups: backupKey !== null,
      health: health !== null,
      logs: stack?.host.capabilities.logs === true || logStore !== null,
      docs: entry.docs.length > 0 || disagreements.length > 0,
      dependencies: hasDependencyEdges(deps),
      secrets: hasSecretRows(secrets),
      routes: network.routes,
      records: network.records,
    }),
    stack,
    placementMissing,
    vm,
    row: coverage?.rows.find((r) => r.service === name) ?? null,
    health,
    backupKey,
    disagreements,
    recent,
    logStore,
  };
}
