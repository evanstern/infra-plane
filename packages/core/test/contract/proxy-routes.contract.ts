// Contract suite for ProxyRoutesPort (ADR-0062, spec 074). Every adapter passes it: it describes
// itself, renders deterministically, lists what it wrote, adds, changes and removes exactly the
// items it is handed, refuses a change that does not match what is live, never lists or removes an
// item it does not own, and honours a deadline already past.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  type ChangeResult,
  isNetworkError,
  type ProxyRoutesPort,
  type ResolvedRoute,
  type RouteChange,
} from "../../src/index.js";

export interface ProxyRoutesHarness {
  readonly port: ProxyRoutesPort;
  readonly expected: { readonly id: string; readonly adapter: string };
  /** Plants something the adapter does not own; the returned check says it is still untouched. */
  plantForeign(): Promise<() => Promise<boolean>>;
  cleanup(): Promise<void>;
}

const future = (ms: number) => new Date(Date.now() + ms);

const route = (name: string, over: Partial<ResolvedRoute> = {}): ResolvedRoute => ({
  name,
  hosts: [`${name}.example.internal`],
  path: null,
  target: "http://192.0.2.10:8080",
  entryPoints: ["websecure"],
  middlewares: [],
  tls: true,
  ...over,
});

const results = (r: readonly ChangeResult[]) => r.map((x) => `${x.item}:${x.op}:${x.ok}`);

export const proxyRoutesContract = (
  name: string,
  setup: () => Promise<ProxyRoutesHarness>,
): void => {
  describe(`ProxyRoutesPort contract: ${name}`, () => {
    let h: ProxyRoutesHarness;
    beforeAll(async () => {
      h = await setup();
    });
    afterAll(async () => {
      await h.cleanup();
    });

    const live = async () => h.port.listLive(future(30_000));
    const change = (op: RouteChange["op"], r: ResolvedRoute, content?: string): RouteChange => {
      const f = h.port.render([r])[0];
      if (!f) throw new Error("render gave nothing");
      return {
        op,
        name: r.name,
        file: f.file,
        content: op === "remove" ? null : (content ?? f.content),
      };
    };

    it("describes itself", () => {
      expect(h.port.describe()).toMatchObject(h.expected);
    });

    it("renders one item per route, in order, deterministically, naming the hosts", () => {
      const rs = [route("alpha"), route("bravo", { path: "/api", middlewares: ["auth"] })];
      const a = h.port.render(rs);
      const b = h.port.render(rs);
      expect(a).toEqual(b);
      expect(a.map((f) => f.name)).toEqual(["alpha", "bravo"]);
      expect(new Set(a.map((f) => f.file)).size).toBe(2);
      expect(a[0]?.content).toContain("alpha.example.internal");
      expect(a[1]?.content).toContain("/api");
      expect(
        h.port.render([route("alpha", { target: "http://192.0.2.11:80" })])[0]?.content,
      ).not.toBe(a[0]?.content);
    });

    it("lists nothing before anything is written", async () => {
      expect(await live()).toEqual([]);
    });

    it("adds, lists, changes and removes items, and reports each", async () => {
      const intact = await h.plantForeign();
      const alpha = route("alpha");
      const bravo = route("bravo");
      const added = await h.port.apply(
        [change("add", alpha), change("add", bravo)],
        future(30_000),
      );
      expect(results(added)).toEqual(["alpha:add:true", "bravo:add:true"]);
      const l1 = await live();
      expect(l1.map((f) => f.name)).toEqual(["alpha", "bravo"]);
      expect(l1[0]?.content).toBe(h.port.render([alpha])[0]?.content);

      const alpha2 = route("alpha", { target: "http://192.0.2.99:9000" });
      const changed = await h.port.apply([change("change", alpha2)], future(30_000));
      expect(results(changed)).toEqual(["alpha:change:true"]);
      expect((await live())[0]?.content).toBe(h.port.render([alpha2])[0]?.content);

      const removed = await h.port.apply([change("remove", bravo)], future(30_000));
      expect(results(removed)).toEqual(["bravo:remove:true"]);
      expect((await live()).map((f) => f.name)).toEqual(["alpha"]);
      expect(await intact()).toBe(true);
      await h.port.apply([change("remove", alpha)], future(30_000));
      expect(await live()).toEqual([]);
    });

    it("refuses an add over a live item and a change or remove of one that is not live", async () => {
      const alpha = route("alpha");
      await h.port.apply([change("add", alpha)], future(30_000));
      const again = await h.port.apply([change("add", alpha)], future(30_000));
      expect(again[0]).toMatchObject({ ok: false, errorWord: "conflict" });
      const ghost = await h.port.apply(
        [change("change", route("ghost")), change("remove", route("ghost"))],
        future(30_000),
      );
      expect(ghost.map((r) => [r.ok, r.errorWord])).toEqual([
        [false, "conflict"],
        [false, "conflict"],
      ]);
      await h.port.apply([change("remove", alpha)], future(30_000));
    });

    it("tries every item even when one fails", async () => {
      const r = await h.port.apply(
        [change("remove", route("ghost")), change("add", route("charlie"))],
        future(30_000),
      );
      expect(r.map((x) => x.ok)).toEqual([false, true]);
      await h.port.apply([change("remove", route("charlie"))], future(30_000));
    });

    it("throws timeout for a deadline already past", async () => {
      const err = await h.port
        .apply([change("add", route("late"))], new Date(Date.now() - 1000))
        .then(
          () => null,
          (e: unknown) => e,
        );
      expect(isNetworkError(err, "timeout")).toBe(true);
      const err2 = await h.port.listLive(new Date(Date.now() - 1000)).then(
        () => null,
        (e: unknown) => e,
      );
      expect(isNetworkError(err2, "timeout")).toBe(true);
    });
  });
};
