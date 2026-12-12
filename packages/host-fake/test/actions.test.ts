// Spec 063 T001: the fake host-actions adapter and its D2 fixtures over the demo hosts: one that
// patches cleanly, one that then needs a reboot, one whose package manager fails, one that is
// unreachable. A successful patch changes what the host-facts fake reports, so a re-collect shows it.
import { hostPatchResultSchema } from "@infra-plane/contracts";
import { isHostActionsError } from "@infra-plane/core";
import { describe, expect, it } from "vitest";
import { createDemoHostActions, createDemoHostFacts, DEMO_HOST_ENTITIES } from "../src/index.js";

const NOW = new Date("2026-12-12T10:00:00.000Z");
const later = () => new Date(NOW.getTime() + 60_000);
const demo = () => {
  const facts = createDemoHostFacts({ clock: () => NOW });
  const actions = createDemoHostActions({ facts, clock: () => NOW });
  return { facts, actions };
};

describe("demo host actions", () => {
  it("can act on the four demo hosts, names patch only, and has no other operation", () => {
    const { actions } = demo();
    expect(actions.targets().map((t) => t.entity)).toEqual([...DEMO_HOST_ENTITIES]);
    expect(actions.capabilities()).toEqual({ actions: ["patch"], scopes: ["all", "security"] });
    // The port's own operations, plus the two switches a test uses.
    expect(Object.keys(actions).sort()).toEqual([
      "capabilities",
      "kind",
      "patch",
      "setBehaviour",
      "setError",
      "targets",
    ]);
    expect(actions.kind).toBe("fake");
  });

  it("patches the host with security updates cleanly: the security packages change, no reboot", async () => {
    const { facts, actions } = demo();
    const r = await actions.patch({ entity: "vm:9001" }, { scope: "security" }, later());
    expect(hostPatchResultSchema.parse(r)).toEqual(r);
    expect(r).toMatchObject({
      outcome: "succeeded",
      scope: "security",
      rebootRequired: false,
      exitStatus: 0,
    });
    expect(r.changed.map((c) => c.name).sort()).toEqual(["libssl3", "openssl", "tzdata"]);
    for (const c of r.changed) expect(c.from).not.toBe(c.to);
    // A re-collect shows it: no security updates left, the others still pending.
    const after = await facts.collect({ entity: "vm:9001" }, later());
    expect(after.updates?.security).toBe(0);
    expect(after.updates?.pending).toBe(9);
    expect(after.updates?.items.map((i) => i.name)).toEqual(["curl", "vim"]);
    expect(after.reboot?.required).toBe(false);
  });

  it("scope all clears every pending update", async () => {
    const { facts, actions } = demo();
    const r = await actions.patch({ entity: "vm:9001" }, { scope: "all" }, later());
    expect(r.changed.map((c) => c.name).sort()).toEqual([
      "curl",
      "libssl3",
      "openssl",
      "tzdata",
      "vim",
    ]);
    const after = await facts.collect({ entity: "vm:9001" }, later());
    expect(after.updates).toEqual({ pending: 0, security: 0, items: [], truncated: false });
  });

  it("the reboot fixture sets reboot required, in the result and in the facts", async () => {
    const { facts, actions } = demo();
    const r = await actions.patch({ entity: "vm:9002" }, { scope: "all" }, later());
    expect(r).toMatchObject({ outcome: "succeeded", rebootRequired: true });
    const after = await facts.collect({ entity: "vm:9002" }, later());
    expect(after.reboot).toEqual({ required: true, reason: "new kernel" });
    expect(after.updates?.pending).toBe(0);
  });

  it("the failing fixture reports a failed package manager and changes nothing", async () => {
    const { facts, actions } = demo();
    const before = await facts.collect({ entity: "vm:9003" }, later());
    const r = await actions.patch({ entity: "vm:9003" }, { scope: "all" }, later());
    expect(r).toMatchObject({ outcome: "failed", rebootRequired: false });
    expect(r.exitStatus).not.toBe(0);
    expect(r.output.join("\n")).toMatch(/dpkg|apt/i);
    expect(await facts.collect({ entity: "vm:9003" }, later())).toEqual(before);
  });

  it("the unreachable fixture fails with unreachable", async () => {
    const { actions } = demo();
    const err = await actions
      .patch({ entity: "vm:9004" }, { scope: "all" }, later())
      .catch((e: unknown) => e);
    expect(isHostActionsError(err, "unreachable")).toBe(true);
  });

  it("can be told to fail with any word and restored", async () => {
    const { actions } = demo();
    actions.setError("vm:9001", "host-key-mismatch");
    const err = await actions
      .patch({ entity: "vm:9001" }, { scope: "all" }, later())
      .catch((e: unknown) => e);
    expect(isHostActionsError(err, "host-key-mismatch")).toBe(true);
    actions.setError("vm:9001", null);
    expect((await actions.patch({ entity: "vm:9001" }, { scope: "all" }, later())).outcome).toBe(
      "succeeded",
    );
  });

  it("a patch with nothing in scope changes nothing and succeeds", async () => {
    const { actions } = demo();
    const r = await actions.patch({ entity: "vm:9002" }, { scope: "security" }, later());
    expect(r).toMatchObject({ outcome: "succeeded", changedCount: 0 });
    expect(r.changed).toEqual([]);
  });
});
