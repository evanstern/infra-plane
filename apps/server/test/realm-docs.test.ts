// The realm manifest's documents stay in step with the contracts (spec 125 D2, D3, D6): the secret
// table covers every variable docs/deploy.md calls a secret, docs/realm.schema.json is the schema
// generated from the zod manifest, and docs/adopting.md lists every section. These read files, so
// they live here: the contracts package may use only zod (ADR-0021).
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isRealmSecretVariable, REALM_SECTIONS, realmManifestSchema } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { z } from "zod";

const docs = resolve(dirname(fileURLToPath(import.meta.url)), "../../../docs");
const doc = (name: string): string => readFileSync(resolve(docs, name), "utf8");

describe("realm secret table", () => {
  it("covers every variable docs/deploy.md calls a secret, and its _FILE form", () => {
    const rows = doc("deploy.md")
      .split("\n")
      .filter((l) => l.startsWith("| `IP_"));
    const secrets = rows.filter((l) => /\bSecret[.;]/.test(l));
    expect(secrets.length).toBeGreaterThanOrEqual(8);
    for (const row of secrets) {
      const first = row.split("|")[1] ?? "";
      for (const name of first.match(/IP_[A-Z0-9_]+/g) ?? []) {
        expect(isRealmSecretVariable(name), name).toBe(true);
        expect(isRealmSecretVariable(`${name.replace(/_FILE$/, "")}_FILE`), name).toBe(true);
      }
    }
  });
});

describe("docs/realm.schema.json", () => {
  const file = resolve(docs, "realm.schema.json");
  const generated = z.toJSONSchema(realmManifestSchema, { io: "input", target: "draft-2020-12" });

  it("matches the schema generated from the zod manifest (UPDATE_REALM_SCHEMA=1 rewrites it)", () => {
    if (process.env.UPDATE_REALM_SCHEMA === "1") {
      writeFileSync(file, `${JSON.stringify(generated, null, 2)}\n`);
    }
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual(JSON.parse(JSON.stringify(generated)));
  });
});

describe("docs/adopting.md", () => {
  const adopting = doc("adopting.md");
  it("lists every section with its variable and docs page", () => {
    for (const s of REALM_SECTIONS) {
      const row = new RegExp(`\\|\\s*\`${s.section}\`\\s*\\|\\s*\`${s.variable}\``);
      expect(adopting, s.section).toMatch(row);
      expect(adopting, s.doc).toContain(`\`${s.doc}\``);
    }
  });
});
