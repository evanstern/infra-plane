#!/usr/bin/env node
// check-boundaries.mjs — enforce ADR-0005 / ADR-0012: the core imports no adapter and no vendor SDK.
// Fails when packages/core declares a forbidden dependency or a core source file imports one.

import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";

const CORE = "packages/core";
const FORBIDDEN = [
  /^@infra-plane\/(?!core$|contracts$)/, // any other workspace package (adapters, apps); the zod-only contract package is allowed (ADR-0021)
  /^pg$/,
  /^pg-/,
  /^kysely/,
  /^openid-client$/,
  /^oidc-provider$/,
  /^hono$/,
  /^@hono\//,
  /^@modelcontextprotocol\//, // includes @modelcontextprotocol/client (ADR-0015: source-akashic only)
  /^@infra-plane\/(llm-openai|llm-fake|source-akashic|source-hypervisor|source-fake|backup-hypervisor|backup-archive|source-backups|source-runtime|source-health|source-storage|wiki-folder|health-fake|health-gatus|metrics-beszel|metrics-hypervisor|storage-fake|storage-synology|mount-fake|mount-ssh|host-fake|host-ssh|logs-fake|media-fake|media-emby|logs-loki|logs-victoria|source-logs|mcp-upstream-fake|mcp-upstream-http|embed-openai|hook-http|caller-auth-oauth|delegation-self-issued|delegation-keycloak|secrets-fake|secrets-vaultwarden|agent-runtime-fake|agent-runtime-hermes|agent-runtime-paperclip|agent-runtime-openclaw|deploy-fake|deploy-exec|iac-fake|iac-terraform|proxy-fake|proxy-traefik-file|dns-fake|dns-pihole|discovery-fake|discovery-pihole|discovery-nmap|sot-netbox|expiry-fake|expiry-tls|expiry-rdap|expiry-tailscale|image-updates-fake|image-updates-renovate|image-updates-registry|drill-archive-ssh|drill-archive-fake|broker-proxmox|broker-github-app|audit-export-otlp|audit-export-fake|memory-fake|memory-git|sandbox-fake|sandbox-proxmox-lxc|sandbox-container|sandbox-firecracker|source-memory)$/, // new adapters, named explicitly
  /^react/,
  /^@react-router\//,
  /^undici$/,
  /^proxmox/,
  /^ai$/, // the AI SDK is a presentation detail of apps/api (spec 028, ADR-0018)
  /^@ai-sdk\//,
];
const isForbidden = (spec) => FORBIDDEN.some((re) => re.test(spec));

const failures = [];

// The shared settings package (@infra-plane/config, ADR-0020) holds TypeScript, Vitest and Biome
// settings, never code a package imports at run time. Every package lists it as a devDependency
// so `extends` resolves; that one declaration is exempt. A source or test import of it is not.
const isConfigDevDependency = (field, name) =>
  field === "devDependencies" && name === "@infra-plane/config";

const pkg = JSON.parse(readFileSync(join(CORE, "package.json"), "utf8"));
for (const field of [
  "dependencies",
  "devDependencies",
  "peerDependencies",
  "optionalDependencies",
]) {
  for (const name of Object.keys(pkg[field] ?? {})) {
    if (isConfigDevDependency(field, name)) continue;
    if (isForbidden(name)) failures.push(`${CORE}/package.json ${field} declares ${name}`);
  }
}

function* walk(dir) {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) yield* walk(path);
    else if (/\.(ts|tsx|mts|js|mjs)$/.test(entry)) yield path;
  }
}

