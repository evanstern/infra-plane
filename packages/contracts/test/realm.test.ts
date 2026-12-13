import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  isRealmSecretVariable,
  REALM_SECRET_VARIABLES,
  REALM_SECTIONS,
  realmKeyToVariableStem,
  realmManifestSchema,
} from "../src/index.js";

const deployDoc = readFileSync(
  resolve(dirname(fileURLToPath(import.meta.url)), "../../../docs/deploy.md"),
  "utf8",
);

describe("realm secret table", () => {
  it("covers every variable docs/deploy.md calls a secret, and its _FILE form", () => {
    const rows = deployDoc.split("\n").filter((l) => l.startsWith("| `IP_"));
    const secrets = rows.filter((l) => /\bSecret[.;]/.test(l));
    expect(secrets.length).toBeGreaterThanOrEqual(8);
    for (const row of secrets) {
      for (const name of row.match(/IP_[A-Z0-9_]+/g)?.filter((n) => !n.startsWith("IP_TEST")) ??
        []) {
        const first = row.split("|")[1]?.includes(name);
        if (!first) continue;
        expect(isRealmSecretVariable(name), name).toBe(true);
        expect(isRealmSecretVariable(`${name.replace(/_FILE$/, "")}_FILE`), name).toBe(true);
      }
    }
  });

  it("lists each explicit secret and refuses secret-shaped names", () => {
    for (const n of REALM_SECRET_VARIABLES) expect(isRealmSecretVariable(n)).toBe(true);
    for (const n of ["IP_X_SECRET", "IP_X_TOKEN_FILE", "IP_X_KEY", "IP_X_PASSWORD"]) {
      expect(isRealmSecretVariable(n), n).toBe(true);
    }
    for (const n of ["IP_PVE_TOKEN_ID", "IP_PVE_CA_FILE", "IP_QA_JUDGE_MAX_TOKENS", "IP_PORT"]) {
      expect(isRealmSecretVariable(n), n).toBe(false);
    }
  });

  it("derives a variable stem from a manifest key", () => {
    expect(realmKeyToVariableStem("mcpUpstreams")).toBe("IP_MCP_UPSTREAMS");
    expect(REALM_SECTIONS.every((s) => realmKeyToVariableStem(s.section) !== "")).toBe(true);
  });
});

describe("realm manifest schema", () => {
  it("accepts a version and settings, and refuses an unknown key", () => {
    expect(realmManifestSchema.safeParse({ version: 1, settings: { IP_PORT: 80 } }).success).toBe(
      true,
    );
    expect(realmManifestSchema.safeParse({ version: 1, nope: 1 }).success).toBe(false);
    expect(realmManifestSchema.safeParse({ version: 2 }).success).toBe(false);
  });
});

describe("docs/realm.schema.json", () => {
  const file = resolve(dirname(fileURLToPath(import.meta.url)), "../../../docs/realm.schema.json");
  const generated = z.toJSONSchema(realmManifestSchema, { io: "input", target: "draft-2020-12" });

  it("matches the schema generated from the zod manifest (UPDATE_REALM_SCHEMA=1 rewrites it)", () => {
    if (process.env.UPDATE_REALM_SCHEMA === "1") {
      writeFileSync(file, `${JSON.stringify(generated, null, 2)}\n`);
    }
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual(JSON.parse(JSON.stringify(generated)));
  });
});
