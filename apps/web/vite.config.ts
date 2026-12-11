import { fileURLToPath } from "node:url";
import { reactRouter } from "@react-router/dev/vite";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

// The server build takes server.ts as its entry. server.ts imports the virtual server build,
// so `build/server/index.js` exports createWebHandler() for the Hono process.
//
// `~/*` is aliased explicitly, not through `resolve.tsconfigPaths`: Vite 8's resolver then loads
// the tsconfig of every imported workspace file, and those tsconfigs `extends` a package name
// (`@infra-plane/config/tsconfig/base.json`) that it cannot resolve, so `pnpm dev` returns 500.
// Keep this alias in step with `paths` in tsconfig.json (tsc still reads that one).
export default defineConfig({
  plugins: [tailwindcss(), reactRouter()],
  resolve: { alias: { "~": fileURLToPath(new URL("./app", import.meta.url)) } },
  environments: {
    ssr: { build: { rollupOptions: { input: "./server.ts" } } },
  },
});
