// A fake search/fetch MCP server with a few demo "personal notes" (spec 071, T002). It runs in
// process over a linked in-memory transport, so the demo (IP_FAKE_SOURCE) and tests need no
// network. Placeholder names only. It serves the same tool convention the adapter expects:
//   search(query) -> { results: [{ id, title, url }] }
//   fetch(id)     -> { id, title, text, url, metadata }
import { InMemoryTransport, type Transport } from "@modelcontextprotocol/client";
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

export interface DemoNote {
  readonly id: string;
  readonly title: string;
  readonly text: string;
  readonly updatedAt: string;
  /** A query that shares a word with this list finds the note. */
  readonly hitWords: readonly string[];
}

/** Name the demo wiring gives the fake as a personal source. */
export const DEMO_NOTES_SOURCE_NAME = "notes";

export const DEMO_NOTES: readonly DemoNote[] = [
  {
    id: "note-warmup",
    title: "demo-web warm-up",
    text: "My note: demo-web is slow for about five minutes after a restart. Wait before judging its health. I always check the logs of demo-web first.",
    updatedAt: "2026-03-02T09:00:00.000Z",
    hitWords: ["slow", "warmup", "warm", "judging", "logs"],
  },
  {
    id: "note-window",
    title: "demo-db maintenance window",
    text: "My note: I keep maintenance on demo-db for Sunday evenings, after the nightly backup has finished. Never schedule it earlier in the week.",
    updatedAt: "2026-04-11T18:30:00.000Z",
    hitWords: ["maintenance", "window", "sunday", "evenings", "schedule"],
  },
  {
    id: "note-spare",
    title: "Spare disk for node-b",
    text: "My note: a spare disk for node-b is in the demo closet, labelled with the node name. Swap it in only after the pool shows degraded.",
    updatedAt: "2026-05-20T12:00:00.000Z",
    hitWords: ["spare", "disk", "closet", "swap", "degraded"],
  },
];

const words = (s: string): string[] => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
const json = (v: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(v) }] });
const noteUrl = (id: string) => `https://notes.example.internal/${id}`;

export interface FakeMcpServer {
  /** A fresh client-side transport connected to a new server instance. */
  transport(): Transport;
  /** Every tool call received, in order. */
  readonly calls: { tool: string; args: unknown }[];
  /** Replaces a note's text and update time, as an edit would. */
  edit(id: string, text: string, updatedAt?: string): void;
  /** Makes search and fetch stall, to exercise deadlines. */
  setSlow(slow: boolean): void;
  close(): Promise<void>;
}

export const createFakeMcpServer = (notes: readonly DemoNote[] = DEMO_NOTES): FakeMcpServer => {
  const store = new Map(notes.map((n) => [n.id, { ...n }]));
  const calls: FakeMcpServer["calls"] = [];
  const servers: McpServer[] = [];
  let slow = false;
  const stall = async (): Promise<void> => {
    if (slow) await new Promise<void>((r) => setTimeout(r, 60_000).unref());
  };
  return {
    calls,
    setSlow(v) {
      slow = v;
    },
    edit(id, text, updatedAt) {
      const n = store.get(id);
      if (n) store.set(id, { ...n, text, updatedAt: updatedAt ?? n.updatedAt });
    },
    transport() {
      const server = new McpServer({ name: "fake-notes", version: "0.0.0" });
      server.registerTool(
        "search",
        { inputSchema: z.object({ query: z.string() }) },
        async (args) => {
          calls.push({ tool: "search", args });
          await stall();
          const q = new Set(words(args.query));
          const results = [...store.values()]
            .filter((n) => n.hitWords.some((w) => q.has(w)))
            .map((n) => ({ id: n.id, title: n.title, url: noteUrl(n.id) }));
          return json({ results });
        },
      );
      server.registerTool("fetch", { inputSchema: z.object({ id: z.string() }) }, async (args) => {
        calls.push({ tool: "fetch", args });
        await stall();
        const n = store.get(args.id);
        if (!n) {
          return {
            isError: true,
            content: [{ type: "text" as const, text: `document "${args.id}" not found` }],
          };
        }
        return json({
          id: n.id,
          title: n.title,
          text: n.text,
          url: noteUrl(n.id),
          metadata: { updated_at: n.updatedAt },
        });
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
