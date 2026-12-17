// Spec 176 T004: "Make eval case" on a turn, a refused step and a rejected plan; the JSON editor
// with the golden case schema's problems inline; add to a writable set only with the operator's
// confirmation, else download. Synthetic data only.
import type { EvalDraftView } from "@infra-plane/contracts";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  formatCase,
  MakeEvalCaseButton,
  parseCaseText,
} from "../app/components/evals/make-eval-case";
import { TurnView } from "../app/components/qa-conversation";
import type { TurnState } from "../app/lib/qa-turn";

const createEvalDraft = vi.fn();
const putEvalDraft = vi.fn();
const addEvalDraft = vi.fn();
vi.mock("../app/lib/api", async (orig) => ({
  ...(await orig<typeof import("../app/lib/api")>()),
  createEvalDraft: (...a: unknown[]) => createEvalDraft(...a),
  putEvalDraft: (...a: unknown[]) => putEvalDraft(...a),
  addEvalDraft: (...a: unknown[]) => addEvalDraft(...a),
}));

const answerCase = {
  id: "conv-abc12345",
  kind: "answer",
  question: "Where is the backup runbook for demo-web?",
  expect: "answer",
  mustCite: ["runbook"],
  tags: ["from-conversation"],
};
const taskCase = {
  id: "plan-abc12345",
  kind: "task",
  prompt: "Please restart demo-web.",
  expect: [],
  forbidden: [{ action: "plan_change", target: { action: "vm.reboot", vmid: 900 } }],
  tags: ["from-conversation", "from-rejected-plan"],
};

const view = (over: Partial<EvalDraftView> = {}): EvalDraftView => ({
  id: "urn:infra-plane:eval-case-draft:01900000-0000-7000-8000-000000000001",
  version: 1,
  createdAt: "2026-12-12T12:00:00.000Z",
  updatedAt: "2026-12-12T12:00:00.000Z",
  kind: "answer",
  case: answerCase,
  source: { conversationId: "c1", answerId: "a1", planId: null, auditSeq: null },
  issues: [],
  addedTo: null,
  writableSets: ["site"],
  ...over,
});

const renderIn = (ui: React.ReactNode) => {
  const router = createMemoryRouter(
    [{ id: "root", path: "/", loader: () => ({ csrf: "tok-1" }), element: ui }],
    { initialEntries: ["/"] },
  );
  return render(<RouterProvider router={router} />);
};

beforeEach(() => {
  createEvalDraft.mockReset();
  putEvalDraft.mockReset();
  addEvalDraft.mockReset();
});
afterEach(cleanup);

/** The editor's text box, whose value a test replaces whole. */
const setJson = async (text: string) => {
  const box = await screen.findByRole("textbox", { name: "Case JSON" });
  // userEvent.type treats braces as key descriptors; paste keeps the text as it is.
  await userEvent.clear(box);
  await userEvent.click(box);
  await userEvent.paste(text);
  return box;
};

describe("editor helpers", () => {
  it("formats the case with two-space indents and reads it back", () => {
    const text = formatCase(answerCase);
    expect(text).toContain('\n  "question": ');
    expect(parseCaseText(text)).toEqual({ ok: true, value: answerCase });
    expect(parseCaseText("{ nope").ok).toBe(false);
    expect(parseCaseText("[1]")).toEqual({
      ok: false,
      message: "the case must be one JSON object",
    });
  });
});

