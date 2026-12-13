import { describe, expect, it } from "vitest";
import {
  isRealmSecretVariable,
  REALM_SECRET_VARIABLES,
  REALM_SECTIONS,
  realmKeyToVariableStem,
  realmManifestSchema,
} from "../src/index.js";

describe("realm secret table", () => {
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
