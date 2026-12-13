// Spec 117 D10: the run page's pull requests are the settled fix-PR audit entries naming the run.
import { describe, expect, it } from "vitest";
import { createAuditService } from "../src/app/audit-service.js";
import { listRunPullRequests } from "../src/app/run-pull-requests.js";
import { createMiniStore } from "./support/mini-store.js";

describe("listRunPullRequests", () => {
  it("lists only settled entries of that run, newest first", async () => {
    const store = createMiniStore();
    let now = Date.parse("2026-12-10T10:00:00.000Z");
    const audit = createAuditService(store, () => {
      now += 60_000;
      return new Date(now);
    });
    const actor = { kind: "agent", keyId: "k1" } as const;
    const settled = (n: number, runId: string, title: string) =>
      audit.record({
        actor,
        surface: "mcp",
        kind: "change",
        tool: "forge_open_fix_pr",
        outcome: "succeeded",
        args: { title, kind: "docs" },
        target: {
          repo: "demo/infra",
          prNumber: n,
          prUrl: `https://forge.example.internal/${n}`,
          runId,
        },
      });
    await settled(1, "run-1", "First");
    await settled(2, "run-2", "Other run");
    await settled(3, "run-1", "Second");
    await audit.record({
      actor,
      surface: "mcp",
      kind: "change",
      tool: "forge_open_fix_pr",
      outcome: "allowed",
      args: { title: "Intent", kind: "docs" },
      target: { repo: "demo/infra", runId: "run-1" },
    });
    const rows = await listRunPullRequests(store, "run-1");
    expect(rows.map((r) => [r.title, r.number, r.kind, r.repo])).toEqual([
      ["Second", 3, "docs", "demo/infra"],
      ["First", 1, "docs", "demo/infra"],
    ]);
    expect(await listRunPullRequests(store, "run-none")).toEqual([]);
  });
});
