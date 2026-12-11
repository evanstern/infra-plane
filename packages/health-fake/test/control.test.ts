import { afterEach, describe, expect, it } from "vitest";
import {
  createFakeCheckSource,
  createFakeMetricsSource,
  type HealthControl,
  startHealthControl,
} from "../src/index.js";

let control: HealthControl | undefined;
afterEach(async () => {
  await control?.close();
  control = undefined;
});

const post = (c: HealthControl, path: string, method = "POST", body?: object) =>
  fetch(`http://127.0.0.1:${c.port}${path}`, {
    method,
    ...(body
      ? { body: JSON.stringify(body), headers: { "content-type": "application/json" } }
      : {}),
  });

describe("health control endpoint", () => {
  it("sets results, silences, sets disk, and toggles unreachable", async () => {
    const checks = createFakeCheckSource({
      name: "checks-example",
      checks: [{ id: "a", group: "g", name: "a", intervalSec: 60, pattern: "++++" }],
    });
    const metrics = createFakeMetricsSource({
      name: "metrics-example",
      hosts: [{ id: "h", name: "n", cpuPct: 1, memPct: 2, diskPct: 3 }],
    });
    control = await startHealthControl({ checks: [checks], metrics: [metrics] }, 0);
    const far = () => new Date(Date.now() + 5000);

    expect(
      (await post(control, "/health/checks-example/checks/a/results", "POST", { pattern: "--" }))
        .status,
    ).toBe(204);
    expect((await checks.listChecks(far()))[0]?.results.map((r) => r.success)).toEqual([
      false,
      false,
    ]);

    expect(
      (await post(control, "/health/checks-example/checks/a/silence", "POST", { minutes: 45 }))
        .status,
    ).toBe(204);
    const at = (await checks.listChecks(far()))[0]?.results[0]?.at.getTime() ?? 0;
    expect(Date.now() - at).toBeGreaterThanOrEqual(45 * 60_000);
    expect((await post(control, "/health/checks-example/checks/a/silence", "DELETE")).status).toBe(
      204,
    );

    expect(
      (await post(control, "/health/metrics-example/hosts/h/disk", "POST", { pct: 93 })).status,
    ).toBe(204);
    expect((await metrics.listHosts(far()))[0]?.diskPct).toBe(93);

    expect((await post(control, "/health/checks-example/unreachable")).status).toBe(204);
    await expect(checks.listChecks(far())).rejects.toMatchObject({ code: "Unreachable" });
    expect((await post(control, "/health/checks-example/unreachable", "DELETE")).status).toBe(204);
    await expect(checks.listChecks(far())).resolves.toHaveLength(1);

    expect((await post(control, "/health/nope/unreachable")).status).toBe(404);
    expect(
      (await post(control, "/health/checks-example/checks/zzz/results", "POST", { pattern: "+" }))
        .status,
    ).toBe(404);
  });
});
