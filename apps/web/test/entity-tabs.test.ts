// Spec 156 (TASK-186): the primary tabs per kind, the More list, and the attention test.
import { describe, expect, it } from "vitest";
import { ENTITY_TABS, type EntityKind, splitTabs } from "../app/lib/entity-tabs";
import { attentionHue, needsAttention } from "../app/lib/tree";

const all = (kind: EntityKind) => ENTITY_TABS[kind].map((t) => t.id);
const ids = (tabs: { id: string }[]) => tabs.map((t) => t.id);

describe("splitTabs", () => {
  it("gives a VM five tabs and More holds Resources, Logs and Docs", () => {
    const { primary, more } = splitTabs("vm", all("vm"));
    expect(ids(primary)).toEqual(["overview", "backups", "snapshots", "changes", "health"]);
    expect(ids(more)).toEqual(["resources", "logs", "docs"]);
  });

  it("splits a stack", () => {
    const { primary, more } = splitTabs("stack", all("stack"));
    expect(ids(primary)).toEqual(["overview", "changes", "health", "logs"]);
    expect(ids(more)).toEqual(["dependencies", "secrets"]);
  });

  it("splits a service", () => {
    const { primary, more } = splitTabs("service", all("service"));
    expect(ids(primary)).toEqual(["overview", "backups", "health", "changes", "logs"]);
    expect(ids(more)).toEqual(["dependencies", "secrets", "routes", "dns-records", "docs"]);
  });

  it.each(["node", "share", "engine", "device"] as const)("%s has no More menu", (kind) => {
    const { primary, more } = splitTabs(kind, all(kind));
    expect(ids(primary)).toEqual(all(kind));
    expect(more).toEqual([]);
  });

  it("hides a tab with nothing behind it and does not replace it from More", () => {
    const { primary, more } = splitTabs("vm", ["overview", "snapshots", "logs"]);
    expect(ids(primary)).toEqual(["overview", "snapshots"]);
    expect(ids(more)).toEqual(["logs"]);
  });

  it("has no More when no More tab is shown", () => {
    expect(splitTabs("vm", ["overview", "backups"]).more).toEqual([]);
  });
});

describe("needsAttention", () => {
  it("is true for a danger or action state", () => {
    expect(needsAttention({ family: "Backup flag", state: "no-backup" })).toBe(true);
    expect(needsAttention({ family: "Node", state: "offline" })).toBe(true);
  });

  it("is false for other states, unknown states and no flag", () => {
    expect(needsAttention({ family: "Node", state: "online" })).toBe(false);
    expect(needsAttention({ family: "Node", state: "not-a-state" })).toBe(false);
    expect(needsAttention(undefined)).toBe(false);
  });
});

describe("attentionHue", () => {
  it("names the hue that earns a dot", () => {
    expect(attentionHue({ family: "Node", state: "offline" })).toBe("danger");
    expect(attentionHue({ family: "Backup flag", state: "no-backup" })).toBe("action");
    expect(attentionHue({ family: "Node", state: "online" })).toBeNull();
  });
});
