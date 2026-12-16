import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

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
