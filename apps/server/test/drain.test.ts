// The shutdown drain: wait for all work, but never past the grace period.
import { afterEach, describe, expect, it, vi } from "vitest";
import { drain } from "../src/drain.js";

describe("drain", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("resolves when all the work resolves, before the grace", async () => {
    vi.useFakeTimers();
    let done = false;
    const p = drain([Promise.resolve(), new Promise<void>((r) => setTimeout(r, 100))], 10_000).then(
      () => {
        done = true;
      },
    );
    await vi.advanceTimersByTimeAsync(99);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await p;
    expect(done).toBe(true);
  });

  it("resolves at the grace when the work hangs", async () => {
    vi.useFakeTimers();
    let done = false;
    const p = drain([new Promise<void>(() => undefined)], 10_000).then(() => {
      done = true;
    });
    await vi.advanceTimersByTimeAsync(9_999);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await p;
    expect(done).toBe(true);
  });
});
