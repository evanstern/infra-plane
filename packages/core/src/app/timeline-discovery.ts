// The discovery event source (spec 129 R6): `device.found`, `device.adopted`, `device.ignored` from the
// stored device records and `network.scanned` from the stored scan records. System-made facts, so an
// actor filter for anyone else matches nothing; adoptions and ignores name the operator.

import type { DeviceRecord, ScanRecord } from "../domain/discovery.js";
import { compareNewestFirst, isBefore, type TimelineEvent } from "../domain/timeline.js";
import type { RecordStorePort } from "../ports/record-store.js";
import type { EventSource, SourceQuery, SourceResult } from "./timeline.js";

export const DISCOVERY_SOURCE_NAME = "discovery";

const KINDS = ["device.found", "device.adopted", "device.ignored", "network.scanned"] as const;

const label = (d: DeviceRecord): string => d.name ?? d.hostname ?? d.ip ?? d.mac ?? d.id;

export const createDiscoveryEventSource = (store: RecordStorePort): EventSource => ({
  name: DISCOVERY_SOURCE_NAME,
  kinds: [...KINDS],

  async list(q: SourceQuery): Promise<SourceResult> {
    let devices: DeviceRecord[];
    let scans: ScanRecord[];
    try {
      devices = (await store.query<DeviceRecord>("discovered-device", {}, { limit: 500 })).items;
      scans = (await store.query<ScanRecord>("network-scan", {}, { limit: 200 })).items;
    } catch {
      return { events: [], unreachable: [DISCOVERY_SOURCE_NAME] };
    }
    const from = q.from?.getTime();
    const to = q.to?.getTime();
    const out: TimelineEvent[] = [];
    const push = (e: TimelineEvent): void => {
      if (q.kinds !== undefined && !q.kinds.includes(e.kind)) return;
      const t = Date.parse(e.at);
      if (from !== undefined && t < from) return;
      if (to !== undefined && t > to) return;
      if (q.entity !== undefined && q.entity !== e.entity) return;
      if (q.before && !isBefore(e, q.before)) return;
      out.push(e);
    };
    const system = q.actor === undefined || q.actor === "system";
    for (const d of devices) {
      if (system && !d.removed) {
        push({
          id: `device-found:${d.id}`,
          at: d.firstSeen,
          kind: "device.found",
          actor: { kind: "system" },
          via: null,
          summary: `Unknown device found: ${label(d)}`.slice(0, 160),
          entity: null,
          outcome: "ok",
          link: `/estate/devices/${encodeURIComponent(d.id)}`,
          source: DISCOVERY_SOURCE_NAME,
        });
      }
      if (d.adoptedAt !== null && (q.actor === undefined || q.actor === d.adoptedBy)) {
        push({
          id: `device-adopted:${d.id}:${d.adoptedAt}`,
          at: d.adoptedAt,
          kind: "device.adopted",
          actor: { kind: "system" },
          via: null,
          summary:
            `Adopted ${label(d)} into the catalog${d.catalogName ? ` as ${d.catalogName}` : ""}`.slice(
              0,
              160,
            ),
          entity: d.catalogName ? (`service:${d.catalogName}` as TimelineEvent["entity"]) : null,
          outcome: "ok",
          link: `/estate/devices/${encodeURIComponent(d.id)}`,
          source: DISCOVERY_SOURCE_NAME,
        });
      }
      if (d.ignoredAt !== null && (q.actor === undefined || q.actor === d.ignoredBy)) {
        push({
          id: `device-ignored:${d.id}:${d.ignoredAt}`,
          at: d.ignoredAt,
          kind: "device.ignored",
          actor: { kind: "system" },
          via: null,
          summary: `Ignored device ${label(d)}`.slice(0, 160),
          entity: null,
          outcome: "ok",
          link: `/estate/devices/${encodeURIComponent(d.id)}`,
          source: DISCOVERY_SOURCE_NAME,
        });
      }
    }
    if (system) {
      for (const s of scans) {
        push({
          id: `network-scanned:${s.id}`,
          at: s.at,
          kind: "network.scanned",
          actor: { kind: "system" },
          via: null,
          summary:
            `Scanned ${s.subnet}: ${s.found} address${s.found === 1 ? "" : "es"} answered`.slice(
              0,
              160,
            ),
          entity: null,
          outcome: "ok",
          link: `/plans/${encodeURIComponent(s.planId)}`,
          source: DISCOVERY_SOURCE_NAME,
        });
      }
    }
    return { events: out.sort(compareNewestFirst).slice(0, q.limit) };
  },
});
