// Spec 056 T005: the `catalog` desired-state adapter reads declared placement from the service
// catalog. It holds no units, so the drift service compares stacks only.
import { describe, expect, it } from "vitest";
import {
  type CatalogEntry,
  type CatalogSnapshot,
  createCatalogDesiredState,
  PortError,
  type UnreadableCatalogEntry,
} from "../src/index.js";
import { desiredStateContract } from "./contract/index.js";

const NOW = new Date("2026-12-12T12:00:00.000Z");
const entry = (name: string, placement: CatalogEntry["placement"]): CatalogEntry => ({
  name,
  displayName: null,
  purpose: "p",
  placement,
  docs: [],
  backup: null,
  notes: "",
  version: 1,
  updatedAt: NOW,
  updatedBy: null,
  sourceId: null,
});

const snapshot = (
  entries: CatalogEntry[],
  extra: Partial<CatalogSnapshot> = {},
): CatalogSnapshot => ({
  entries,
  unreadable: [],
  readAt: NOW,
  unreachable: null,
  ...extra,
});

const source = (s: CatalogSnapshot | null) =>
  createCatalogDesiredState({
    id: "catalog",
    catalog: () => (s === null ? undefined : { list: async () => s }),
  });

desiredStateContract("catalog desired-state", async () => {
  const entries = [
    entry("shop", { stack: "docker-example-01/shop" }),
    entry("shop-admin", { stack: "docker-example-01/shop" }),
    entry("metrics", { stack: "docker-example-02/metrics" }),
    entry("vm-bound", { vmid: 9001 }),
    entry("host-bound", { host: "docker-example-01" }),
    entry("loose", null),
    entry("malformed", { stack: "no-slash" }),
  ];
  return {
    port: source(snapshot(entries)),
    expected: {
      id: "catalog",
      adapter: "catalog",
      role: "declared",
      units: false,
      stacks: [
        { host: "docker-example-01", stack: "shop" },
        { host: "docker-example-02", stack: "metrics" },
      ],
    },
    async unreadable() {
      const unreadable: UnreadableCatalogEntry[] = [
        { sourceId: "akashic-entry-7", reason: "the entry does not parse" },
      ];
      return {
        port: source(snapshot(entries, { unreadable })),
        file: "akashic-entry-7",
        stack: null,
      };
    },
    unreachable: () => source(null),
    async cleanup() {},
  };
});

describe("catalog desired-state", () => {
  it("serves the last good read of a catalog that is unreachable now, and throws when it never had one", async () => {
    const stale = snapshot([entry("shop", { stack: "h/s" })], { unreachable: "timeout" });
    expect((await source(stale).list()).stacks).toHaveLength(1);
    const never = snapshot([], { readAt: null, unreachable: "timeout" });
    const err = await source(never)
      .list()
      .then(
        () => null,
        (e: unknown) => e,
      );
    expect(err).toBeInstanceOf(PortError);
    expect((err as PortError).code).toBe("Unreachable");
  });

  it("names the file of an issue as the catalog entry's id and carries no host or stack", async () => {
    const { issues } = await source(
      snapshot([], { unreadable: [{ sourceId: "e-1", reason: "bad" }] }),
    ).list();
    expect(issues).toEqual([
      { file: "e-1", message: "the catalog entry does not parse: bad", host: null, stack: null },
    ]);
  });

  it("can be given another id and the on-host role", () => {
    const d = createCatalogDesiredState({
      id: "x",
      role: "on-host",
      catalog: () => undefined,
    }).describe();
    expect(d).toEqual({ id: "x", adapter: "catalog", role: "on-host", units: false });
  });
});
