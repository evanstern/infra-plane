import { readdirSync } from "node:fs";
import { defineConfig } from "vitest/config";

// One Vitest project per workspace package. Every project inherits the root config, so
// workspace packages resolve to their TypeScript source through the custom export condition.
const roots = [
  ...readdirSync("packages").map((name) => `packages/${name}`),
  "apps/server",
  "apps/web",
];

export default defineConfig({
  resolve: { conditions: ["@infra-plane/source"] },
  ssr: { resolve: { conditions: ["@infra-plane/source"] } },
  test: {
    passWithNoTests: true,
    projects: roots.map((root) => ({
      extends: true,
      // The web app imports through the `~/` alias that its tsconfig declares.
      ...(root === "apps/web" ? { resolve: { tsconfigPaths: true } } : {}),
      test: {
        name: root.split("/").pop(),
        root,
        // The web project renders React components, so it needs a DOM and runs .tsx tests too.
        include: root === "apps/web" ? ["test/**/*.test.{ts,tsx}"] : ["test/**/*.test.ts"],
        environment: root === "apps/web" ? "happy-dom" : "node",
        ...(root === "apps/web" ? { setupFiles: ["./test/setup.ts"] } : {}),
      },
    })),
  },
});