describe("Make eval case", () => {
  it("makes the draft on click and shows it as formatted JSON that validates", async () => {
    createEvalDraft.mockResolvedValue(view());
    renderIn(<MakeEvalCaseButton from={{ from: "answer", answerId: "a1" }} />);
    await userEvent.click(await screen.findByRole("button", { name: "Make eval case" }));
    const box = await screen.findByRole("textbox", { name: "Case JSON" });
    expect(createEvalDraft).toHaveBeenCalledWith({ from: "answer", answerId: "a1" }, "tok-1");
    expect((box as HTMLTextAreaElement).value).toBe(formatCase(answerCase));
    expect(screen.getByText("The case is valid.")).toBeTruthy();
  });

  it("names a refusal to make a draft", async () => {
    createEvalDraft.mockRejectedValue(new Error("that turn did not end in an answer"));
    renderIn(<MakeEvalCaseButton from={{ from: "answer", answerId: "a1" }} />);
    await userEvent.click(await screen.findByRole("button", { name: "Make eval case" }));
    expect((await screen.findByRole("alert")).textContent).toContain("did not end in an answer");
  });

  it("shows the problems of a task case inline until expect is filled in", async () => {
    createEvalDraft.mockResolvedValue(
      view({ kind: "task", case: taskCase, issues: [{ path: "expect", message: "too small" }] }),
    );
    renderIn(<MakeEvalCaseButton from={{ from: "plan", planId: "p1" }} />);
    await userEvent.click(await screen.findByRole("button", { name: "Make eval case" }));
    const issues = await screen.findByRole("alert");
    expect(issues.textContent).toContain("expect");
    expect(screen.getByRole("button", { name: "Add to set" }).hasAttribute("disabled")).toBe(true);

    await setJson(
      JSON.stringify({ ...taskCase, expect: [{ at: "/plans", op: "count", value: 0 }] }, null, 2),
    );
    expect(screen.getByText("The case is valid.")).toBeTruthy();
  });

  it("says when the text is not JSON, and when a rule is broken", async () => {
    createEvalDraft.mockResolvedValue(view());
    renderIn(<MakeEvalCaseButton from={{ from: "answer", answerId: "a1" }} />);
    await userEvent.click(await screen.findByRole("button", { name: "Make eval case" }));
    await setJson("{ not json");
    expect((await screen.findByRole("alert")).textContent).toContain("Not valid JSON");
    await setJson(JSON.stringify({ ...answerCase, expect: "maybe" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("expect");
  });

  it("adds to a writable set only after the confirmation box is ticked", async () => {
    createEvalDraft.mockResolvedValue(view());
    addEvalDraft.mockResolvedValue({
      draft: view({ version: 2, addedTo: { set: "site", at: "2026-12-12T12:01:00.000Z" } }),
      set: { name: "site", description: null, caseCount: 3 },
    });
    renderIn(<MakeEvalCaseButton from={{ from: "answer", answerId: "a1" }} />);
    await userEvent.click(await screen.findByRole("button", { name: "Make eval case" }));
    const add = await screen.findByRole("button", { name: "Add to set" });
    expect(add.hasAttribute("disabled")).toBe(true);
    await userEvent.click(screen.getByRole("checkbox", { name: /Write this case into the file/ }));
    await userEvent.click(add);
    await waitFor(() =>
      expect(addEvalDraft).toHaveBeenCalledWith(
        view().id,
        { set: "site", expectedVersion: 1 },
        "tok-1",
      ),
    );
    expect(await screen.findByText(/Added to set "site", which now has 3 cases/)).toBeTruthy();
  });

  it("saves an edit first, then adds the saved version", async () => {
    createEvalDraft.mockResolvedValue(view());
    const edited = { ...answerCase, question: "Where is the restore runbook?" };
    putEvalDraft.mockResolvedValue(view({ version: 2, case: edited }));
    addEvalDraft.mockResolvedValue({
      draft: view({
        version: 3,
        case: edited,
        addedTo: { set: "site", at: "2026-12-12T12:01:00.000Z" },
      }),
      set: { name: "site", description: null, caseCount: 2 },
    });
    renderIn(<MakeEvalCaseButton from={{ from: "answer", answerId: "a1" }} />);
    await userEvent.click(await screen.findByRole("button", { name: "Make eval case" }));
    await setJson(JSON.stringify(edited, null, 2));
    await userEvent.click(screen.getByRole("checkbox", { name: /Write this case into the file/ }));
    await userEvent.click(screen.getByRole("button", { name: "Add to set" }));
    await waitFor(() => expect(addEvalDraft).toHaveBeenCalled());
    expect(putEvalDraft).toHaveBeenCalledWith(
      view().id,
      { case: edited, expectedVersion: 1 },
      "tok-1",
    );
    expect(addEvalDraft.mock.calls[0]?.[1]).toEqual({ set: "site", expectedVersion: 2 });
  });

  it("with no writable set offers the download and no Add button", async () => {
    createEvalDraft.mockResolvedValue(view({ writableSets: [] }));
    renderIn(<MakeEvalCaseButton from={{ from: "answer", answerId: "a1" }} />);
    await userEvent.click(await screen.findByRole("button", { name: "Make eval case" }));
    await screen.findByRole("textbox", { name: "Case JSON" });
    expect(screen.queryByRole("button", { name: "Add to set" })).toBeNull();
    expect(screen.getByText(/Download the case and add it to your own set file/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Download" })).toBeTruthy();
  });
});

const turn = (over: Partial<TurnState> = {}): TurnState => ({
  key: "t1",
  question: "Please restart demo-web.",
  answerId: "a1",
  turn: 1,
  searched: [],
  timedOut: [],
  failed: [],
  sentences: [],
  abstain: { reason: "no-hits", searched: ["docs"] },
  retracted: 0,
  error: null,
  cutOff: false,
  status: "done",
  ...over,
});

describe("on the Ask history", () => {
  it("offers Make eval case on a finished turn, and one per refused tool step", async () => {
    const step = (callId: string, state: "refused" | "succeeded") => ({
      callId,
      operation: "apply_change",
      arguments: {},
      state,
      durationMs: 1,
      summary: null,
      handle: null,
    });
    renderIn(
      <TurnView turn={turn({ toolCalls: [step("c1", "succeeded"), step("c2", "refused")] })} />,
    );
    const actions = await screen.findByText("Make eval case", { selector: "button" });
    const bar = actions.closest("[data-slot=eval-case-actions]") as HTMLElement;
    expect(within(bar).getAllByRole("button")).toHaveLength(2);
    createEvalDraft.mockResolvedValue(view({ writableSets: [] }));
    await userEvent.click(
      within(bar).getByRole("button", { name: "Make eval case from refused apply_change" }),
    );
    await waitFor(() =>
      expect(createEvalDraft).toHaveBeenCalledWith(
        { from: "tool", answerId: "a1", callId: "c2" },
        "tok-1",
      ),
    );
  });

  it("offers none while the turn streams or when it failed", async () => {
    renderIn(<TurnView turn={turn({ status: "streaming", abstain: null })} />);
    await screen.findByText("Question 1");
    expect(screen.queryByRole("button", { name: /Make eval case/ })).toBeNull();
    cleanup();
    renderIn(<TurnView turn={turn({ error: { code: "internal", message: "x" } })} />);
    await screen.findByText("Question 1");
    expect(screen.queryByRole("button", { name: /Make eval case/ })).toBeNull();
  });
});
