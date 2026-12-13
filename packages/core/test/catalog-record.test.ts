import { describe, expect, it } from "vitest";
import {
  type CatalogEntry,
  PortError,
  parseCatalogRecord,
  toCatalogRecord,
  validateCatalogInput,
} from "../src/index.js";

const entry: CatalogEntry = {
  name: "shop",
  displayName: "The shop",
  purpose: "Sells things.",
  placement: { stack: "docker-example-01/shop" },
  docs: [{ title: "Runbook", ref: "akashic:abc" }],
  backup: { expected: "none", reason: "Rebuilt from source." },
  notes: "n",
  dependsOn: [{ service: "proxy", label: "routes to" }],
  version: 2,
  updatedAt: new Date("2026-12-11T10:00:00.000Z"),
  updatedBy: "operator:alice",
  sourceId: "id-1",
};

describe("catalog record codec", () => {
  it("round-trips an entry through its record form", () => {
    const rec = toCatalogRecord(entry);
    expect(rec.updatedAt).toBe("2026-12-11T10:00:00.000Z");
    const back = parseCatalogRecord(JSON.parse(JSON.stringify(rec)));
    expect(back).toEqual({ ok: true, entry });
  });

  it("reads a record stored before dependsOn as empty", () => {
    const { dependsOn: _d, ...old } = toCatalogRecord(entry);
    const back = parseCatalogRecord(JSON.parse(JSON.stringify(old)));
    expect(back.ok && back.entry.dependsOn).toEqual([]);
  });

  it("reports why a record does not parse", () => {
    const r = parseCatalogRecord({ name: "Bad Name" });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason.length).toBeGreaterThan(0);
    expect(parseCatalogRecord("text").ok).toBe(false);
    expect(parseCatalogRecord({ ...toCatalogRecord(entry), updatedAt: "not a date" }).ok).toBe(
      false,
    );
  });

  it("validates an input and throws Invalid with a path, never the value", () => {
    const { version: _v, updatedAt: _u, updatedBy: _b, sourceId: _s, ...input } = entry;
    expect(() => validateCatalogInput(input)).not.toThrow();
    for (const bad of [
      { ...input, name: "Bad Name" },
      { ...input, purpose: "x".repeat(501) },
      { ...input, placement: { stack: "nope" } },
    ]) {
      let err: unknown;
      try {
        validateCatalogInput(bad);
      } catch (e) {
        err = e;
      }
      expect(err).toBeInstanceOf(PortError);
      expect((err as PortError).code).toBe("Invalid");
      expect((err as PortError).message).not.toContain("xxxx");
    }
  });
});

describe("the household block (spec 133)", () => {
  it("round-trips through the record form", () => {
    const rec = toCatalogRecord({
      ...entry,
      household: { show: true, name: "The family shop", description: "Orders." },
    });
    expect(rec.household).toEqual({ show: true, name: "The family shop", description: "Orders." });
    const back = parseCatalogRecord(JSON.parse(JSON.stringify(rec)));
    expect(back.ok && back.entry.household).toEqual(rec.household);
  });

  it("leaves it out of a record that has none, and reads an older record as not shown", () => {
    expect("household" in toCatalogRecord(entry)).toBe(false);
    const back = parseCatalogRecord(JSON.parse(JSON.stringify(toCatalogRecord(entry))));
    expect(back.ok && back.entry.household).toBeUndefined();
  });

  it("is refused when it holds a field it does not know", () => {
    expect(() =>
      validateCatalogInput({ ...entry, household: { show: true, host: "h1" } as never }),
    ).toThrow(/household/);
  });
});
