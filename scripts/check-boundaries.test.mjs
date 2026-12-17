#!/usr/bin/env node

// check-boundaries.test.mjs — self-test for the gateway import rule (spec 171 D9, ADR-0127).
// Runs check-boundaries.mjs against throwaway gateway packages: the rule must fail on a forbidden
// import or dependency and pass on a clean one. The real tree is checked by `pnpm boundaries`.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

/** Builds a gateway-shaped package in a temp dir and runs the boundary check aimed at it. */
const check = (files, pkg = {}) => {
  const dir = mkdtempSync(join(tmpdir(), "boundaries-"));
  try {
    writeFileSync(
      join(dir, "package.json"),
      JSON.stringify({
        name: "@infra-plane/gateway",
        dependencies: { "@infra-plane/contracts": "workspace:*" },
        devDependencies: { "@infra-plane/config": "workspace:*" },
        ...pkg,
      }),
    );
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), text);
    }
    const res = spawnSync(process.execPath, ["scripts/check-boundaries.mjs"], {
      cwd: root,
      env: { ...process.env, CHECK_BOUNDARIES_GATEWAY_DIR: dir },
      encoding: "utf8",
    });
    return { status: res.status, out: `${res.stdout}${res.stderr}` };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

test("passes on a package that imports only contracts, zod, node: and its own files", () => {
  const r = check({
    "src/index.ts":
      'import { createHash } from "node:crypto";\nimport { z } from "zod";\nimport type { Actor } from "@infra-plane/contracts";\nexport * from "./relay.js";\n',
    "src/relay.ts": "export const x = 1;\n",
    "test/relay.test.ts": 'import { it } from "vitest";\nimport { x } from "../src/relay.js";\n',
  });
  assert.equal(r.status, 0, r.out);
});

test("fails on a source file that imports the core", () => {
  const r = check({ "src/relay.ts": 'import { createAuditService } from "@infra-plane/core";\n' });
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /relay\.ts imports @infra-plane\/core/);
  assert.match(r.out, /never imports app code/);
});

test("fails on a test file that imports the core", () => {
  const r = check({
    "test/relay.test.ts": 'import { makeHarness } from "@infra-plane/core/test/support";\n',
  });
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /relay\.test\.ts imports @infra-plane\/core\/test\/support/);
});

test("fails on a dynamic import and on an export-from of the core", () => {
  const dynamic = check({ "src/a.ts": 'export const load = () => import("@infra-plane/core");\n' });
  assert.equal(dynamic.status, 1, dynamic.out);
  const reexport = check({ "src/b.ts": 'export * from "@infra-plane/core";\n' });
  assert.equal(reexport.status, 1, reexport.out);
});

test("fails on an adapter, a vendor library, the MCP SDK and a bare node built-in", () => {
  for (const spec of [
    "@infra-plane/store-postgres",
    "hono",
    "@modelcontextprotocol/client",
    "crypto",
  ]) {
    const r = check({ "src/x.ts": `import x from "${spec}";\n` });
    assert.equal(r.status, 1, `${spec}: ${r.out}`);
  }
});

test("fails on a declared dependency on the core", () => {
  const r = check(
    { "src/x.ts": "export const x = 1;\n" },
    {
      dependencies: { "@infra-plane/contracts": "workspace:*", "@infra-plane/core": "workspace:*" },
    },
  );
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /package\.json dependencies declares @infra-plane\/core/);
});

test("fails on a relative import that leaves the package", () => {
  const r = check({ "src/x.ts": 'import { y } from "../../core/src/y.js";\n' });
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /outside/);
});
