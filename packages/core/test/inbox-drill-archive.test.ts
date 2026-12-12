// Spec 082 T001 (D7): the unproven item offers "Plan a drill" on a service subject only when an
// archive adapter is configured, on a VM only when a VM adapter is; a left archive folder reads as
// a folder, not a VM.
import { describe, expect, it } from "vitest";
import { backupUnproven } from "../src/app/inbox/kinds/backup-unproven.js";
import { drillLeftover } from "../src/app/inbox/kinds/drill-leftover.js";
import type { CollectContext } from "../src/app/inbox/types.js";

const state = (key: string, kind: "vm" | "service") => ({
  subject: { key, kind, name: key.split(":")[1] },
  flags: ["unproven"],
  proof: { newestPassed: null, newest: null, ageDays: null },
  newest: null,
  recent: [],
  sizeTrend: [],
  stale: false,
});

const ctx = (over: Partial<CollectContext>): CollectContext =>
  ({
    now: new Date("2026-12-12T00:00:00Z"),
    pendingPlans: [],
    backups: {
      sources: [],
      readAt: new Date("2026-12-12T00:00:00Z"),
      subjects: [state("vm:101", "vm"), state("service:photos", "service")],
    },
    inventory: {} as never,
    ...over,
  }) as CollectContext;

const secondaries = async (c: CollectContext): Promise<Record<string, string | null>> =>
  Object.fromEntries(
    (await backupUnproven.collect(c)).map((i) => [i.entity.id, i.secondary?.label ?? null]),
  );

describe("backup.unproven: Plan a drill by kind", () => {
  it("offers it per adapter kind", async () => {
    expect(await secondaries(ctx({ drillsConfigured: true }))).toEqual({
      "101": "Plan a drill",
      "service:photos": null,
    });
    expect(
      await secondaries(ctx({ drillsConfigured: false, drillArchiveConfigured: true })),
    ).toEqual({
      "101": null,
      "service:photos": "Plan a drill",
    });
    expect(await secondaries(ctx({}))).toEqual({ "101": null, "service:photos": null });
  });
});

describe("drill.leftover for an archive folder", () => {
  it("says folder", async () => {
    const items = await drillLeftover.collect(
      ctx({
        drillLeftovers: [
          {
            targetId: "drill-plan-1",
            label: "scratch folder drill-plan-1 on vm:9001",
            planId: "plan-1",
            at: null,
            source: "archive",
          },
        ],
      }),
    );
    expect(items[0]?.title).toBe(
      "A drill folder was left behind: scratch folder drill-plan-1 on vm:9001",
    );
  });
});
