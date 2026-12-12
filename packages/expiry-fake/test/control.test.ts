import { afterEach, describe, expect, it } from "vitest";
import { createDemoExpiry, type ExpiryControl, startExpiryControl } from "../src/index.js";

const DAY = 86_400_000;
let control: ExpiryControl | null = null;
afterEach(async () => {
  await control?.close();
  control = null;
});

const post = (port: number, path: string, body?: unknown, method = "POST") =>
  fetch(`http://127.0.0.1:${port}${path}`, {
    method,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

describe("expiry control port", () => {
  it("moves time, renews one item, sets a tunnel and fails the source", async () => {
    const fake = createDemoExpiry();
    control = await startExpiryControl([fake], 0);
    const before = await fake.read(new Date(Date.now() + 5000));
    const wiki = before.items.find((i) => i.subject === "wiki.example.internal:443");
    expect(wiki).toBeDefined();

    expect((await post(control.port, "/expiry/demo/advance", { days: 3 })).status).toBe(204);
    const after = await fake.read(new Date(Date.now() + 5000));
    const moved = after.items.find((i) => i.id === wiki?.id);
    expect((wiki?.notAfter.getTime() ?? 0) - (moved?.notAfter.getTime() ?? 0)).toBe(3 * DAY);

    const renewed = new Date(Date.now() + 90 * DAY).toISOString();
    expect(
      (
        await post(control.port, `/expiry/demo/items/${encodeURIComponent(wiki?.id ?? "")}`, {
          notAfter: renewed,
        })
      ).status,
    ).toBe(204);
    expect(
      (await fake.read(new Date(Date.now() + 5000))).items
        .find((i) => i.id === wiki?.id)
        ?.notAfter.toISOString(),
    ).toBe(renewed);

    const tunnelId = encodeURIComponent("demo:tunnel:laptop-example");
    expect(
      (
        await post(control.port, `/expiry/demo/tunnels/${tunnelId}`, {
          online: true,
          lastSeen: "now",
        })
      ).status,
    ).toBe(204);
    const t = (await fake.read(new Date(Date.now() + 5000))).tunnels.find(
      (x) => x.subject === "laptop-example",
    );
    expect(t?.online).toBe(true);
    // "now" is the control port's clock, not a date parsed from the word.
    expect(Math.abs((t?.lastSeen?.getTime() ?? 0) - Date.now())).toBeLessThan(5000);

    expect((await post(control.port, "/expiry/demo/unreachable")).status).toBe(204);
    await expect(fake.read(new Date(Date.now() + 5000))).rejects.toMatchObject({
      code: "Unreachable",
    });
    expect((await post(control.port, "/expiry/demo/unreachable", undefined, "DELETE")).status).toBe(
      204,
    );
    await expect(fake.read(new Date(Date.now() + 5000))).resolves.toBeDefined();
  });

  it("answers 404 for an unknown source or id and 400 for a bad body", async () => {
    const fake = createDemoExpiry();
    control = await startExpiryControl([fake], 0);
    expect((await post(control.port, "/expiry/nope/advance", { days: 1 })).status).toBe(404);
    expect(
      (await post(control.port, "/expiry/demo/items/none", { notAfter: new Date().toISOString() }))
        .status,
    ).toBe(404);
    expect((await post(control.port, "/expiry/demo/advance", { days: "x" })).status).toBe(400);
    expect(
      (
        await post(
          control.port,
          `/expiry/demo/tunnels/${encodeURIComponent("demo:tunnel:laptop-example")}`,
          { lastSeen: "yesterday-ish" },
        )
      ).status,
    ).toBe(400);
  });
});
