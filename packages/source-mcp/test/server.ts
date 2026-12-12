// An in-process MCP server with scripted search/fetch replies, for failure and edge cases.
import { InMemoryTransport, type Transport } from "@modelcontextprotocol/client";
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

type Reply = { text: string; isError?: boolean } | "stall";

export interface Scripted {
  transport(): Transport;
  /** What each tool answers next, until changed. */
  reply: { search: Reply; fetch: Reply };
  close(): Promise<void>;
}

export const startScripted = (): Scripted => {
  const reply: Scripted["reply"] = {
    search: { text: JSON.stringify({ results: [] }) },
    fetch: { text: "null" },
  };
  const servers: McpServer[] = [];
  const answer = async (r: Reply) => {
    if (r === "stall") await new Promise<void>((res) => setTimeout(res, 60_000).unref());
    const x = r === "stall" ? { text: "" } : r;
    return {
      ...(x.isError ? { isError: true } : {}),
      content: [{ type: "text" as const, text: x.text }],
    };
  };
  return {
    reply,
    transport() {
      const server = new McpServer({ name: "scripted", version: "0.0.0" });
      server.registerTool("search", { inputSchema: z.object({ query: z.string() }) }, () =>
        answer(reply.search),
      );
      server.registerTool("fetch", { inputSchema: z.object({ id: z.string() }) }, () =>
        answer(reply.fetch),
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
};
