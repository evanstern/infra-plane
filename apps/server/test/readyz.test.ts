// /readyz (spec 022, OC-4): probes the model gateway and Akashic with a short deadline, caches the
// whole result for 30 s, and shares one in-flight run. It needs no session and no record store.
import { PortError } from "@infra-plane/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type Harness, startHarness } from "./harness.js";
import { qaFixture } from "./qa-support.js";

type ProbeFn = (deadline: Date) => Promise<void>;

const start = (probes: { gateway?: ProbeFn; akashic?: ProbeFn }): Promise<Harness> => {
  const fx = qaFixture();
  return startHarness({ qa: { ...fx.qa, probes } });
};

const ok: ProbeFn = async () => undefined;
const failing =
  (code: "Unreachable" | "Forbidden"): ProbeFn =>
  async () => {
    throw new PortError(code, "https://llm.example.internal/v1 secret-key-value refused");
  };

let h: Harness | undefined;
afterEach(async () => {
  vi.useRealTimers();
  await h?.close();
  h = undefined;
});

describe("/readyz", () => {
  it("answers 200 with ok for both when both probes pass", async () => {
    h = await start({ gateway: ok, akashic: ok });
    const res = await h.app.request("/readyz");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ready: true, checks: { gateway: "ok", akashic: "ok" } });
  });

  it("maps a failed probe to unreachable, and Forbidden to unauthorized, with status 503", async () => {
    h = await start({ gateway: failing("Forbidden"), akashic: failing("Unreachable") });
    const res = await h.app.request("/readyz");
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({
      ready: false,
      checks: { gateway: "unauthorized", akashic: "unreachable" },
    });
  });

  it("maps a non-port error to unreachable", async () => {
    h = await start({
      gateway: async () => {
        throw new Error("boom");
      },
    });
    const res = await h.app.request("/readyz");
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ checks: { gateway: "unreachable" } });
  });

  it("reports not-configured for an absent probe and never counts it against readiness", async () => {
    h = await start({ gateway: ok });
    const res = await h.app.request("/readyz");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ready: true,
      checks: { gateway: "ok", akashic: "not-configured" },
    });
    await h.close();
    h = await start({});
    const none = await h.app.request("/readyz");
    expect(none.status).toBe(200);
    expect(await none.json()).toEqual({
      ready: true,
      checks: { gateway: "not-configured", akashic: "not-configured" },
    });
  });

  it("one failing check among present ones makes it not ready", async () => {
    h = await start({ gateway: ok, akashic: failing("Unreachable") });
    expect((await h.app.request("/readyz")).status).toBe(503);
  });

  it("holds no URL, host, key or error text in the body", async () => {
    h = await start({ gateway: failing("Forbidden"), akashic: failing("Unreachable") });
    const text = await (await h.app.request("/readyz")).text();
    expect(text).not.toContain("example.internal");
    expect(text).not.toContain("secret-key-value");
    expect(text).not.toContain("refused");
    expect(text).not.toContain("http");
  });

  it("needs no session and answers while the record store is down", async () => {
    h = await start({ gateway: ok });
    h.setStoreUp(false);
    h.advance(2500);
    const res = await h.app.request("/readyz");
    expect(res.status).toBe(200);
  });

  describe("cache and single-flight", () => {
    let calls: { gateway: number; akashic: number };
    let release: (() => void) | undefined;
    beforeEach(() => {
      calls = { gateway: 0, akashic: 0 };
      release = undefined;
    });

    it("serves the cached result for 30 s, then probes again", async () => {
      h = await start({
        gateway: async () => {
          calls.gateway += 1;
        },
        akashic: async () => {
          calls.akashic += 1;
        },
      });
      await h.app.request("/readyz");
      await h.app.request("/readyz");
      h.advance(29_000);
      await h.app.request("/readyz");
      expect(calls).toEqual({ gateway: 1, akashic: 1 });
      h.advance(2_000);
      await h.app.request("/readyz");
      expect(calls).toEqual({ gateway: 2, akashic: 2 });
    });

    it("shares one in-flight run between concurrent cold-cache requests", async () => {
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      h = await start({
        gateway: async () => {
          calls.gateway += 1;
          await gate;
        },
        akashic: async () => {
          calls.akashic += 1;
          await gate;
        },
      });
      const pending = [
        h.app.request("/readyz"),
        h.app.request("/readyz"),
        h.app.request("/readyz"),
      ];
      await vi.waitFor(() => expect(calls.gateway).toBe(1));
      release?.();
      const results = await Promise.all(pending);
      expect(results.map((r) => r.status)).toEqual([200, 200, 200]);
      expect(calls).toEqual({ gateway: 1, akashic: 1 });
    });

    it("gives a hanging probe a 2 s deadline and reports unreachable", async () => {
      const seen: Date[] = [];
      h = await start({
        gateway: (deadline) => {
          seen.push(deadline);
          return new Promise<void>(() => undefined);
        },
        akashic: ok,
      });
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      const pending = h.app.request("/readyz");
      await vi.advanceTimersByTimeAsync(2000);
      const res = await pending;
      expect(res.status).toBe(503);
      expect(await res.json()).toEqual({
        ready: false,
        checks: { gateway: "unreachable", akashic: "ok" },
      });
      expect(seen).toHaveLength(1);
      // The deadline handed to the probe is about two seconds past the app clock.
      const ahead = (seen[0]?.getTime() ?? 0) - Date.now();
      expect(ahead).toBeGreaterThan(1000);
      expect(ahead).toBeLessThanOrEqual(2000);
    });
  });
});
