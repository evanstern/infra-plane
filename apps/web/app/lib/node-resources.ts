// The node Resources tab (spec 106): reads of the node resource routes. Loaders live here, not in
// route modules (route-chunk splitting).
import {
  type MetricTimeframe,
  type NodeMetricSeriesRead,
  type NodeResourcesRead,
  nodeMetricSeriesReadSchema,
  nodeResourcesReadSchema,
} from "@infra-plane/contracts";
import { ApiError, request } from "~/lib/api";

const path = (node: string, leaf: string) => `/api/nodes/${encodeURIComponent(node)}/${leaf}`;

export const getNodeResources = (node: string): Promise<NodeResourcesRead> =>
  request(path(node, "resources"), null, nodeResourcesReadSchema);
export const getNodeMetrics = (
  node: string,
  timeframe: MetricTimeframe,
): Promise<NodeMetricSeriesRead> =>
  request(`${path(node, "metrics")}?timeframe=${timeframe}`, null, nodeMetricSeriesReadSchema);

export type NodeResources = Extract<NodeResourcesRead, { supported: true }>;

/** What the tab shows, read in one go. A failed read of one part leaves the other. */
export interface NodeResourcesData {
  resources: NodeResourcesRead | null;
  metrics: NodeMetricSeriesRead | null;
  error: string | null;
}

export async function loadNodeResources(node: string): Promise<NodeResourcesData> {
  const [resources, metrics] = await Promise.allSettled([
    getNodeResources(node),
    getNodeMetrics(node, "day"),
  ]);
  // A signed-out session fails every read alike; surface it so the loader answers SIGNED_OUT.
  for (const r of [resources, metrics]) {
    if (r.status === "rejected" && r.reason instanceof ApiError && r.reason.status === 401) {
      throw r.reason;
    }
  }
  const value = <T>(r: PromiseSettledResult<T>): T | null =>
    r.status === "fulfilled" ? r.value : null;
  const failed = [resources, metrics].find((r) => r.status === "rejected");
  return {
    resources: value(resources),
    metrics: value(metrics),
    error:
      failed && failed.status === "rejected" && failed.reason instanceof Error
        ? failed.reason.message
        : null,
  };
}

/** `3 d 4 h`, `5 h 2 min`, `12 min`: the uptime in the two largest units. */
export function formatUptime(sec: number): string {
  const d = Math.floor(sec / 86_400);
  const h = Math.floor((sec % 86_400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (d > 0) return `${d} d ${h} h`;
  if (h > 0) return `${h} h ${m} min`;
  return `${m} min`;
}

/** `42.5 GiB`, or "-" for a size the hypervisor does not report. */
export function formatBytes(bytes: number | null): string {
  if (bytes === null) return "-";
  if (bytes >= 1024 ** 4) return `${+(bytes / 1024 ** 4).toFixed(1)} TiB`;
  if (bytes >= 1024 ** 3) return `${+(bytes / 1024 ** 3).toFixed(1)} GiB`;
  return `${Math.round(bytes / 1024 ** 2)} MiB`;
}
