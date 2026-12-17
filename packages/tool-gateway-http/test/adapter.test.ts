// Spec 171 T009: the HTTP adapter for ToolGatewayPort, over a fake fetch.
import type { ExtCallRequest } from "@infra-plane/contracts";
import { isToolGatewayUnavailable } from "@infra-plane/core";
import { describe, expect, it } from "vitest";
import { CALL_PATH, CATALOG_PATH, createHttpToolGateway } from "../src/index.js";

const TOKEN = "service-token-value-for-tests";
const BASE = "http://gateway.example.internal:8080";

const catalog = {
  entries: [
    {
      server: "demo",
      tool: "stats",
      effect: "read",
      state: "offered",
      detail: null,
      description: "Stats",
      inputSchema: { type: "object" },
    },
  ],
};
const request: ExtCallRequest = {
  actor: { kind: "operator", subject: "op-1", issuer: "https://idp.test" },
  surface: "assistant",
  server: "demo",
  tool: "stats",
  arguments: { a: 1 },
};
const okOutcome = {
  ok: true,
  rendered: { kind: "text", text: "hi", truncated: false, notice: null, isError: false },
};

interface Seen {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const rig = (
  answer: (seen: Seen, signal: AbortSignal | undefined) => Promise<Response> | Response,
  timeoutMs = 5000,
) => {
  const seen: Seen[] = [];
  const fakeFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const s: Seen = {
      url: String(input),
      method: init?.method ?? "GET",
      headers: Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>)),
      body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
    };
    seen.push(s);
    return answer(s, init?.signal ?? undefined);
  }) as typeof fetch;
  return {
    seen,
    port: createHttpToolGateway({ baseUrl: `${BASE}/`, token: TOKEN, timeoutMs, fetch: fakeFetch }),
  };
};

describe("http tool gateway: the catalog", () => {
  it("posts to the internal route with the bearer and returns the parsed catalog", async () => {
    const r = rig(() => json(200, catalog));
    expect(await r.port.extCatalog()).toEqual(catalog);
    expect(r.seen).toHaveLength(1);
    expect(r.seen[0]?.url).toBe(`${BASE}${CATALOG_PATH}`);
    expect(r.seen[0]?.method).toBe("POST");
    expect(r.seen[0]?.headers.authorization).toBe(`Bearer ${TOKEN}`);
  });

  it("maps a connection failure, a 5xx, a 401 and a malformed body to gateway.unavailable", async () => {
    const failures: Array<() => Promise<Response> | Response> = [
      () => Promise.reject(new TypeError("fetch failed")),
      () => json(503, { error: { code: "x", message: "y" } }),
      () => json(401, { error: { code: "gateway.not_allowed", message: "no" } }),
      () => json(200, { entries: "nope" }),
    ];
    for (const fail of failures) {
      const err = await rig(fail)
        .port.extCatalog()
        .catch((e: unknown) => e);
      expect(isToolGatewayUnavailable(err)).toBe(true);
      expect((err as Error).message).not.toContain(TOKEN);
      expect((err as Error).message).not.toContain("example.internal");
    }
  });

  it("maps a timeout to gateway.unavailable", async () => {
    const r = rig(
      (_s, signal) =>
        new Promise<Response>((_resolve, reject) => {
          signal?.addEventListener("abort", () =>
            reject(new DOMException("aborted", "AbortError")),
          );
        }),
      30,
    );
    expect(isToolGatewayUnavailable(await r.port.extCatalog().catch((e: unknown) => e))).toBe(true);
  });
});

describe("http tool gateway: a call", () => {
  it("posts the request and returns the outcome", async () => {
    const r = rig(() => json(200, okOutcome));
    expect(await r.port.callExt(request)).toEqual(okOutcome);
    expect(r.seen[0]?.url).toBe(`${BASE}${CALL_PATH}`);
    expect(r.seen[0]?.body).toEqual(request);
    expect(r.seen[0]?.headers.authorization).toBe(`Bearer ${TOKEN}`);
  });

  it("passes a refusal through as an outcome, not a failure", async () => {
    const refused = { ok: false, code: "ext.not_offered", message: "That tool is not offered." };
    expect(await rig(() => json(200, refused)).port.callExt(request)).toEqual(refused);
  });

  it("an unreachable gateway is a gateway.unavailable outcome and is tried once", async () => {
    const unavailable = {
      ok: false,
      code: "gateway.unavailable",
      message: "The tool gateway can't be reached right now.",
    };
    const down = rig(() => Promise.reject(new TypeError("fetch failed")));
    expect(await down.port.callExt(request)).toEqual(unavailable);
    expect(down.seen).toHaveLength(1);
    const five = rig(() => json(502, {}));
    expect(await five.port.callExt(request)).toEqual(unavailable);
    expect(five.seen).toHaveLength(1);
    expect(await rig(() => json(200, { nonsense: true })).port.callExt(request)).toEqual(
      unavailable,
    );
  });
});

describe("http tool gateway: the probe", () => {
  it("resolves when /healthz answers and throws unavailable otherwise", async () => {
    const up = rig(() => json(200, { ok: true }));
    await up.port.probe();
    expect(up.seen[0]?.url).toBe(`${BASE}/healthz`);
    expect(up.seen[0]?.method).toBe("GET");
    const down = rig(() => json(503, {}));
    expect(isToolGatewayUnavailable(await down.port.probe().catch((e: unknown) => e))).toBe(true);
  });
});
