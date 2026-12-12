import { PortError } from "@infra-plane/core";
import { secretSourceContract } from "@infra-plane/core/test/contract";
import { describe, expect, it } from "vitest";
import { createFakeSecretSource, demoSecretSource } from "../src/index.js";

const PW = "fixture-not-a-secret-1";

const build = () =>
  createFakeSecretSource({
    id: "secrets-example",
    secrets: [
      {
        name: "db-password",
        folder: "shop",
        createdAt: "2026-01-01T00:00:00.000Z",
        revisedAt: "2026-06-01T00:00:00.000Z",
      },
      { name: "api-token", folder: null },
    ],
    references: [
      { host: "docker-example-01", stack: "shop", unit: "web", name: "DB_PASSWORD", via: "env" },
      {
        host: "docker-example-01",
        stack: "shop",
        unit: null,
        name: "API_KEY",
        via: "env",
        inlineValue: true,
      },
    ],
  });

secretSourceContract("secrets-fake", async () => ({
  source: build(),
  fixtures: {
    secret: { name: "db-password", folder: "shop" },
    reference: { stack: "shop", name: "API_KEY", inline: true },
  },
  neverContains: [PW],
  unreachable: () => {
    const s = build();
    s.setUnreachable(true);
    return s;
  },
  forbidden: () => {
    const s = build();
    s.setForbidden(true);
    return s;
  },
  async cleanup() {},
}));

describe("secrets-fake", () => {
  it("describes both roles", () => {
    expect(build().describe()).toEqual({
      id: "secrets-example",
      kind: "fake",
      roles: ["references", "manager"],
    });
  });

  it("reflects changes made out of band", async () => {
    const s = build();
    s.setSecrets([{ name: "new", folder: null }]);
    const l = await s.list(new Date(Date.now() + 1000));
    expect(l.secrets.map((x) => x.name)).toEqual(["new"]);
    s.setUnreachable(true);
    await expect(s.list(new Date(Date.now() + 1000))).rejects.toBeInstanceOf(PortError);
  });

  it("the demo covers every state's inputs and one inline value", async () => {
    const now = new Date("2026-12-12T00:00:00.000Z");
    const l = await demoSecretSource({ now: () => now }).list(new Date(Date.now() + 5000));
    expect(l.references.filter((r) => r.inlineValue)).toHaveLength(1);
    expect(l.references.some((r) => r.stack === "shop")).toBe(true);
    const ages = l.secrets.map((s) =>
      Math.round((now.getTime() - Date.parse(s.revisedAt ?? "")) / 86_400_000),
    );
    expect(ages.some((a) => a >= 200)).toBe(true);
    expect(ages.some((a) => a <= 30)).toBe(true);
    expect(
      l.references.some(
        (r) =>
          !l.secrets.some((s) => s.name.toLowerCase().replace(/-/g, "_") === r.name.toLowerCase()),
      ),
    ).toBe(true);
  });
});
