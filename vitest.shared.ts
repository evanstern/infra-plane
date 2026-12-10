import { defineConfig } from "vitest/config";

// Settings every package's Vitest config shares. Workspace packages resolve to their
// TypeScript source through the custom export condition, as the type-check does.
export const sharedConfig = defineConfig({
  resolve: { conditions: ["@infra-plane/source"] },
  ssr: { resolve: { conditions: ["@infra-plane/source"] } },
  test: {
    passWithNoTests: true,
    include: ["test/**/*.test.ts"],
    environment: "node",
  },
});
