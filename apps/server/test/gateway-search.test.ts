// Spec 178 D2: `gateway__search_tools` on every endpoint when search is on; Cedar filters first,
// then the adapter ranks; the audit row holds the query's length, never its text.
import {
  createFakeSearch,
  createLexicalSearch,
  type GatewayPolicyPort,
  type ToolSearchProvider,
} from "@infra-plane/gateway";
import { describe, expect, it } from "vitest";
import { errOf, rpc, setup178, toolNames } from "./gateway-178-support.js";

interface SearchResults {
  results: { name: string; description: string; score: number; inputSchema: unknown }[];
}
const resultsOf = (body: unknown): SearchResults["results"] =>
  (body as { result: { structuredContent: SearchResults } }).result.structuredContent.results;

const search = (query: unknown, extra: Record<string, unknown> = {}) =>
  rpc(9, "tools/call", { name: "gateway__search_tools", arguments: { query, ...extra } });

const denyTool = (tool: string): GatewayPolicyPort => ({
  decide: async (_a, _act, ctx) =>
    ctx.tool === tool
      ? { allowed: false, policyIds: ["p1"], reason: "no", enforcing: true }
      : { allowed: true, policyIds: [], reason: null, enforcing: true },
});

describe("tool search on an upstream endpoint", () => {
  it("is off by default: no search tool is listed and the name is an ordinary unknown tool", async () => {
    const t = await setup178();
    expect(toolNames(await t.call(rpc(1, "tools/list")))).toEqual(["echo", "stats"]);
    const r = await t.call(search("echo"));
    expect(errOf(r).data.error.code).toBe("gateway.tool_not_allowed");
  });

  it("lists the search tool when on, and ranks only the tools the caller may call", async () => {
    const t = await setup178({
      gateway: { toolSearch: createLexicalSearch(), policy: denyTool("stats") },
      demo: { policy: "all" },
    });
    expect(toolNames(await t.call(rpc(1, "tools/list")))).toContain("gateway__search_tools");
    const r = await t.call(search("stats echo restart"));
    const names = resultsOf(r.body).map((x) => x.name);
    expect(names).toContain("echo");
    expect(names).toContain("restart_thing");
    expect(names).not.toContain("stats"); // Cedar denied it
    expect(resultsOf(r.body)[0]).toMatchObject({ inputSchema: { type: "object" } });
    expect(typeof resultsOf(r.body)[0]?.score).toBe("number");
  });

  it("limits to 1..10 and refuses a bad query or limit", async () => {
    const t = await setup178({
      gateway: { toolSearch: createLexicalSearch() },
      demo: { policy: "all" },
    });
    expect(resultsOf((await t.call(search("tool", { limit: 1 }))).body)).toHaveLength(1);
    for (const bad of [{ limit: 0 }, { limit: 11 }, { limit: 1.5 }]) {
      const r = await t.call(search("tool", bad));
      expect(errOf(r).code, JSON.stringify(bad)).toBe(-32602);
    }
    expect(errOf(await t.call(search(""))).code).toBe(-32602);
    expect(errOf(await t.call(search(42))).code).toBe(-32602);
    expect(errOf(await t.call(search("x".repeat(501)))).code).toBe(-32602);
  });

  it("audits the adapter and the query length, never the query", async () => {
    const t = await setup178({ gateway: { toolSearch: createLexicalSearch() } });
    await t.call(search("super-secret-needle echo"));
    const entries = await t.entries();
    const e = entries.at(-1);
    expect(e?.target).toMatchObject({ searchAdapter: "lexical", searchQueryLength: 24 });
    expect(JSON.stringify(entries)).not.toContain("super-secret-needle");
    expect(e?.outcome).toBe("succeeded");
  });
});

describe("tool search on a bundle endpoint", () => {
  const bundles = [
    { name: "triage", tools: ["ext.demo.echo", "ext.wiki.get_*"] },
    { name: "find", tools: ["ext.demo.*", "ext.wiki.*"], searchOnly: true },
  ];
  const provider: ToolSearchProvider = createLexicalSearch();

  it("searches only the bundle's tools, by qualified name", async () => {
    const t = await setup178({ bundles, gateway: { toolSearch: provider } });
    const list = await t.call(rpc(1, "tools/list"), { bundle: "triage" });
    expect(toolNames(list)).toEqual(["demo__echo", "wiki__get_page", "gateway__search_tools"]);
    const r = await t.call(search("page wiki echo"), { bundle: "triage" });
    expect(
      resultsOf(r.body)
        .map((x) => x.name)
        .sort(),
    ).toEqual(["demo__echo", "wiki__get_page"]);
  });

  it("a searchOnly bundle lists just the search tool, and tools are still called by name", async () => {
    const t = await setup178({ bundles, gateway: { toolSearch: createFakeSearch() } });
    const list = await t.call(rpc(1, "tools/list"), { bundle: "find" });
    expect(toolNames(list)).toEqual(["gateway__search_tools"]);
    const found = await t.call(search("page"), { bundle: "find" });
    expect(resultsOf(found.body).map((x) => x.name)).toEqual(["wiki__get_page"]);
    const call = await t.call(rpc(3, "tools/call", { name: "wiki__get_page", arguments: {} }), {
      bundle: "find",
    });
    expect(call.body).toMatchObject({ result: { content: [{ text: "ok" }] } });
  });

  it("with search off a searchOnly bundle still lists its tools rather than nothing", async () => {
    const t = await setup178({ bundles });
    const list = await t.call(rpc(1, "tools/list"), { bundle: "find" });
    expect(toolNames(list)).toContain("demo__echo");
    expect(toolNames(list)).not.toContain("gateway__search_tools");
  });
});

describe("search fallback", () => {
  it("audits search.fallback when the adapter fell back", async () => {
    const t = await setup178({
      gateway: {
        toolSearch: {
          adapter: "embeddings",
          create: () => ({
            index: async () => undefined,
            search: async () => ({
              hits: [{ name: "echo", score: 1 }],
              adapter: "lexical",
              fallback: true,
            }),
          }),
        },
      },
    });
    const r = await t.call(search("echo"));
    expect(resultsOf(r.body).map((x) => x.name)).toEqual(["echo"]);
    const entries = await t.entries();
    const fb = entries.find((e) => e.tool === "gateway.search.fallback");
    expect(fb).toMatchObject({ outcome: "allowed" });
    expect(fb?.target).toMatchObject({ searchAdapter: "embeddings" });
    expect(entries.at(-1)?.target).toMatchObject({ searchAdapter: "lexical" });
  });
});
