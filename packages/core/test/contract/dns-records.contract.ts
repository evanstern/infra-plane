// Contract suite for DnsRecordsPort (ADR-0062, spec 074). Every adapter passes it: it describes
// itself, lists every record on the server (managed or not), adds, changes and removes the records
// it is handed, never changes or removes a record outside its managed set unless it is adopted,
// refuses a change whose previous value no longer matches, and honours a deadline already past.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type DnsChange, type DnsRecordsPort, isNetworkError } from "../../src/index.js";

export interface DnsRecordsHarness {
  readonly port: DnsRecordsPort;
  readonly expected: { readonly id: string; readonly adapter: string };
  /**
   * The server holds `unmanaged` (not in the adapter's managed set) and `managed` (in it) before
   * the suite runs; every other name is free. Names are in the example.internal zone.
   */
  readonly seed: {
    readonly unmanaged: { readonly name: string; readonly type: "A"; readonly value: string };
    readonly managed: { readonly name: string; readonly type: "A"; readonly value: string };
  };
  cleanup(): Promise<void>;
}

const future = (ms: number) => new Date(Date.now() + ms);
const add = (name: string, value: string, type: "A" | "AAAA" | "CNAME" = "A"): DnsChange => ({
  op: "add",
  name,
  type,
  value,
  previous: null,
  adopt: false,
});

export const dnsRecordsContract = (name: string, setup: () => Promise<DnsRecordsHarness>): void => {
  describe(`DnsRecordsPort contract: ${name}`, () => {
    let h: DnsRecordsHarness;
    beforeAll(async () => {
      h = await setup();
    });
    afterAll(async () => {
      await h.cleanup();
    });

    const find = async (n: string, type: string) =>
      (await h.port.listLive(future(30_000))).find((r) => r.name === n && r.type === type);

    it("describes itself", () => {
      expect(h.port.describe()).toMatchObject(h.expected);
    });

    it("lists every record, managed or not, sorted", async () => {
      const all = await h.port.listLive(future(30_000));
      expect(all.find((r) => r.name === h.seed.unmanaged.name)).toMatchObject(h.seed.unmanaged);
      expect(all.find((r) => r.name === h.seed.managed.name)).toMatchObject(h.seed.managed);
      const keys = all.map((r) => `${r.name} ${r.type}`);
      expect(keys).toEqual([...keys].sort());
    });

    it("adds an A, an AAAA and a CNAME record, then changes and removes them", async () => {
      const added = await h.port.apply(
        [
          add("a1.example.internal", "192.0.2.21"),
          add("a2.example.internal", "2001:db8::21", "AAAA"),
          add("c1.example.internal", "a1.example.internal", "CNAME"),
        ],
        future(30_000),
      );
      expect(added.map((r) => r.ok)).toEqual([true, true, true]);
      expect((await find("a2.example.internal", "AAAA"))?.value).toBe("2001:db8::21");
      expect((await find("c1.example.internal", "CNAME"))?.value).toBe("a1.example.internal");

      const changed = await h.port.apply(
        [
          {
            op: "change",
            name: "a1.example.internal",
            type: "A",
            value: "192.0.2.22",
            previous: "192.0.2.21",
            adopt: false,
          },
        ],
        future(30_000),
      );
      expect(changed[0]).toMatchObject({ ok: true, op: "change" });
      expect((await find("a1.example.internal", "A"))?.value).toBe("192.0.2.22");

      const removed = await h.port.apply(
        [
          {
            op: "remove",
            name: "a1.example.internal",
            type: "A",
            value: null,
            previous: "192.0.2.22",
            adopt: false,
          },
        ],
        future(30_000),
      );
      expect(removed[0]?.ok).toBe(true);
      expect(await find("a1.example.internal", "A")).toBeUndefined();
    });

    it("refuses an add over an existing record, and a change whose previous value is stale", async () => {
      const r = await h.port.apply(
        [
          add(h.seed.managed.name, "192.0.2.50"),
          {
            op: "change",
            name: h.seed.managed.name,
            type: "A",
            value: "192.0.2.51",
            previous: "198.51.100.1",
            adopt: false,
          },
        ],
        future(30_000),
      );
      expect(r.map((x) => [x.ok, x.errorWord])).toEqual([
        [false, "conflict"],
        [false, "conflict"],
      ]);
      expect((await find(h.seed.managed.name, "A"))?.value).toBe(h.seed.managed.value);
    });

    it("never changes or removes a record outside its managed set, unless the change adopts it", async () => {
      const u = h.seed.unmanaged;
      const refused = await h.port.apply(
        [
          {
            op: "change",
            name: u.name,
            type: "A",
            value: "192.0.2.60",
            previous: u.value,
            adopt: false,
          },
          { op: "remove", name: u.name, type: "A", value: null, previous: u.value, adopt: false },
        ],
        future(30_000),
      );
      expect(refused.map((x) => [x.ok, x.errorWord])).toEqual([
        [false, "conflict"],
        [false, "conflict"],
      ]);
      expect((await find(u.name, "A"))?.value).toBe(u.value);
      const adopted = await h.port.apply(
        [
          {
            op: "change",
            name: u.name,
            type: "A",
            value: "192.0.2.61",
            previous: u.value,
            adopt: true,
          },
        ],
        future(30_000),
      );
      expect(adopted[0]?.ok).toBe(true);
      expect((await find(u.name, "A"))?.value).toBe("192.0.2.61");
    });

    it("throws timeout for a deadline already past", async () => {
      const err = await h.port.listLive(new Date(Date.now() - 1000)).then(
        () => null,
        (e: unknown) => e,
      );
      expect(isNetworkError(err, "timeout")).toBe(true);
      const err2 = await h.port
        .apply([add("late.example.internal", "192.0.2.70")], new Date(Date.now() - 1000))
        .then(
          () => null,
          (e: unknown) => e,
        );
      expect(isNetworkError(err2, "timeout")).toBe(true);
    });
  });
};
