// The web client reads the error envelope (spec 025, FR-004): `ApiError.code` is the registry
// code, the message is the envelope's, and a body that is not an envelope leaves the code null.
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, request } from "~/lib/api";
import { streamTurn } from "~/lib/qa-stream";

const stubFetch = (res: () => Response) =>
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => res()),
  );
afterEach(() => vi.unstubAllGlobals());

const caught = async (p: Promise<unknown>): Promise<ApiError> => {
  try {
    await p;
  } catch (e) {
    if (e instanceof ApiError) return e;
  }
  throw new Error("expected an ApiError");
};

describe("request reads the error envelope", () => {
  it("takes the code and message from the envelope", async () => {
    stubFetch(() =>
      Response.json({ error: { code: "stale-version", message: "reload it" } }, { status: 409 }),
    );
    const err = await caught(request("/api/x", null));
    expect(err.status).toBe(409);
    expect(err.code).toBe("stale-version");
    expect(err.message).toBe("Request failed (409): reload it");
  });

  it("keeps a null code for a body that is not an envelope", async () => {
    stubFetch(() => Response.json({ error: "turn_limit" }, { status: 409 }));
    expect((await caught(request("/api/x", null))).code).toBeNull();
    stubFetch(() => new Response("<html>bad gateway</html>", { status: 502 }));
    const err = await caught(request("/api/x", null));
    expect(err).toMatchObject({ status: 502, code: null, message: "Request failed (502)" });
  });

  it("a 401 envelope reads as unauthenticated", async () => {
    stubFetch(() =>
      Response.json({ error: { code: "unauthenticated", message: "x" } }, { status: 401 }),
    );
    expect((await caught(request("/api/x", null))).code).toBe("unauthenticated");
  });
});

describe("the stream's refusal reader uses the same envelope", () => {
  it("rejects with the registry code", async () => {
    stubFetch(() =>
      Response.json({ error: { code: "turn-running", message: "busy" } }, { status: 409 }),
    );
    const err = await caught(streamTurn({ question: "q", conversationId: null }, "t", () => {}));
    expect(err).toMatchObject({ status: 409, code: "turn-running", message: "busy" });
  });
});