const IMPORT =
  /(?:import|export)\s[^'"]*?from\s*["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)|import\s*["']([^"']+)["']/g;
for (const dir of ["src", "test"].map((d) => join(CORE, d))) {
  let files;
  try {
    files = [...walk(dir)];
  } catch {
    continue;
  }
  for (const file of files) {
    const text = readFileSync(file, "utf8");
    for (const m of text.matchAll(IMPORT)) {
      const spec = m[1] ?? m[2] ?? m[3];
      const bare = spec.startsWith("@")
        ? spec.split("/").slice(0, 2).join("/")
        : spec.split("/")[0];
      if (isForbidden(bare)) failures.push(`${file} imports ${spec}`);
    }
  }
}

// ADR-0015: the hypervisor context source is a pure adapter over the core port. It may declare
// and import @infra-plane/core only — no other workspace package, no third-party runtime dependency.
// Spec 030: the two backup-source adapters follow the same rule. Tests alone may also import the
// test runner and, for backup-hypervisor, the hypervisor fake the suite runs over.
const PURE_ADAPTERS = [
  {
    dir: "packages/source-hypervisor",
    testOnly: new Set(["vitest", "@infra-plane/hypervisor-fake"]),
  },
  {
    dir: "packages/backup-hypervisor",
    testOnly: new Set(["vitest", "@infra-plane/hypervisor-fake"]),
  },
  { dir: "packages/backup-archive", testOnly: new Set(["vitest"]) },
  { dir: "packages/source-backups", testOnly: new Set(["vitest"]) },
  // Spec 052: the agent-runtime adapters follow the same rule (the core port only).
  { dir: "packages/agent-runtime-fake", testOnly: new Set(["vitest"]) },
  { dir: "packages/agent-runtime-hermes", testOnly: new Set(["vitest"]) },
  // Spec 079: Paperclip (REST) imports the core only; OpenClaw (gateway WebSocket) adds `ws`.
  { dir: "packages/agent-runtime-paperclip", testOnly: new Set(["vitest"]) },
  {
    dir: "packages/agent-runtime-openclaw",
    testOnly: new Set(["vitest"]),
    extra: new Set(["ws"]),
  },
  {
    dir: "packages/source-runtime",
    testOnly: new Set(["vitest", "@infra-plane/runtime-fake"]),
  },
  // Spec 045: the live health context source imports the core only (ADR-0015).
  {
    dir: "packages/source-health",
    testOnly: new Set(["vitest", "@infra-plane/health-fake", "@infra-plane/runtime-fake"]),
  },
  // Spec 060: the live storage context source imports the core only (ADR-0015).
  {
    dir: "packages/source-storage",
    testOnly: new Set([
      "vitest",
      "@infra-plane/storage-fake",
      "@infra-plane/mount-fake",
      "@infra-plane/store-memory",
    ]),
  },
  // Spec 045 (ADR-0027): the health adapters import the core port and nothing else.
  { dir: "packages/health-fake", testOnly: new Set(["vitest"]) },
  { dir: "packages/health-gatus", testOnly: new Set(["vitest"]) },
  { dir: "packages/metrics-beszel", testOnly: new Set(["vitest"]) },
  // Spec 106 (ADR-0090): the hypervisor metrics source imports the core port and nothing else.
  {
    dir: "packages/metrics-hypervisor",
    testOnly: new Set(["vitest", "@infra-plane/hypervisor-fake"]),
  },
  // Spec 173 (ADR-0127 decision 6): the guard adapters import the core port and nothing else.
  { dir: "packages/guard-fake", testOnly: new Set(["vitest"]) },
  { dir: "packages/guard-heuristic", testOnly: new Set(["vitest"]) },
  { dir: "packages/guard-http-classifier", testOnly: new Set(["vitest"]) },
  // Spec 179 (ADR-0134): the memory adapters and the memory context source import the core only.
  { dir: "packages/memory-fake", testOnly: new Set(["vitest"]) },
  { dir: "packages/memory-git", testOnly: new Set(["vitest"]) },
  { dir: "packages/source-memory", testOnly: new Set(["vitest", "@infra-plane/memory-fake"]) },
  // Spec 062 (ADR-0034): the media-server adapters import the core port and nothing else.
  { dir: "packages/media-fake", testOnly: new Set(["vitest"]) },
  { dir: "packages/media-emby", testOnly: new Set(["vitest"]) },
  // Spec 061 (ADR-0033): the log-store adapters import the core port and nothing else.
  { dir: "packages/logs-fake", testOnly: new Set(["vitest"]) },
  // Spec 061: the live log context source imports the core only (ADR-0015); its tests use the fake store.
  { dir: "packages/source-logs", testOnly: new Set(["vitest", "@infra-plane/logs-fake"]) },
  { dir: "packages/logs-loki", testOnly: new Set(["vitest"]) },
  { dir: "packages/logs-victoria", testOnly: new Set(["vitest"]) },
  // Spec 065 (ADR-0044): the expiry source adapters import the core port and nothing else.
  // Spec 129 (ADR-0120): the discovery and source-of-truth adapters import the core ports and nothing else.
  { dir: "packages/discovery-fake", testOnly: new Set(["vitest"]) },
  { dir: "packages/discovery-pihole", testOnly: new Set(["vitest"]) },
  { dir: "packages/discovery-nmap", testOnly: new Set(["vitest"]) },
  { dir: "packages/sot-netbox", testOnly: new Set(["vitest"]) },
  { dir: "packages/expiry-fake", testOnly: new Set(["vitest"]) },
  { dir: "packages/expiry-tls", testOnly: new Set(["vitest"]) },
  { dir: "packages/expiry-rdap", testOnly: new Set(["vitest"]) },
  { dir: "packages/expiry-tailscale", testOnly: new Set(["vitest"]) },
  // Spec 060 (ADR-0032): the storage and mount-probe adapters import the core port and nothing else.
  { dir: "packages/storage-fake", testOnly: new Set(["vitest"]) },
  { dir: "packages/mount-fake", testOnly: new Set(["vitest"]) },
  { dir: "packages/storage-synology", testOnly: new Set(["vitest"]) },
  { dir: "packages/mount-ssh", testOnly: new Set(["vitest"]) },
  // Spec 056: the fake desired-state source imports the core port and nothing else.
  { dir: "packages/desired-fake", testOnly: new Set(["vitest"]) },
  // Spec 057: the secret-source adapters import the core port and nothing else.
  { dir: "packages/secrets-fake", testOnly: new Set(["vitest"]) },
  { dir: "packages/secrets-vaultwarden", testOnly: new Set(["vitest"]) },
  // Spec 058: the deploy-runner adapters import the core port and nothing else.
  { dir: "packages/deploy-fake", testOnly: new Set(["vitest"]) },
  { dir: "packages/deploy-exec", testOnly: new Set(["vitest"]) },
  // Spec 077 (ADR-0070): the MCP upstream adapters import the core port and nothing else.
  // Spec 171 (ADR-0127): they import the port from the gateway package, the one named extra.
  {
    dir: "packages/mcp-upstream-fake",
    testOnly: new Set(["vitest"]),
    extra: new Set(["@infra-plane/gateway"]),
  },
  {
    dir: "packages/mcp-upstream-http",
    testOnly: new Set(["vitest"]),
    extra: new Set(["@infra-plane/gateway"]),
  },
  // Spec 178 (ADR-0127): the embeddings client for the gateway's tool search imports the port from
  // the gateway package, the one named extra.
  {
    dir: "packages/embed-openai",
    testOnly: new Set(["vitest"]),
    extra: new Set(["@infra-plane/gateway"]),
  },
  // Spec 180 (ADR-0127, ADR-0135): the OAuth caller-auth adapter imports the port from the gateway
  // package and checks JWTs with `jose`; the JWT code lives here, never in the gateway.
  {
    dir: "packages/caller-auth-oauth",
    testOnly: new Set(["vitest"]),
    extra: new Set(["@infra-plane/gateway", "jose"]),
  },
  // Spec 180 (ADR-0127, ADR-0135): the Keycloak delegation adapter imports the port from the
  // gateway package and speaks plain HTTP to the realm.
  {
    dir: "packages/delegation-keycloak",
    testOnly: new Set(["vitest"]),
    extra: new Set(["@infra-plane/gateway"]),
  },
  // Spec 180 (ADR-0127, ADR-0135): the self-issued delegation adapter imports the port from the
  // gateway package and signs with `jose`.
  {
    dir: "packages/delegation-self-issued",
    testOnly: new Set(["vitest"]),
    extra: new Set(["@infra-plane/gateway", "jose"]),
  },
  // Spec 178 (ADR-0127): the http hook adapter imports the port from the gateway package.
  {
    dir: "packages/hook-http",
    testOnly: new Set(["vitest"]),
    extra: new Set(["@infra-plane/gateway"]),
  },
  // Spec 073 (ADR-0061): the IaC-runner adapters import the core port and nothing else, except that
  // the terraform adapter reuses the spec 058 exec core (spec 073 D1), the one named extra below.
  { dir: "packages/iac-fake", testOnly: new Set(["vitest"]) },
  {
    dir: "packages/iac-terraform",
    testOnly: new Set(["vitest"]),
    extra: new Set(["@infra-plane/deploy-exec"]),
  },
  // Spec 074 (ADR-0062): the proxy-routes and dns-records adapters import the core port and nothing else.
  { dir: "packages/proxy-fake", testOnly: new Set(["vitest"]) },
  { dir: "packages/proxy-traefik-file", testOnly: new Set(["vitest"]) },
  { dir: "packages/dns-fake", testOnly: new Set(["vitest"]) },
  { dir: "packages/dns-pihole", testOnly: new Set(["vitest"]) },
  // Spec 123 (ADR-0111): the audit span exporters import the core port and nothing else.
  { dir: "packages/audit-export-otlp", testOnly: new Set(["vitest"]) },
  { dir: "packages/audit-export-fake", testOnly: new Set(["vitest"]) },
  // Spec 075 (ADR-0063): the image-updates adapters import the core port and nothing else. The
  // renovate adapter's tests use the forge and desired-state fakes.
  { dir: "packages/image-updates-fake", testOnly: new Set(["vitest"]) },
  {
    dir: "packages/image-updates-renovate",
    testOnly: new Set(["vitest", "@infra-plane/forge-fake", "@infra-plane/desired-fake"]),
  },
  {
    dir: "packages/image-updates-registry",
    testOnly: new Set(["vitest", "@infra-plane/desired-fake"]),
  },
];
// Spec 115 (ADR-0101): the credential-broker adapters import the core port. The Proxmox broker reuses
// the hypervisor adapter's HTTP client, the one named extra, as drill-proxmox does.
PURE_ADAPTERS.push(
  {
    dir: "packages/broker-proxmox",
    testOnly: new Set(["vitest"]),
    extra: new Set(["@infra-plane/hypervisor-proxmox"]),
  },
  { dir: "packages/broker-github-app", testOnly: new Set(["vitest"]) },
  // Spec 181 (ADR-0136): the sandbox adapters import the core port; the Proxmox LXC adapter reuses
  // the hypervisor adapter's HTTP client, the one named extra, as drill-proxmox does.
  { dir: "packages/sandbox-fake", testOnly: new Set(["vitest"]) },
  // Spec 186: the container adapter imports only the core port (the runner is core's too).
  { dir: "packages/sandbox-container", testOnly: new Set(["vitest"]) },
  // Spec 187: the Firecracker adapter imports only the core port; its tests use node built-ins.
  { dir: "packages/sandbox-firecracker", testOnly: new Set(["vitest"]) },
  {
    dir: "packages/sandbox-proxmox-lxc",
    testOnly: new Set(["vitest"]),
    extra: new Set(["@infra-plane/hypervisor-proxmox"]),
  },
  // Spec 171 (ADR-0127): the HTTP adapter for the core's ToolGatewayPort reads the contracts' shapes.
  {
    dir: "packages/tool-gateway-http",
    testOnly: new Set(["vitest"]),
    extra: new Set(["@infra-plane/contracts"]),
  },
);
const isAllowedForPureAdapter = (spec, extra) =>
  spec === "@infra-plane/core" || (extra?.has(spec) ?? false);
for (const { dir: adapter, testOnly, extra } of PURE_ADAPTERS) {
  const adapterPkg = JSON.parse(readFileSync(join(adapter, "package.json"), "utf8"));
  for (const field of ["dependencies", "peerDependencies", "optionalDependencies"]) {
    for (const name of Object.keys(adapterPkg[field] ?? {})) {
      if (!isAllowedForPureAdapter(name, extra))
        failures.push(`${adapter}/package.json ${field} declares ${name}`);
    }
  }
  for (const dir of ["src", "test"].map((d) => join(adapter, d))) {
    let files;
    try {
      files = [...walk(dir)];
    } catch {
      continue;
    }
    for (const file of files) {
      const text = readFileSync(file, "utf8");
      for (const m of text.matchAll(IMPORT)) {
        const spec = m[1] ?? m[2] ?? m[3];
        if (spec.startsWith(".") || spec.startsWith("node:")) continue;
        const bare = spec.startsWith("@")
          ? spec.split("/").slice(0, 2).join("/")
          : spec.split("/")[0];
        const inTest = dir.endsWith("test");
        if (!isAllowedForPureAdapter(bare, extra) && !(inTest && testOnly.has(bare)))
          failures.push(`${file} imports ${spec}`);
      }
    }
  }
}

// ADR-0021: the contract package is zod and nothing else. It declares no dependency but zod, and
// no source file imports anything but zod and relative paths; tests may also import vitest.
const CONTRACTS = "packages/contracts";
// Spec 028 names the AI SDK (`ai`, `@ai-sdk/*`) in particular; the zod-only rule already bars it,
// and the message says why.
const isAiSdk = (spec) => spec === "ai" || spec.startsWith("@ai-sdk/");
const isAllowedForContracts = (spec) => spec === "zod";
const TEST_ONLY_CONTRACTS = new Set(["vitest"]);
const contractsPkg = JSON.parse(readFileSync(join(CONTRACTS, "package.json"), "utf8"));
for (const field of [
  "dependencies",
  "devDependencies",
  "peerDependencies",
  "optionalDependencies",
]) {
  for (const name of Object.keys(contractsPkg[field] ?? {})) {
    if (isConfigDevDependency(field, name)) continue;
    if (!isAllowedForContracts(name))
      failures.push(
        `${CONTRACTS}/package.json ${field} declares ${name}${isAiSdk(name) ? " (the AI SDK is not allowed here, spec 028)" : ""}`,
      );
  }
}
for (const dir of ["src", "test"].map((d) => join(CONTRACTS, d))) {
  let files;
  try {
    files = [...walk(dir)];
  } catch {
    continue;
  }
  for (const file of files) {
    const text = readFileSync(file, "utf8");
    for (const m of text.matchAll(IMPORT)) {
      const spec = m[1] ?? m[2] ?? m[3];
      if (spec.startsWith(".")) continue;
      const bare = spec.startsWith("@")
        ? spec.split("/").slice(0, 2).join("/")
        : spec.split("/")[0];
      const inTest = dir.endsWith("test");
      if (!isAllowedForContracts(bare) && !(inTest && TEST_ONLY_CONTRACTS.has(bare)))
        failures.push(
          `${file} imports ${spec}${isAiSdk(bare) ? " (the AI SDK is not allowed here, spec 028)" : ""}`,
        );
    }
  }
}

// ADR-0019, ADR-0020: the UI package may import the contract package and no other workspace
// package, and never the web app. It declares no other workspace dependency; no source or test
// file imports another @infra-plane package, the app's `~/` alias, or a path outside the package.
const UI = "packages/ui";
const isWorkspaceSpec = (spec) => spec.startsWith("@infra-plane/") || spec.startsWith("~/");
// Spec 029 FR-009: the chat patterns are presentational and take props and children, so the AI SDK
// (`ai`, `@ai-sdk/*`) stays out of the UI package; the app owns the chat state.
const isAllowedForUi = (spec) =>
  !isAiSdk(spec.startsWith("@") ? spec.split("/").slice(0, 2).join("/") : spec.split("/")[0]) &&
  (!isWorkspaceSpec(spec) || spec.split("/").slice(0, 2).join("/") === "@infra-plane/contracts");
const uiHint = (spec) =>
  isAiSdk(spec.startsWith("@") ? spec.split("/").slice(0, 2).join("/") : spec.split("/")[0])
    ? " (the AI SDK is not allowed in the UI package, spec 029)"
    : "";
const uiPkg = JSON.parse(readFileSync(join(UI, "package.json"), "utf8"));
for (const field of [
  "dependencies",
  "devDependencies",
  "peerDependencies",
  "optionalDependencies",
]) {
  for (const name of Object.keys(uiPkg[field] ?? {})) {
    if (isConfigDevDependency(field, name)) continue;
    if (!isAllowedForUi(name))
      failures.push(`${UI}/package.json ${field} declares ${name}${uiHint(name)}`);
  }
}
for (const dir of ["src", "test"].map((d) => join(UI, d))) {
  let files;
  try {
    files = [...walk(dir)];
  } catch {
    continue;
  }
  for (const file of files) {
    const text = readFileSync(file, "utf8");
    for (const m of text.matchAll(IMPORT)) {
      const spec = m[1] ?? m[2] ?? m[3];
      if (spec.startsWith(".")) {
        if (!resolve(dirname(file), spec).startsWith(`${resolve(UI)}${sep}`))
          failures.push(`${file} imports ${spec}, outside ${UI}`);
        continue;
      }
      if (!isAllowedForUi(spec)) failures.push(`${file} imports ${spec}${uiHint(spec)}`);
    }
  }
}

// Spec 027, ADR-0020: apps/api and apps/mcp each export a request handler and receive their
// services from the composition root (apps/server). They may import the core and the contract
// package from the workspace and their own vendor libraries; never an adapter, each other, the
// server, the web app or the UI package. Manifests, sources and tests all follow the rule, so a
// test that needs fakes lives in apps/server/test.
const isWorkspaceImport = (spec) => spec.startsWith("@infra-plane/");
const isAllowedForApp = (spec) => {
  if (!isWorkspaceImport(spec)) return true;
  const name = spec.split("/").slice(0, 2).join("/");
  return name === "@infra-plane/core" || name === "@infra-plane/contracts";
};
for (const APP of ["apps/api", "apps/mcp"]) {
  const appPkg = JSON.parse(readFileSync(join(APP, "package.json"), "utf8"));
  for (const field of [
    "dependencies",
    "devDependencies",
    "peerDependencies",
    "optionalDependencies",
  ]) {
    for (const name of Object.keys(appPkg[field] ?? {})) {
      if (isConfigDevDependency(field, name)) continue;
      if (!isAllowedForApp(name)) failures.push(`${APP}/package.json ${field} declares ${name}`);
    }
  }
  for (const dir of ["src", "test"].map((d) => join(APP, d))) {
    let files;
    try {
      files = [...walk(dir)];
    } catch {
      continue;
    }
    for (const file of files) {
      const text = readFileSync(file, "utf8");
      for (const m of text.matchAll(IMPORT)) {
        const spec = m[1] ?? m[2] ?? m[3];
        if (spec.startsWith(".")) {
          if (!resolve(dirname(file), spec).startsWith(`${resolve(APP)}${sep}`))
            failures.push(`${file} imports ${spec}, outside ${APP}`);
          continue;
        }
        if (!isAllowedForApp(spec)) failures.push(`${file} imports ${spec}`);
      }
    }
  }
}

// Spec 171 D9, ADR-0127 decision 3: the gateway package never imports core code. It may declare and
// import only the contract package, zod, node: built-ins and its own relative files (the shared
// settings package and the test runner are exempt as for the core: dev-only). The MCP SDK is not
// needed by the relay today; if it ever is, this rule names it explicitly. The directory can be
// overridden so the self-test (scripts/check-boundaries.test.mjs) can aim the rule at a fixture.
const GATEWAY = process.env.CHECK_BOUNDARIES_GATEWAY_DIR ?? "packages/gateway";
const isAllowedForGateway = (spec) => spec === "@infra-plane/contracts" || spec === "zod";
const gatewayHint = (spec) =>
  spec.startsWith("@modelcontextprotocol/")
    ? " (the MCP SDK is not allowed here until this rule names it, ADR-0127)"
    : spec === "@infra-plane/core" || spec.startsWith("@infra-plane/")
      ? " (the gateway never imports app code: share a shape through the contracts, ADR-0127)"
      : "";
const TEST_ONLY_GATEWAY = new Set(["vitest"]);
const gatewayPkg = JSON.parse(readFileSync(join(GATEWAY, "package.json"), "utf8"));
for (const field of [
  "dependencies",
  "devDependencies",
  "peerDependencies",
  "optionalDependencies",
]) {
  for (const name of Object.keys(gatewayPkg[field] ?? {})) {
    if (isConfigDevDependency(field, name)) continue;
    if (field === "devDependencies" && TEST_ONLY_GATEWAY.has(name)) continue;
    if (!isAllowedForGateway(name))
      failures.push(`${GATEWAY}/package.json ${field} declares ${name}${gatewayHint(name)}`);
  }
}
for (const dir of ["src", "test"].map((d) => join(GATEWAY, d))) {
  let files;
  try {
    files = [...walk(dir)];
  } catch {
    continue;
  }
  for (const file of files) {
    const text = readFileSync(file, "utf8");
    for (const m of text.matchAll(IMPORT)) {
      const spec = m[1] ?? m[2] ?? m[3];
      if (spec.startsWith(".")) {
        if (!resolve(dirname(file), spec).startsWith(`${resolve(GATEWAY)}${sep}`))
          failures.push(`${file} imports ${spec}, outside ${GATEWAY}`);
        continue;
      }
      if (spec.startsWith("node:")) continue;
      const bare = spec.startsWith("@")
        ? spec.split("/").slice(0, 2).join("/")
        : spec.split("/")[0];
      const inTest = dir.endsWith("test");
      if (!isAllowedForGateway(bare) && !(inTest && TEST_ONLY_GATEWAY.has(bare)))
        failures.push(`${file} imports ${spec}${gatewayHint(bare)}`);
    }
  }
}

if (failures.length) {
  for (const f of failures) console.error(`boundary violation: ${f}`);
  console.error(
    "check-boundaries: FAILED — the core must not depend on adapters or vendor SDKs (ADR-0005) and may import only the contract package from the workspace; source-hypervisor may use only the core (ADR-0015); the contract package may use only zod (ADR-0021); the UI package may use only the contract package from the workspace (ADR-0020) and never the AI SDK (spec 029); apps/api and apps/mcp may use only the core and the contract package from the workspace, never an adapter, each other, the server, the web app or the UI package (spec 027); packages/gateway may use only the contract package, zod, node: built-ins and its own files, never the core (spec 171, ADR-0127).",
  );
  process.exit(1);
}
console.log("check-boundaries: clean.");
