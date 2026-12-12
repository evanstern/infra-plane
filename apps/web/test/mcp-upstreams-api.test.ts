// Spec 077: the Settings client calls the verbs the API route serves (PUT for a save).
import { afterEach, describe, expect, it, vi } from "vitest";
import { putMcpUpstream } from "~/lib/api";

afterEach(() => vi.unstubAllGlobals());

describe("putMcpUpstream", () => {
  it("sends a PUT to the server's path", async () => {
    const fetchMock = vi.fn(async () => Response.json({}, { status: 400 }));
    vi.stubGlobal("fetch", fetchMock);
    await putMcpUpstream("demo", { url: "http://demo.example.internal/mcp" }, null, "csrf").catch(
      () => undefined,
    );
    const call = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(call[0]).toBe("/api/mcp-upstreams/demo");
    expect(call[1].method).toBe("PUT");
  });
});
