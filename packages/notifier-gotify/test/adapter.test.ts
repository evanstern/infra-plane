import { PortError } from "@infra-plane/core";
import { sampleNotification } from "@infra-plane/core/test/contract";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createGotifyNotifier } from "../src/index.js";
import {
  FIXTURE_TOKEN,
  type GotifyFixture,
  startGotifyFixture,
} from "./fixtures/gotify-fixture-server.js";

let fx: GotifyFixture;
beforeEach(async () => {
  fx = await startGotifyFixture();
});
afterEach(async () => {
  await fx.close();
});

const soon = (ms = 3000) => new Date(Date.now() + ms);
const make = (over: Partial<Parameters<typeof createGotifyNotifier>[0]> = {}) =>
  createGotifyNotifier({ name: "phone-example", baseUrl: fx.url, token: FIXTURE_TOKEN, ...over });
const codeOf = async (p: Promise<unknown>): Promise<string> => {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(PortError);
  return (err as PortError).code;
};

describe("request shape", () => {
  it("POSTs JSON to /message with the token in X-Gotify-Key and never in the URL or body", async () => {
    await make().send(sampleNotification(), soon());
    const r = fx.requests[0];
    expect(r?.method).toBe("POST");
    expect(r?.path).toBe("/message");
    expect(r?.key).toBe(FIXTURE_TOKEN);
    expect(r?.contentType).toContain("application/json");
    expect(JSON.stringify(r?.body)).not.toContain(FIXTURE_TOKEN);
  });

  it("sends the title, a markdown body with the link, and the click URL", async () => {
    const n = sampleNotification();
    await make().send(n, soon());
    const body = fx.requests[0]?.body as Record<string, unknown>;
    expect(body.title).toBe(n.title);
    expect(String(body.message)).toContain(n.body);
    expect(String(body.message)).toContain(n.url);
    const extras = body.extras as Record<string, Record<string, unknown>>;
    expect(extras["client::display"]?.contentType).toBe("text/markdown");
    const click = (extras["client::notification"]?.click ?? {}) as { url?: string };
    expect(click.url).toBe(n.url);
  });

  it("maps severity to priority: critical high, warning middle, info low", async () => {
    const send = (severity: "critical" | "warning" | "info") =>
      make().send(sampleNotification({ severity }), soon());
    await send("critical");
    await send("warning");
    await send("info");
    const p = fx.requests.map((r) => r.body?.priority as number);
    expect(p[0]).toBeGreaterThanOrEqual(8);
    expect(p[1]).toBeGreaterThan(p[2] ?? 99);
    expect(p[1]).toBeLessThan(p[0] ?? 0);
    expect(p[2]).toBeLessThanOrEqual(3);
  });

  it("marks a resolved push in the title and sends it at low priority", async () => {
    await make().send(sampleNotification({ resolved: true, severity: "critical" }), soon());
    const body = fx.requests[0]?.body as Record<string, unknown>;
    expect(String(body.title).toLowerCase()).toContain("resolved");
    expect(body.priority as number).toBeLessThanOrEqual(3);
  });

  it("declares no action buttons, so never sends them as extras, and says so in capabilities", async () => {
    const adapter = make();
    expect(adapter.capabilities()).toEqual({ actions: false, priority: true, markdown: true });
    await adapter.send(sampleNotification(), soon());
    expect(JSON.stringify(fx.requests[0]?.body)).not.toContain("actions");
  });

  it("returns the id Gotify gave the message as the provider id", async () => {
    const out = await make().send(sampleNotification(), soon());
    expect(out.providerId).toBe("1");
  });

  it("keeps a base path prefix", async () => {
    // The fixture serves /message only at the root, so a prefix proves the join by 404 -> Invalid.
    const code = await codeOf(
      make({ baseUrl: `${fx.url}/gotify/` }).send(sampleNotification(), soon()),
    );
    expect(code).toBe("Invalid");
    expect(fx.requests[0]?.path).toBe("/gotify/message");
  });
});

describe("error mapping", () => {
  it("maps 401 and 403 to Forbidden", async () => {
    expect(await codeOf(make({ token: "nope" }).send(sampleNotification(), soon()))).toBe(
      "Forbidden",
    );
    fx.failWith(403);
    expect(await codeOf(make().send(sampleNotification(), soon()))).toBe("Forbidden");
  });

  it("maps 400 to Invalid and 5xx to Unreachable", async () => {
    fx.failWith(400);
    expect(await codeOf(make().send(sampleNotification(), soon()))).toBe("Invalid");
    fx.failWith(502);
    expect(await codeOf(make().send(sampleNotification(), soon()))).toBe("Unreachable");
  });

  it("maps a slow server past the deadline to Unreachable", async () => {
    fx.setDelay(500);
    expect(await codeOf(make().send(sampleNotification(), soon(50)))).toBe("Unreachable");
  });

  it("never puts the token in an error message", async () => {
    for (const status of [400, 401, 502]) {
      fx.failWith(status);
      const err = await make()
        .send(sampleNotification(), soon())
        .then(
          () => null,
          (e: unknown) => e,
        );
      expect((err as PortError).message).not.toContain(FIXTURE_TOKEN);
    }
  });
});
