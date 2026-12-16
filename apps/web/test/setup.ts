import { cleanup, configure } from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vitest";

// The first render in a file waits on route modules compiled cold; on a loaded CI runner that can
// pass Testing Library's 1 s default for findBy* and waitFor (PR 77: two files' first tests).
configure({ asyncUtilTimeout: 5000 });

// Testing Library only unmounts between tests on its own when the runner exposes globals.
afterEach(cleanup);

// A tab bar keeps its selection in the URL hash; a hash must not leak into the next test.
afterEach(() => {
  if (typeof window !== "undefined" && window.location.hash !== "") {
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
  }
});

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
