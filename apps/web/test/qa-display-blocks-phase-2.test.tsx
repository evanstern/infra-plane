// Spec 041, T007: Ask and the assistant panel draw the phase 2 kinds, live and on reload, through
// the display registry. Both screens render turns with the same `QaConversation` and `TurnView`.
import type { DisplayPart } from "@infra-plane/contracts";
import { render, waitFor } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { QaConversation, TurnView } from "../app/components/qa-conversation";
import { type AnswerView, turnFromAnswer } from "../app/lib/qa-review";
import { resetSession, stopHistory } from "../app/lib/qa-session";
import { applyEvent, newTurn } from "./qa-turn-fixture";

const ID = "urn:infra-plane:conversation:c1";
const op = { kind: "operator" as const, subject: "op-1", issuer: "https://idp.example.internal" };
const frame = {
  handle: "S1",
  caption: "A block",
  cap: null,
  fallbackText: "fallback",
  asOf: "2026-12-10T10:00:00.000Z",
  openFullSize: null,
};

const parts: Record<string, DisplayPart> = {
  chart: {
    ...frame,
    id: "d-chart",
    kind: "chart",
    payload: {
      series: [
        {
          label: "Backup size",
          points: [
            { t: "2026-12-01T00:00:00.000Z", v: 100 },
            { t: "2026-12-02T00:00:00.000Z", v: 200 },
          ],
        },
      ],
      threshold: null,
      unit: "",
      lastValueText: "200",
      table: { columns: [{ key: "v", label: "Value", type: "number" }], rows: [{ v: 200 }] },
    },
  },
  stat: {
    ...frame,
    id: "d-stat",
    kind: "stat",
    payload: { stats: [{ label: "running", value: 7 }] },
  },
  diff: {
    ...frame,
    id: "d-diff",
    kind: "diff",
    payload: {
      left: { label: "before", handle: "S1", asOf: frame.asOf },
      right: { label: "after", handle: "S2", asOf: frame.asOf },
      lines: [
        { sign: "-", key: "status", value: "running", text: "- status: running" },
        { sign: "+", key: "status", value: "stopped", text: "+ status: stopped" },
      ],
      unchanged: 3,
    },
  },
  diagram: {
    ...frame,
    id: "d-diagram",
    kind: "diagram",
    payload: {
      nodes: [
        { id: "n1", label: "node-example-01", kind: "node" },
        { id: "v1", label: "vm-example-01", kind: "vm", state: "running" },
      ],
      edges: [{ from: "n1", to: "v1", label: "hosts" }],
      direction: "LR",
    },
  },
};

/** What shows that a kind drew itself, not its text fallback. */
const MARKER: Record<string, string> = {
  chart: "[data-slot=chart-block]",
  stat: "[data-slot=stat-block]",
  diff: "[data-slot=diff-view]",
  diagram: "[data-slot=diagram-text]",
};

const answer = (part: DisplayPart): AnswerView =>
  ({
    answerId: "a1",
    conversationId: ID,
    turn: 1,
    actor: op,
    asked: "2026-12-10T10:00:00.000Z",
    question: "Q?",
    state: "answered",
    sources: { searched: [], timedOut: [], failed: [] },
    sentences: [],
    retracted: false,
    abstain: null,
    level3: "finished",
    finishedAt: "2026-12-10T10:00:05.000Z",
    cutOff: false,
    displays: [part],
    toolCalls: [],
  }) as unknown as AnswerView;

afterEach(() => {
  vi.unstubAllGlobals();
  resetSession();
});

describe.each(Object.keys(parts))("%s block in Ask and the assistant panel", (kind) => {
  const part = parts[kind] as DisplayPart;

  it("renders live", () => {
    const t = applyEvent(newTurn("k", "Q?"), { type: "display", data: part });
    const { container } = render(<TurnView turn={t} />);
    expect(container.querySelector(`[data-slot=display-block][data-kind=${kind}]`)).toBeTruthy();
    expect(container.querySelector(MARKER[kind] as string)).toBeTruthy();
    expect(container.querySelector("[data-slot=display-fallback]")).toBeNull();
  });

  it("renders on reload from the stored answer", () => {
    const turn = turnFromAnswer(answer(part));
    const { container } = render(<TurnView turn={turn} />);
    expect(container.querySelector(MARKER[kind] as string)).toBeTruthy();
  });

  it.each(["ask", "panel"] as const)(
    "renders a reloaded conversation in the %s screen",
    async (variant) => {
      vi.stubGlobal(
        "fetch",
        vi.fn(async () =>
          Response.json({
            conversationId: ID,
            actor: op,
            started: "2026-12-10T10:00:00.000Z",
            lastTurnAt: "2026-12-10T10:00:05.000Z",
            turnCount: 1,
            firstQuestion: "Q?",
            running: false,
            turns: [answer(part)],
          }),
        ),
      );
      const router = createMemoryRouter(
        [{ path: "/ask/:id", element: <QaConversation conversationId={ID} variant={variant} /> }],
        { initialEntries: [`/ask/${encodeURIComponent(ID)}`] },
      );
      const { container } = render(<RouterProvider router={router} />);
      await waitFor(() => expect(container.querySelector(MARKER[kind] as string)).toBeTruthy());
      stopHistory(ID);
    },
  );
});
