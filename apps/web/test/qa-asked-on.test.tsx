// Spec 042 T010: the Ask screen shows where each stored question was asked.
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { TurnView } from "../app/components/qa-conversation";
import { PROFILE_NAMES } from "../app/lib/assist";
import { type AnswerView, turnFromAnswer } from "../app/lib/qa-review";

const answer = (over: Partial<AnswerView> = {}): AnswerView => ({
  answerId: "a1",
  conversationId: "urn:infra-plane:conversation:c1",
  turn: 1,
  actor: { kind: "operator", subject: "op-1", issuer: "https://idp.example.internal" },
  asked: "2026-12-08T09:00:00Z",
  cutOff: false,
  question: "Why is this here?",
  state: "answered",
  sources: { searched: [], timedOut: [], failed: [] },
  sentences: [],
  retracted: false,
  abstain: null,
  level3: "finished",
  finishedAt: "2026-12-08T09:00:05Z",
  ...over,
});

describe("Asked on", () => {
  it("names the view a stored turn was asked on", () => {
    render(
      <TurnView
        turn={turnFromAnswer(answer({ profileId: "inbox.item", context: { itemId: "x" } }))}
      />,
    );
    expect(document.querySelector("[data-slot=asked-on]")?.textContent).toBe("Asked on Inbox item");
  });

  it("says nothing for a turn asked on no view, or from before profiles", () => {
    const { unmount } = render(<TurnView turn={turnFromAnswer(answer({ profileId: "base" }))} />);
    expect(document.querySelector("[data-slot=asked-on]")).toBeNull();
    unmount();
    render(<TurnView turn={turnFromAnswer(answer())} />);
    expect(screen.queryByText(/Asked on/)).toBeNull();
  });

  it("has a name for every profile", () => {
    expect(Object.keys(PROFILE_NAMES).sort()).toEqual([
      "base",
      "estate.changes",
      "estate.drift",
      "estate.engine",
      "estate.engines",
      "estate.map",
      "estate.report.backups",
      "estate.vm",
      "inbox",
      "inbox.item",
      "plans.plan",
      "secrets",
      "timeline",
    ]);
  });
});
