// Contract suite for ServiceCatalogPort (ADR-0028, spec 046). Every adapter passes it. A case whose
// harness member is omitted is skipped.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  type CatalogEntryInput,
  PortError,
  type PortErrorCode,
  type ServiceCatalogPort,
} from "../../src/index.js";

export interface ServiceCatalogHarness {
  /** A writable, empty catalog. */
  readonly port: ServiceCatalogPort;
  /** A catalog of the same kind that holds one entry named `existing` and cannot be written. */
  readOnly?(): Promise<{ port: ServiceCatalogPort; existing: string }>;
  /** A catalog of the same kind whose store cannot be reached. */
  unreachable?(): ServiceCatalogPort;
  /** Adds an entry to `port` that does not parse; resolves to the id `list` reports for it. */
  seedUnreadable?(): Promise<string>;
  /** Adds two entries to `port` that hold the same name. */
  seedDuplicate?(name: string): Promise<void>;
  cleanup(): Promise<void>;
}

const future = (ms: number) => new Date(Date.now() + ms);
const soon = () => future(5000);

const expectPortError = async (p: Promise<unknown>, code: PortErrorCode): Promise<void> => {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(PortError);
  expect((err as PortError).code).toBe(code);
};

const input = (name: string, over: Partial<CatalogEntryInput> = {}): CatalogEntryInput => ({
  name,
  displayName: "Sample service",
  purpose: "Serves the sample pages.",
  placement: { stack: "docker-example-01/sample" },
  docs: [{ title: "Runbook", ref: "https://docs.example.internal/sample" }],
  backup: { expected: "subject", subject: "service:sample" },
  notes: "",
  dependsOn: [],
  ...over,
});

