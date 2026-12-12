// A shell for the assist-profile tests (spec 042): the provider, the panel and an outlet over
// routes that declare profiles. Not a test file itself.
import type { AssistProfileView } from "@infra-plane/contracts";
import { render } from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router";
import { vi } from "vitest";
import { AssistantButton } from "../app/components/assistant/assistant-button";
import { AssistantPanel } from "../app/components/assistant/assistant-panel";
import { AssistantProvider } from "../app/components/assistant/assistant-provider";
import {
  backupsReportView,
  estateView,
  inboxItemView,
  inboxView,
  timelineView,
  vmView,
} from "../app/lib/views";
import { wireFrames } from "./qa-wire";

const tool = (id: string, title: string, effect: AssistProfileView["tools"][number]["effect"]) => ({
  id,
  title,
  effect,
  inTurn: true,
});
const BASE = [
  tool("list_timeline", "Changes", "read"),
  tool("get_vm", "A VM", "read"),
  tool("show", "Show", "read"),
  tool("ui.navigate", "Go to a page", "ui"),
];

export const PROFILE_VIEWS: Record<string, AssistProfileView> = {
  inbox: {
    id: "inbox",
    name: "Inbox",
    tools: [
      tool("inbox_list", "Inbox", "read"),
      tool("get_plan", "A plan", "read"),
      tool("ui.select", "Select", "ui"),
      tool("ui.filter", "Filter", "ui"),
      ...BASE,
      tool("inbox_snooze", "Snooze", "record"),
      tool("plan_change", "Propose a change", "change"),
    ],
    planKinds: ["vm.backup"],
    count: 10,
    limit: 15,
    preamble: "The Inbox.",
    suggestions: [
      { prompt: "Summarise what cannot wait", effect: "read" },
      { prompt: "Show only the backup items", effect: "ui" },
      { prompt: "Snooze the drift item until Monday", effect: "record" },
      { prompt: "Draft plans for the backup items", effect: "change" },
    ],
    intents: ["select", "filter", "navigate"],
  },
  "estate.vm": {
    id: "estate.vm",
    name: "VM",
    tools: [
      tool("get_vm", "A VM", "read"),
      tool("list_snapshots", "Snapshots", "read"),
      ...BASE.slice(1),
    ],
    planKinds: ["vm.start", "snapshot.create"],
    count: 5,
    limit: 15,
    preamble: "A VM.",
    limitSentence: "Only the operator approves a plan.",
    suggestions: [{ prompt: "Explain this VM", effect: "read" }],
    intents: ["navigate"],
  },
  timeline: {
    id: "timeline",
    name: "Timeline",
    tools: [
      tool("list_timeline", "Changes", "read"),
      ...BASE.slice(1),
      tool("ui.filter", "Filter", "ui"),
    ],
    planKinds: [],
    count: 5,
    limit: 15,
    preamble: "The Timeline.",
    suggestions: [{ prompt: "Only show one VM", effect: "ui" }],
    intents: ["filter", "select", "navigate"],
  },
  base: {
    id: "base",
    name: "This page",
    tools: BASE,
    planKinds: [],
    count: 4,
    limit: 15,
    preamble: "Base.",
    suggestions: [],
    intents: ["navigate"],
  },
};

/** Answers the profile reads, and every POST with `turns(body)` (default: a one-sentence answer). */
export function stubAssistFetch(
  turns: (body: Record<string, unknown>) => Response = () => sseAnswer("Answer.", []),
): { posts: Record<string, unknown>[] } {
  const posts: Record<string, unknown>[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: unknown, init?: RequestInit) => {
      const url = String(input);
      const m = /^\/api\/assist\/profiles\/(.+)$/.exec(url);
      if (m) {
        const v = PROFILE_VIEWS[decodeURIComponent(m[1] as string)];
        return v ? Response.json(v) : new Response("no", { status: 404 });
      }
      if ((init?.method ?? "GET") === "POST") {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        posts.push(body);
        return turns(body);
      }
      return new Response("no", { status: 404 });
    }),
  );
  return { posts };
}

export function sseAnswer(text: string, extra: [string, unknown][]): Response {
  return new Response(
    `${wireFrames([
      ["turn", { answerId: "a1", conversationId: "urn:c:1", turn: 1 }],
      ["sources", { searched: ["docs"], timedOut: [], failed: [] }],
      ...extra,
      [
        "sentence",
        { index: 0, text, citations: [], uncited: false, heading: false, provenance: null },
      ],
      ["done", { answerId: "a1", cutOff: false }],
    ] as never)}data: [DONE]\n\n`,
    { status: 200, headers: { "content-type": "text/event-stream" } },
  );
}

function Frame() {
  return (
    <AssistantProvider initialMode="docked">
      <header>
        <AssistantButton />
      </header>
      <main>
        <Outlet />
      </main>
      <AssistantPanel />
    </AssistantProvider>
  );
}

export function setupProfiles(path: string, pages: Record<string, React.ReactNode> = {}) {
  const router = createMemoryRouter(
    [
      {
        path: "/",
        element: <Frame />,
        children: [
          { path: "estate", handle: { view: estateView }, element: <p>Estate</p> },
          {
            path: "inbox",
            handle: { view: inboxView, assist: "inbox" },
            element: pages.inbox ?? <p>Inbox page</p>,
          },
          {
            path: "inbox/:item",
            handle: { view: inboxItemView, assist: "inbox.item" },
            loader: () => ({ item: { title: "Disk pressure" } }),
            element: <p>Inbox item</p>,
          },
          {
            path: "estate/vms/:vmid",
            handle: { view: vmView, assist: "estate.vm" },
            loader: ({ params }) => ({ vm: { vmid: Number(params.vmid), name: "vm-example-01" } }),
            element: <p>VM page</p>,
          },
          {
            path: "estate/reports/backups",
            handle: { view: backupsReportView, assist: "estate.report.backups" },
            element: pages.backups ?? <p>Backups</p>,
          },
          {
            path: "timeline",
            handle: { view: timelineView, assist: "timeline" },
            element: pages.timeline ?? <p>Timeline page</p>,
          },
        ],
      },
    ],
    { initialEntries: [path] },
  );
  return { router, ...render(<RouterProvider router={router} />) };
}
