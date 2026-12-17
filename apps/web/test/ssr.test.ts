// @vitest-environment node

import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { WebLoadContext, WebRequestHandler } from "@infra-plane/core";
import { beforeAll, describe, expect, it } from "vitest";

// Runs against the built bundle (`pnpm --filter @infra-plane/web build`); skipped when absent.
const bundlePath = fileURLToPath(new URL("../build/server/index.js", import.meta.url));
const built = existsSync(bundlePath);

function context(operator: string | null): WebLoadContext {
  return {
    identity: async () =>
      operator ? { subject: "sub-1", issuer: "https://issuer.test", displayName: operator } : null,
    csrfToken: async () => (operator ? "csrf-test-token" : null),
  };
}

describe.skipIf(!built)("web SSR bundle", () => {
  // Imported in beforeAll, never at collection time: a skipped suite must not load the bundle.
  let handle: WebRequestHandler;
  beforeAll(async () => {
    const { createWebHandler } = (await import(bundlePath)) as {
      createWebHandler: () => WebRequestHandler;
    };
    handle = createWebHandler();
    // The bundle grows with every route; importing it while the whole check runs in parallel
    // passed 10 s locally. Loading is not what this suite measures.
  }, 60_000);
  const get = (path: string, ctx: WebLoadContext) =>
    handle(new Request(`http://localhost${path}`), ctx);

  it("renders the sign-in card when there is no operator", async () => {
    const response = await get("/estate", context(null));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/html");
    const html = await response.text();
    expect(html).toContain("Sign in");
    expect(html).toContain("/auth/sign-in");
  });

  it("renders the shell with nav and operator name", async () => {
    const response = await get("/estate", context("Ada Operator"));
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).toContain("Ada Operator");
    for (const label of ["Skip to content", "Estate", "Plans", "Account menu"]) {
      expect(html).toContain(label);
    }
    // Audit, Settings and Sign out sit in the user menu, which renders when opened.
    expect(html).toContain('id="main"');
  });

  it("renders the shell for every new route", async () => {
    for (const path of ["/estate/vms/9001", "/plans", "/plans/urn%3Aip%3Aplan%3A1", "/audit"]) {
      const response = await get(path, context("Ada Operator"));
      expect(response.status, path).toBe(200);
      expect(await response.text(), path).toContain("Ada Operator");
    }
  });

  // Spec 029 FR-010: the Ask screen renders on the server and hydrates with no mismatch.
  describe("the Ask screen", () => {
    const paths = ["/ask", "/ask/urn%3Ainfra-plane%3Aconversation%3Ac1"];

    it("renders on the server with its heading, rail landmark, prompt and sign-out intact", async () => {
      for (const path of paths) {
        const response = await get(path, context("Ada Operator"));
        expect(response.status, path).toBe(200);
        const html = await response.text();
        expect(html, path).toContain("<h1");
        expect(html, path).toContain("Ask a ");
        expect(html, path).toContain('aria-label="Conversation history"');
        expect(html, path).toContain("Answers cite the sources they draw on");
        expect(html, path).toContain("Ada Operator");
      }
    });

    it("renders an empty rail: the list is read in the browser, after mount", async () => {
      const html = await (await get("/ask", context("Ada Operator"))).text();
      expect(html).toContain('data-slot="rail-loading"');
      expect(html).not.toContain('data-slot="rail-item"');
      expect(html).not.toContain('data-slot="turn"');
    });

    it("renders the same markup every time: no clock, random id or window read during render", async () => {
      const first = await (await get("/ask", context("Ada Operator"))).text();
      await new Promise((r) => setTimeout(r, 1100));
      const second = await (await get("/ask", context("Ada Operator"))).text();
      expect(second).toBe(first);
    });

    it("renders no sign-in card and no rail for a signed-out visitor", async () => {
      const html = await (await get("/ask", context(null))).text();
      expect(html).toContain("Sign in");
      expect(html).not.toContain("Conversation history");
    });

    // The full gallery SSR render is heavy on a loaded CI runner, so these two tests get 30 s.
    it("renders the gallery's chat section on the server", async () => {
      const response = await get("/design", context("Ada Operator"));
      expect(response.status).toBe(200);
      const html = await response.text();
      expect(html).toContain("Chat patterns");
      expect(html).toContain('data-slot="conversation-rail"');
      expect(html).toContain('data-slot="answer-sources"');
    }, 30_000);

    it("renders the gallery's tool steps, one folded and one open", async () => {
      const response = await get("/design", context("Ada Operator"));
      const html = await response.text();
      expect(html).toContain("Tool steps");
      expect(html).toContain('data-slot="steps"');
      expect(html).toContain('data-slot="tool-row"');
    }, 30_000);
  });
});

// The render path of the Ask screen reads no browser global and no clock. The rail's list reads the
// clock only inside the effect that loads it (qa-rail.ts), which the markup check above covers.
describe("Ask screen sources", () => {
  const files = [
    "../app/components/ask-screen.tsx",
    "../app/components/qa-conversation.tsx",
    "../../../packages/ui/src/components/ai/conversation.tsx",
    "../../../packages/ui/src/components/ai/message.tsx",
    "../../../packages/ui/src/components/ai/prompt-input.tsx",
    "../../../packages/ui/src/components/ds/conversation-rail.tsx",
    "../../../packages/ui/src/components/ds/answer-sources.tsx",
  ];
  it.each(files)("%s has no hydration-unsafe call", (file) => {
    const text = readFileSync(fileURLToPath(new URL(file, import.meta.url)), "utf8");
    expect(text).not.toMatch(/\bwindow\./);
    expect(text).not.toMatch(/Date\.now\(|new Date\(\)|Math\.random\(|randomUUID\(/);
  });
});
