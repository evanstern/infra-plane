# infra-plane image (ADR-0014): one Node process, configured at run time through IP_* variables.
# Stage 1 builds and prunes the workspace. Stage 2 copies only what runs.
# Digest pin: node:26-slim as published on 2026-12-09. Update it with each Node patch release.
ARG NODE_IMAGE=node:26-slim@sha256:0266f6c9d930c7e62881a56f737231ea23fc02b0e96703da0784a09032f71389

FROM ${NODE_IMAGE} AS build
WORKDIR /app
ENV CI=true
# Node 26 ships without corepack, so install the pnpm version that package.json pins.
COPY package.json ./
RUN npm install --global "pnpm@$(node -p "require('./package.json').packageManager.split('@')[1]")"
COPY . .
# pnpm skips build scripts of test-only packages (Testcontainers); they are pruned below.
RUN pnpm install --frozen-lockfile --config.strict-dep-builds=false
# One task graph for the whole workspace: every package builds with tsc -b, the web app with react-router build.
RUN pnpm exec turbo run build
# Drop development dependencies, then copy the runtime files into /out at their repository paths.
# apps/*/dist is api, mcp and server: one process, three packages (spec 027). apps/web ships build/.
# examples/plugin-example ships because the demo runs it in-process (spec 126 D8).
RUN rm -rf node_modules apps/*/node_modules packages/*/node_modules examples/*/node_modules \
 && pnpm install --frozen-lockfile --prod --config.strict-dep-builds=false
RUN mkdir /out \
 && cp -a --parents package.json pnpm-workspace.yaml node_modules \
      apps/*/package.json apps/*/node_modules apps/*/dist apps/web/build \
      packages/*/package.json packages/*/node_modules packages/*/dist \
      examples/*/package.json examples/*/node_modules examples/*/dist \
      packages/store-postgres/migrations packages/authz-cedar/policies evals/golden evals/judge docs/help /out/

FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production
WORKDIR /app
# Two extra packages. The mount probe (spec 060, ADR-0032) runs the system ssh client; the git memory
# adapter (spec 179, ADR-0134) runs the git program, and without it IP_MEMORY=git stops the start.
# The memory directory is made here, owned by node, so a named volume mounted on it starts out
# writable by the container user (uid 1000).
RUN apt-get update \
 && apt-get install -y --no-install-recommends openssh-client git \
 && rm -rf /var/lib/apt/lists/* \
 && mkdir -p /var/lib/infra-plane/memory \
 && chown node:node /var/lib/infra-plane/memory
COPY --from=build --chown=node:node /out/ ./
# The release version the app-docs source reports (spec 096, ADR-0081): set at build time.
ARG APP_VERSION=dev
ENV IP_APP_VERSION=${APP_VERSION}
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.IP_PORT||8080)+'/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
# index.ts migrates the database before it listens; a failed migration stops start-up.
CMD ["node", "apps/server/dist/index.js"]
