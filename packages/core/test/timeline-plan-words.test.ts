// Spec 099 T001: the words a timeline row uses for each plan action and its main parameter.
import { PLAN_ACTIONS } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { PLAN_WORDS, planPhrase } from "../src/app/timeline-plan-words.js";

const none = { params: {} };

describe("plan words", () => {
  it("has words for every plan action", () => {
    expect(Object.keys(PLAN_WORDS).sort()).toEqual([...PLAN_ACTIONS].sort());
  });

  it.each([
    ["vm.start", none, "start"],
    ["vm.shutdown", none, "shutdown"],
    ["vm.reboot", none, "reboot"],
    ["snapshot.create", { params: { name: "pre-upgrade" } }, 'snapshot "pre-upgrade"'],
    ["snapshot.rollback", { params: { name: "pre-upgrade" } }, 'snapshot rollback "pre-upgrade"'],
    ["snapshot.delete", { params: { names: ["a", "b"] } }, 'snapshot delete "a" and "b"'],
    [
      "snapshot.delete",
      { params: { names: ["a", "b", "c", "d"] } },
      'snapshot delete "a", "b" and 2 more',
    ],
    ["vm.backup", { params: { storage: "backup-a" } }, "backup to backup-a"],
    ["workload.restart", none, "restart"],
    ["workload.stop", none, "stop"],
    ["drill.run", { params: { subject: "service:db" } }, 'restore drill "service:db"'],
    ["drill.cleanup", { params: { targetId: "t-1" } }, 'drill cleanup "t-1"'],
    ["vm.disk.grow", { params: { disk: "scsi0", newSizeGiB: 60 } }, "disk grow scsi0 to 60 GiB"],
    ["stack.deploy", { params: {}, target: { stack: "web" } }, 'stack deploy "web"'],
    ["stack.rollback", { params: {}, target: { stack: "web" } }, 'stack rollback "web"'],
    ["storage.remount", { params: { mountPoint: "/mnt/media" } }, 'remount "/mnt/media"'],
    [
      "host.patch",
      { params: { scope: "security" }, stepParams: { count: 12 } },
      "patch (12 security updates)",
    ],
    ["host.patch", { params: { scope: "all" }, stepParams: { count: 1 } }, "patch (1 update)"],
    ["route.sync", { params: { proxy: "edge" } }, 'route sync "edge"'],
    ["dns.sync", { params: { dns: "lan" } }, 'DNS sync "lan"'],
    ["iac.apply", { params: { workspace: "core" } }, 'IaC apply "core"'],
    ["ext.call", { params: { server: "docs", tool: "search" } }, "pass-through call docs.search"],
  ])("%s -> %s", (action, input, phrase) => {
    expect(planPhrase(action, input as never)).toBe(phrase);
  });

  it("shows only the label when the parameter is missing, and nothing for an unknown action", () => {
    expect(planPhrase("snapshot.create", none)).toBe("snapshot");
    expect(planPhrase("not.an.action", none)).toBeNull();
    expect(planPhrase(undefined, none)).toBeNull();
  });

  it("clips a long parameter", () => {
    const phrase = planPhrase("snapshot.create", { params: { name: "x".repeat(500) } });
    expect(phrase?.length ?? 0).toBeLessThan(90);
  });
});
