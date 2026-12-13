// Spec 111 T001: the fake certificate renewal adapter, against the shared contract suite and its
// own behaviour (a renewal moves the covered item's not-after, by the injected clock).
import { certRenewalContract } from "@infra-plane/core/test/contract";
import { describe, expect, it } from "vitest";
import { createFakeCertRenewal, createFakeExpiry } from "../src/index.js";

const NOW = new Date("2026-12-12T10:00:00.000Z");
const clock = () => NOW;
const DAY = 86_400_000;
const ITEM = "fake:certificate:www.example.internal:443";

const entry = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  item: ITEM,
  host: "vm:9001",
  account: "runbook" as const,
  renew: ["certbot", "renew", "--cert-name", "www.example.internal"],
  reload: ["systemctl", "reload", "nginx"],
  ...over,
});

const build = (clk: () => Date = clock) => {
  const expiry = createFakeExpiry({
    name: "fake",
    clock: clk,
    items: [
      {
        id: ITEM,
        kind: "certificate",
        subject: "www.example.internal:443",
        notAfter: new Date(NOW.getTime() + 3 * DAY),
        detail: "CN=www.example.internal",
      },
    ],
  });
  const renewal = createFakeCertRenewal({
    entries: [
      entry("good"),
      entry("no-reload", { reload: undefined }),
      entry("bad-renew"),
      entry("loud"),
      entry("down"),
    ],
    expiry,
    clock: clk,
  });
  return { expiry, renewal };
};

certRenewalContract("expiry-fake", async () => {
  const { renewal } = build(() => new Date());
  renewal.setRenewExit("bad-renew", 5, "boom");
  renewal.setRenewExit("loud", 0, "x".repeat(5_000));
  renewal.setUnreachable("down", true);
  return {
    port: renewal,
    good: { id: "good", reload: true },
    failingRenew: { id: "bad-renew", exitCode: 5 },
    loud: "loud",
    unreachable: "down",
    cleanup: async () => undefined,
  };
});

describe("fake cert renewal", () => {
  it("moves the item's not-after 90 days past the injected clock", async () => {
    const { expiry, renewal } = build();
    await renewal.renew("good", new Date(NOW.getTime() + 60_000));
    const read = await expiry.read(new Date(NOW.getTime() + 60_000));
    expect(read.items[0]?.notAfter.toISOString()).toBe(
      new Date(NOW.getTime() + 90 * DAY).toISOString(),
    );
    expect(renewal.runs).toEqual(["good"]);
  });

  it("leaves the date alone when the renewal has no effect or a step fails", async () => {
    const { expiry, renewal } = build();
    const before = (await expiry.read(new Date(NOW.getTime() + 60_000))).items[0]?.notAfter;
    renewal.setNoEffect("good", true);
    await renewal.renew("good", new Date(NOW.getTime() + 60_000));
    renewal.setReloadExit("no-reload", 1);
    renewal.setRenewExit("bad-renew", 2);
    await renewal.renew("bad-renew", new Date(NOW.getTime() + 60_000));
    const after = (await expiry.read(new Date(NOW.getTime() + 60_000))).items[0]?.notAfter;
    expect(after).toEqual(before);
  });

  it("fails with NotFound for a host the fake does not know", async () => {
    const { expiry } = build();
    const r = createFakeCertRenewal({ entries: [entry("x")], expiry, clock, hosts: ["vm:1"] });
    await expect(r.preview("x")).rejects.toMatchObject({ code: "NotFound" });
  });
});
