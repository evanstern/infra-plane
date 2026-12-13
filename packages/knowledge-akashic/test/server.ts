// An in-process MCP server that behaves like Akashic's knowledge and resource tools, with the
// shapes read from Akashic's own source (internal/mcpserver/tools_knowledge.go and
// tools_resources.go): headers from get_knowledge_by_tag, a full entry from get_knowledge,
// `{ id }` from add_knowledge, `{ deleted, id }` from delete_knowledge, `{ entry }` from update_knowledge, `{ resources }` from
// list_resources. Never a real Akashic.
import { InMemoryTransport, type Transport } from "@modelcontextprotocol/client";
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

export interface FakeEntry {
  id: string;
  title: string;
  body: string;
  category: string;
  scope: string;
  tags: string[];
  importance: number;
  created_at: string;
  updated_at: string;
  relations: { predicate: string; object_kind: string; object_ref: string }[];
}

export interface FakeResource {
  id: string;
  kind: string;
  ref: string;
  scope: string;
  title: string;
}

export interface FakeAkashic {
  transport(): Transport;
  readonly entries: Map<string, FakeEntry>;
  readonly calls: { tool: string; args: Record<string, unknown> }[];
  resources: FakeResource[];
  /** Answers get_knowledge_by_tag with `{ entries: null }` when nothing matches, as the real Akashic does. */
  nullWhenEmpty: boolean;
  /** Adds an entry as an operator would in Akashic itself; returns its id. */
  seed(e: { title: string; body: string; tags: string[]; category?: string }): string;
  /** Makes the next call of `tool` answer with an error result. */
  failNext(tool: string, message: string): void;
  close(): Promise<void>;
}

const text = (v: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(v) }] });
const failure = (message: string) => ({
  isError: true,
  content: [{ type: "text" as const, text: message }],
});

export const startFakeAkashic = (): FakeAkashic => {
  const entries = new Map<string, FakeEntry>();
  const calls: FakeAkashic["calls"] = [];
  const failures = new Map<string, string>();
  let n = 0;
  let tick = 0;
  const stamp = () => new Date(Date.UTC(2026, 0, 1, 0, 0, ++tick)).toISOString();
  const servers: McpServer[] = [];

  const fake: FakeAkashic = {
    entries,
    calls,
    resources: [],
    nullWhenEmpty: false,
    seed(e) {
      const id = `22222222-0000-4000-8000-${String(++n).padStart(12, "0")}`;
      const at = stamp();
      entries.set(id, {
        id,
        title: e.title,
        body: e.body,
        category: e.category ?? "notes",
        scope: "global",
        tags: e.tags,
        importance: 0.5,
        created_at: at,
        updated_at: at,
        relations: [],
      });
      return id;
    },
    failNext(tool, message) {
      failures.set(tool, message);
    },
    transport() {
      const server = new McpServer({ name: "akashic-fake", version: "0.0.0" });
      const enter = (tool: string, args: Record<string, unknown>) => {
        calls.push({ tool, args });
        const f = failures.get(tool);
        if (f === undefined) return null;
        failures.delete(tool);
        return failure(f);
      };
      server.registerTool(
        "get_knowledge_by_tag",
        { inputSchema: z.object({ tag: z.string() }) },
        async (args) => {
          const f = enter("get_knowledge_by_tag", args);
          if (f) return f;
          const hs = [...entries.values()]
            .filter((e) => e.tags.includes(args.tag))
            .map((e) => ({
              id: e.id,
              title: e.title,
              category: e.category,
              scope: e.scope,
              tags: e.tags,
            }));
          return text({ entries: hs.length === 0 && fake.nullWhenEmpty ? null : hs });
        },
      );
      server.registerTool(
        "get_knowledge",
        { inputSchema: z.object({ id: z.string() }) },
        async (args) => {
          const f = enter("get_knowledge", args);
          if (f) return f;
          const e = entries.get(args.id);
          return e ? text(e) : failure(`knowledge "${args.id}" not found`);
        },
      );
      server.registerTool(
        "add_knowledge",
        {
          inputSchema: z.object({
            title: z.string(),
            body: z.string(),
            category: z.string(),
            tags: z.array(z.string()).optional(),
            scope: z.string().optional(),
            relations: z
              .array(
                z.object({
                  predicate: z.string(),
                  object_kind: z.string(),
                  object_ref: z.string(),
                }),
              )
              .optional(),
          }),
        },
        async (args) => {
          const f = enter("add_knowledge", args);
          if (f) return f;
          const id = fake.seed({
            title: args.title,
            body: args.body,
            tags: args.tags ?? [],
            category: args.category,
          });
          const e = entries.get(id);
          if (e) {
            e.scope = args.scope ?? "global";
            e.relations = args.relations ?? [];
          }
          return text({ id, embedding_status: "queued" });
        },
      );
      server.registerTool(
        "update_knowledge",
        {
          inputSchema: z.object({
            id: z.string(),
            title: z.string().optional(),
            body: z.string().optional(),
            tags: z.array(z.string()).optional(),
            relations: z
              .array(
                z.object({
                  predicate: z.string(),
                  object_kind: z.string(),
                  object_ref: z.string(),
                }),
              )
              .optional(),
          }),
        },
        async (args) => {
          const f = enter("update_knowledge", args);
          if (f) return f;
          const e = entries.get(args.id);
          if (!e) return failure(`knowledge "${args.id}" not found`);
          if (args.title !== undefined) e.title = args.title;
          if (args.body !== undefined) e.body = args.body;
          if (args.tags !== undefined) e.tags = args.tags;
          if (args.relations !== undefined) e.relations = args.relations;
          e.updated_at = stamp();
          return text({ entry: e, embedding_status: "queued" });
        },
      );
      server.registerTool(
        "delete_knowledge",
        { inputSchema: z.object({ id: z.string() }) },
        async (args) => {
          const f = enter("delete_knowledge", args);
          if (f) return f;
          if (!entries.delete(args.id)) return failure(`knowledge "${args.id}" not found`);
          return text({ deleted: true, id: args.id });
        },
      );
      server.registerTool(
        "list_resources",
        {
          inputSchema: z.object({
            kind: z.string().optional(),
            scope: z.string().optional(),
            limit: z.number().optional(),
          }),
        },
        async (args) => {
          const f = enter("list_resources", args);
          if (f) return f;
          const out = fake.resources.filter((r) => !args.kind || r.kind === args.kind);
          return text({ resources: out.slice(0, args.limit ?? out.length) });
        },
      );
      const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
      void server.connect(serverSide as never);
      servers.push(server);
      return clientSide;
    },
    async close() {
      await Promise.all(servers.map((s) => s.close().catch(() => undefined)));
    },
  };
  return fake;
};
