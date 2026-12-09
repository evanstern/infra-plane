// An in-process MCP server that replays recorded (synthetic) Akashic responses.
import { readdirSync, readFileSync } from "node:fs";
import { InMemoryTransport, type Transport } from "@modelcontextprotocol/client";
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

const dir = new URL("./fixtures/", import.meta.url);
const read = (name: string): unknown => JSON.parse(readFileSync(new URL(name, dir), "utf8"));
const text = (v: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(v) }] });

export interface Replay {
  /** A fresh client-side transport connected to the replay server. */
  transport(): Transport;
  setSlow(slow: boolean): void;
  /** Overrides the version of an entry, as a re-index would. */
  reindex(id: string, patch: Record<string, unknown>): void;
  readonly calls: { tool: string; args: unknown }[];
  close(): Promise<void>;
}

export const startReplay = async (): Promise<Replay> => {
  const entries = new Map<string, Record<string, unknown>>();
  for (const f of readdirSync(new URL("entries/", dir))) {
    const e = read(`entries/${f}`) as Record<string, unknown>;
    entries.set(e.id as string, e);
  }
  const search = read("search-backup.json") as { matches: { id: string }[] };
  const repos = read("list-repos.json");
  const calls: Replay["calls"] = [];
  let slow = false;
  const stall = () => new Promise<void>((r) => setTimeout(r, 60_000).unref());

  const servers: McpServer[] = [];
  return {
    calls,
    setSlow: (s) => {
      slow = s;
    },
    reindex: (id, patch) => {
      const e = entries.get(id);
      if (e)
        Object.assign(e, patch, {
          attributes: { ...(e.attributes as object), ...(patch.attributes as object) },
        });
    },
    transport() {
      const server = new McpServer({ name: "akashic-replay", version: "0.0.0" });
      server.registerTool(
        "search_knowledge",
        {
          inputSchema: z.object({
            query: z.string(),
            source: z.string().optional(),
            top_k: z.number().optional(),
          }),
        },
        async (args) => {
          calls.push({ tool: "search_knowledge", args });
          if (slow) await stall();
          const q = args.query.toLowerCase();
          return text(q.includes("backup") ? search : { matches: [] });
        },
      );
      server.registerTool(
        "get_knowledge",
        { inputSchema: z.object({ id: z.string() }) },
        async (args) => {
          calls.push({ tool: "get_knowledge", args });
          if (slow) await stall();
          const e = entries.get(args.id);
          if (!e) {
            return {
              isError: true,
              content: [{ type: "text" as const, text: `knowledge "${args.id}" not found` }],
            };
          }
          return text(e);
        },
      );
      server.registerTool("list_repos", { inputSchema: z.object({}) }, async () => {
        calls.push({ tool: "list_repos", args: {} });
        return text(repos);
      });
      const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
      void server.connect(serverSide as never);
      servers.push(server);
      return clientSide;
    },
    async close() {
      await Promise.all(servers.map((s) => s.close().catch(() => undefined)));
    },
  };
};