export const serviceCatalogContract = (
  name: string,
  setup: () => Promise<ServiceCatalogHarness>,
): void => {
  describe(`ServiceCatalogPort contract: ${name}`, () => {
    let h: ServiceCatalogHarness;
    beforeAll(async () => {
      h = await setup();
    });
    afterAll(async () => {
      await h.cleanup();
    });

    it("names itself and declares write", () => {
      expect(h.port.name.length).toBeGreaterThan(0);
      expect(h.port.kind.length).toBeGreaterThan(0);
      expect(h.port.capabilities()).toEqual({ write: true });
    });

    it("lists nothing in an empty catalog and gets null for an unknown name", async () => {
      const list = await h.port.list(soon());
      expect(list.entries).toEqual([]);
      expect(list.unreadable).toEqual([]);
      expect(await h.port.get("nothing-here", soon())).toBeNull();
    });

    it("creates an entry at version 1 with the actor and a time", async () => {
      const before = Date.now();
      const e = await h.port.put(input("alpha"), null, "operator:alice", soon());
      expect(e.name).toBe("alpha");
      expect(e.version).toBe(1);
      expect(e.updatedBy).toBe("operator:alice");
      expect(e.updatedAt.getTime()).toBeGreaterThanOrEqual(before - 1000);
      expect(e.purpose).toBe("Serves the sample pages.");
      expect(e.placement).toEqual({ stack: "docker-example-01/sample" });
      expect(e.docs).toEqual([{ title: "Runbook", ref: "https://docs.example.internal/sample" }]);
      expect(e.backup).toEqual({ expected: "subject", subject: "service:sample" });
    });

    it("gets and lists what was put, equal to what put returned", async () => {
      const put = await h.port.put(input("bravo"), null, null, soon());
      expect(put.updatedBy).toBeNull();
      const got = await h.port.get("bravo", soon());
      expect(got).toEqual(put);
      const list = await h.port.list(soon());
      expect(list.entries.map((e) => e.name)).toContain("bravo");
      expect(list.entries.find((e) => e.name === "bravo")).toEqual(put);
    });

    it("refuses to create a name that exists", async () => {
      await h.port.put(input("charlie"), null, null, soon());
      await expectPortError(h.port.put(input("charlie"), null, null, soon()), "Exists");
    });

    it("updates at the expected version and adds one", async () => {
      const v1 = await h.port.put(input("delta"), null, "operator:alice", soon());
      const v2 = await h.port.put(
        input("delta", { purpose: "Changed.", placement: { vmid: 9001 }, backup: null }),
        v1.version,
        "operator:bob",
        soon(),
      );
      expect(v2.version).toBe(2);
      expect(v2.updatedBy).toBe("operator:bob");
      expect(v2.purpose).toBe("Changed.");
      expect(v2.placement).toEqual({ vmid: 9001 });
      expect(v2.backup).toBeNull();
      expect(v2.sourceId).toBe(v1.sourceId);
      expect(await h.port.get("delta", soon())).toEqual(v2);
    });

    it("refuses a stale version with Conflict and leaves the entry unchanged", async () => {
      const v1 = await h.port.put(input("echo"), null, null, soon());
      const v2 = await h.port.put(input("echo", { purpose: "Second." }), v1.version, null, soon());
      await expectPortError(
        h.port.put(input("echo", { purpose: "Third." }), v1.version, null, soon()),
        "Conflict",
      );
      expect(await h.port.get("echo", soon())).toEqual(v2);
    });

    it("refuses an update of an entry that does not exist with NotFound", async () => {
      await expectPortError(h.port.put(input("ghost"), 1, null, soon()), "NotFound");
    });

    it("refuses a name outside the key pattern with Invalid", async () => {
      await expectPortError(h.port.put(input("Not Valid"), null, null, soon()), "Invalid");
      await expectPortError(h.port.put(input(""), null, null, soon()), "Invalid");
    });

    it("keeps awkward text intact: quotes, newlines, code fences, unicode", async () => {
      const awkward =
        'He said "hi"\nline two\n```infra-plane-service\n{}\n```\né中: # not a comment';
      const put = await h.port.put(
        input("foxtrot", { purpose: awkward, notes: awkward, displayName: 'Say "hi"' }),
        null,
        null,
        soon(),
      );
      const got = await h.port.get("foxtrot", soon());
      expect(got?.purpose).toBe(awkward);
      expect(got?.notes).toBe(awkward);
      expect(got?.displayName).toBe('Say "hi"');
      expect(got).toEqual(put);
    });

    it("round-trips every placement and backup form", async () => {
      const forms: [string, Partial<CatalogEntryInput>][] = [
        ["golf", { placement: { host: "docker-example-02" } }],
        [
          "hotel",
          { placement: null, backup: { expected: "none", reason: "Rebuilt from source." } },
        ],
        ["india", { displayName: null, docs: [] }],
        [
          "kilo",
          {
            dependsOn: [
              { service: "alpha", label: "reads" },
              { service: "not-in-catalog-yet", label: "routes to" },
            ],
          },
        ],
      ];
      for (const [n, over] of forms) {
        const put = await h.port.put(input(n, over), null, null, soon());
        const got = await h.port.get(n, soon());
        expect(got).toEqual(put);
        expect(got?.placement).toEqual("placement" in over ? over.placement : input(n).placement);
      }
    });

    it("round-trips dependsOn (spec 055) and reads an entry without it as empty", async () => {
      const links = [
        { service: "alpha", label: "reads" },
        { service: "bravo", label: 'calls "v2"\nline' },
      ];
      const put = await h.port.put(input("lima", { dependsOn: links }), null, null, soon());
      expect(put.dependsOn).toEqual(links);
      expect((await h.port.get("lima", soon()))?.dependsOn).toEqual(links);
      const plain = await h.port.put(input("mike"), null, null, soon());
      expect(plain.dependsOn).toEqual([]);
      const v2 = await h.port.put(input("lima", { dependsOn: [] }), put.version, null, soon());
      expect(v2.dependsOn).toEqual([]);
      await expectPortError(
        h.port.put(
          input("november", { dependsOn: [{ service: "alpha", label: "" }] }),
          null,
          null,
          soon(),
        ),
        "Invalid",
      );
    });

    it("throws Unreachable for a deadline already past", async () => {
      await expectPortError(h.port.list(future(-1)), "Unreachable");
      await expectPortError(h.port.get("alpha", future(-1)), "Unreachable");
      await expectPortError(h.port.put(input("juliet"), null, null, future(-1)), "Unreachable");
    });

    it("lists an entry that does not parse as unreadable, with its id, and keeps the rest", async () => {
      if (!h.seedUnreadable) return;
      const id = await h.seedUnreadable();
      const list = await h.port.list(soon());
      const bad = list.unreadable.find((u) => u.sourceId === id);
      expect(bad).toBeDefined();
      expect(bad?.reason.length).toBeGreaterThan(0);
      expect(list.entries.map((e) => e.name)).toContain("alpha");
    });

    it("reports two entries with one name as unreadable and shows neither", async () => {
      if (!h.seedDuplicate) return;
      await h.seedDuplicate("twin");
      const list = await h.port.list(soon());
      expect(list.entries.map((e) => e.name)).not.toContain("twin");
      expect(list.unreadable.length).toBeGreaterThanOrEqual(2);
      expect(await h.port.get("twin", soon())).toBeNull();
    });

    it("is read-only when the adapter cannot write: reads work, put is Unsupported", async () => {
      if (!h.readOnly) return;
      const { port, existing } = await h.readOnly();
      expect(port.capabilities()).toEqual({ write: false });
      expect((await port.get(existing, soon()))?.name).toBe(existing);
      expect((await port.list(soon())).entries.map((e) => e.name)).toContain(existing);
      await expectPortError(port.put(input("kilo"), null, null, soon()), "Unsupported");
    });

    it("throws Unreachable when the store cannot be reached", async () => {
      if (!h.unreachable) return;
      const dead = h.unreachable();
      await expectPortError(dead.list(soon()), "Unreachable");
      await expectPortError(dead.get("alpha", soon()), "Unreachable");
    });
  });
};
