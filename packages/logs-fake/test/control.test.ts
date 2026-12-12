import { afterEach, describe, expect, it } from "vitest";
import { createFakeLogStore, type LogsControl, startLogsControl } from "../src/index.js";

let control: LogsControl | undefined;
afterEach(async () => {
  await control?.close();
  control = undefined;
});

const call = (c: LogsControl, path: string, method = "POST", body?: object) =>
  fetch(`http://127.0.0.1:${c.port}${path}`, {
    method,
    ...(body
      ? { body: JSON.stringify(body), headers: { "content-type": "application/json" } }
      : {}),
  });

describe("logs control endpoint", () => {
  it("adds a line, toggles unreachable and refuses unknown stores", async () => {
    const store = createFakeLogStore({ name: "logs-example", lines: [] });
    control = await startLogsControl([store], 0);
    const q = {
      selectors: [],
      terms: ["injected"],
      excludeTerms: [],
      level: null,
      limit: 10,
      from: new Date(Date.now() - 60_000),
      to: new Date(Date.now() + 60_000),
    } as const;
    const far = () => new Date(Date.now() + 5000);

    expect(
      (
        await call(control, "/logs/logs-example/lines", "POST", {
          labels: { host: "h" },
          level: "error",
          text: "injected line",
        })
      ).status,
    ).toBe(204);
    expect((await store.query(q, far())).lines).toHaveLength(1);

    expect((await call(control, "/logs/logs-example/unreachable")).status).toBe(204);
    await expect(store.query(q, far())).rejects.toMatchObject({ code: "Unreachable" });
    expect((await call(control, "/logs/logs-example/unreachable", "DELETE")).status).toBe(204);
    await expect(store.query(q, far())).resolves.toBeDefined();

    expect((await call(control, "/logs/nope/unreachable")).status).toBe(404);
    expect(
      (await call(control, "/logs/logs-example/lines", "POST", { labels: "bad" })).status,
    ).toBe(400);
  });
});
