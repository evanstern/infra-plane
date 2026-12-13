// What the shell loads for itself, in the browser: the estate tree's data and the pending-plan
// count. The shell sits above every route, so it cannot read a route's loader data; these hooks
// call the existing API (no new endpoint) when the page changes. A failed read keeps the last
// good value (the tree never empties silently) and a count that never loaded stays null (D11).
import { useEffect, useState } from "react";
import {
  getBackups,
  getCoverage,
  getDevices,
  getEngines,
  getInbox,
  getInventory,
  getProvisioningProfiles,
  getRuntimeHosts,
  getServices,
  getStorageInstances,
  getStorageShares,
  INBOX_CHANGED_EVENT,
  listPlans,
} from "~/lib/api";
import { buildEstateTree, type TreeNode } from "~/lib/tree";

/** The estate tree, loaded while `enabled` and reloaded when `pathname` changes. */
export function useEstateTree(enabled: boolean, pathname: string): TreeNode | null {
  const [tree, setTree] = useState<TreeNode | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a page change is the reload trigger
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    Promise.all([
      getInventory(),
      // Without backup states the tree still shows nodes and VMs, only without backup flags.
      getBackups().then(
        (b) => b.subjects,
        () => [],
      ),
      // Without runtime hosts (none configured, or a failed read) the tree has no stack level.
      getRuntimeHosts().catch(() => []),
      // Without a catalog (none configured, or a failed read) the tree has no service level.
      getServices().then(
        (l) => l.entries,
        () => [],
      ),
      getCoverage().then(
        (c) => c.rows,
        () => [],
      ),
      // Without storage (none configured, or a failed read) the tree has no Shares group.
      getStorageShares().catch(() => []),
      getStorageInstances().catch(() => []),
      // Without engines (none configured, or a failed read) the tree has no Context engines group.
      getEngines().then(
        (l) => l.engines,
        () => [],
      ),
      // Without discovery (none configured, or a failed read) the tree has no Unadopted group.
      getDevices("unknown").then(
        (l) => l.devices,
        () => [],
      ),
    ]).then(
      ([inventory, subjects, hosts, entries, rows, shares, storageInstances, engines, devices]) => {
        if (!cancelled) {
          setTree(
            buildEstateTree(
              inventory,
              subjects,
              undefined,
              hosts,
              { entries, rows },
              shares,
              storageInstances,
              engines,
              devices,
            ),
          );
        }
      },
      () => {},
    );
    return () => {
      cancelled = true;
    };
  }, [enabled, pathname]);
  return tree;
}

/**
 * Whether a provisioning profile is configured, so the tree offers "New VM" (spec 076). Read once
 * while `enabled`; a failed read means no offer.
 */
export function useProvisioningOffered(enabled: boolean): boolean {
  const [offered, setOffered] = useState(false);
  useEffect(() => {
    if (!enabled || offered) return;
    let cancelled = false;
    getProvisioningProfiles().then(
      (r) => {
        if (!cancelled) setOffered(r.profiles.length > 0);
      },
      () => {},
    );
    return () => {
      cancelled = true;
    };
  }, [enabled, offered]);
  return offered;
}

/**
 * The number of pending plans, or null when it is not known: not loaded yet, failed to load, or
 * more than one page (the exact count would need every page; a wrong number is worse than none).
 */
export function usePendingPlanCount(pathname: string): number | null {
  const [count, setCount] = useState<number | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a page change is the reload trigger
  useEffect(() => {
    let cancelled = false;
    listPlans({ status: "pending" }).then(
      (page) => {
        if (!cancelled) setCount(page.nextCursor === null ? page.plans.length : null);
      },
      () => {},
    );
    return () => {
      cancelled = true;
    };
  }, [pathname]);
  return count;
}

/**
 * The number of Inbox items that need the operator (not snoozed, not dismissed), or null when it
 * did not load: a wrong zero would say "nothing needs you". Reloads on a page change and when the
 * Inbox screens report a snooze, dismiss or undo (spec 034 D10).
 */
export function useInboxCount(pathname: string): number | null {
  const [count, setCount] = useState<number | null>(null);
  const [changes, setChanges] = useState(0);
  useEffect(() => {
    const onChange = () => setChanges((n) => n + 1);
    window.addEventListener(INBOX_CHANGED_EVENT, onChange);
    return () => window.removeEventListener(INBOX_CHANGED_EVENT, onChange);
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a page change or an Inbox change is the reload trigger
  useEffect(() => {
    let cancelled = false;
    getInbox().then(
      (list) => {
        if (!cancelled) setCount(list.counts.total);
      },
      () => {
        if (!cancelled) setCount(null);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [pathname, changes]);
  return count;
}
