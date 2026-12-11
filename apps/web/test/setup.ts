import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vitest";

// Testing Library only unmounts between tests on its own when the runner exposes globals.
afterEach(cleanup);

// happy-dom has no ResizeObserver; Radix popper components read element sizes through one.
if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

// The assistant panel reads its profile from the API (spec 042). A test that does not care gets a
// refusal, never a real connection; a test that does stubs `fetch` itself.
beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response("no", { status: 404 })),
  );
});
