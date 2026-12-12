import { PortError } from "@infra-plane/core";
import { sampleNotification } from "@infra-plane/core/test/contract";
import { describe, expect, it } from "vitest";
import { createFakeNotifier } from "../src/index.js";

const soon = (ms = 2000) => new Date(Date.now() + ms);

describe("fake notifier", () => {
  it("records every send in order, with the deadline", async () => {
    const n = createFakeNotifier({ name: "phone-example" });
    const d = soon();
    await n.send(sampleNotification({ groupId: "g1" }), d);
    await n.send(sampleNotification({ groupId: "g2", resolved: true }), d);
    expect(n.sent.map((s) => s.notification.groupId)).toEqual(["g1", "g2"]);
    expect(n.sent[0]?.deadline).toBe(d);
    expect(n.sent[1]?.notification.resolved).toBe(true);
  });

  it("returns a distinct provider id per send", async () => {
    const n = createFakeNotifier({ name: "phone-example" });
    const a = await n.send(sampleNotification(), soon());
    const b = await n.send(sampleNotification(), soon());
    expect(a.providerId).not.toBeNull();
    expect(a.providerId).not.toBe(b.providerId);
  });

  it("does not record a failed send, and failNext fails exactly that many", async () => {
    const n = createFakeNotifier({ name: "phone-example" });
    n.failNext("Unreachable", 2);
    for (let i = 0; i < 2; i++) {
      await expect(n.send(sampleNotification(), soon())).rejects.toMatchObject({
        code: "Unreachable",
      });
    }
    await n.send(sampleNotification(), soon());
    expect(n.sent.length).toBe(1);
    expect(n.attempts).toBe(3);
  });

  it("fails every call while failWith is set, and recovers after failWith(null)", async () => {
    const n = createFakeNotifier({ name: "phone-example" });
    n.failWith("Forbidden");
    await expect(n.send(sampleNotification(), soon())).rejects.toBeInstanceOf(PortError);
    n.failWith(null);
    await n.send(sampleNotification(), soon());
    expect(n.sent.length).toBe(1);
  });

  it("a slow notifier past its deadline throws Unreachable and records nothing", async () => {
    const n = createFakeNotifier({ name: "phone-example" });
    n.setDelay(200);
    await expect(n.send(sampleNotification(), soon(30))).rejects.toMatchObject({
      code: "Unreachable",
    });
    expect(n.sent.length).toBe(0);
  });

  it("a slow notifier inside its deadline still delivers", async () => {
    const n = createFakeNotifier({ name: "phone-example" });
    n.setDelay(20);
    await n.send(sampleNotification(), soon(1000));
    expect(n.sent.length).toBe(1);
  });

  it("reset clears sends, attempts and failures", async () => {
    const n = createFakeNotifier({ name: "phone-example" });
    await n.send(sampleNotification(), soon());
    n.failWith("Unreachable");
    n.reset();
    expect(n.sent.length).toBe(0);
    expect(n.attempts).toBe(0);
    await n.send(sampleNotification(), soon());
  });

  it("reports the capabilities it was given, defaulting to markdown and priority", () => {
    expect(createFakeNotifier({ name: "a" }).capabilities()).toEqual({
      actions: false,
      priority: true,
      markdown: true,
    });
    expect(
      createFakeNotifier({
        name: "b",
        capabilities: { actions: true, priority: false, markdown: false },
      }).capabilities().actions,
    ).toBe(true);
  });
});
