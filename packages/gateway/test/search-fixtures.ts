// A small tool catalog and queries with a known best answer, shared by the search contract tests.
import type { SearchableTool } from "../src/index.js";

const schema = (...names: string[]) => ({
  type: "object",
  properties: Object.fromEntries(names.map((n) => [n, { type: "string" }])),
});

export const SEARCH_TOOLS: readonly SearchableTool[] = [
  {
    name: "wiki__search_pages",
    description: "Full text search across wiki pages",
    inputSchema: schema("query"),
  },
  {
    name: "wiki__get_page",
    description: "Fetch one wiki page by its title",
    inputSchema: schema("title"),
  },
  {
    name: "tickets__create_ticket",
    description: "Open a new support ticket",
    inputSchema: schema("summary", "priority"),
  },
  {
    name: "tickets__list_tickets",
    description: "List open tickets for a team",
    inputSchema: schema("team"),
  },
  {
    name: "metrics__cpu_usage",
    description: "Current processor load of a host",
    inputSchema: schema("host"),
  },
];

/** Queries whose best tool is unambiguous. */
export const SEARCH_EXPECTATIONS: readonly { query: string; first: string }[] = [
  { query: "open a support ticket", first: "tickets__create_ticket" },
  { query: "processor load", first: "metrics__cpu_usage" },
  { query: "fetch a page by title", first: "wiki__get_page" },
];
