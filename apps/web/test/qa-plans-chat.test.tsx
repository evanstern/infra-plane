// Spec 040 T009: plan blocks, rows and confirmations inside an answer, live and on reload; the
// block's decisions go through the plan endpoints with via chat; the plan page shows the raw change
// and "approved in chat".
import type { ConfirmationView, DisplayPart } from "@infra-plane/contracts";
import {
  chatDrillBrief,
  chatDrillSteps,
  chatPlanCompact,
  chatPlanDrill,
  chatPlanFull,
  chatPlanRow,
  confirmationPending,
  planReboot,
} from "@infra-plane/ui/lib/fixtures";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TurnView } from "../app/components/qa-conversation";
import type { PlanDetail } from "../app/lib/api";
import { type AnswerView, turnFromAnswer } from "../app/lib/qa-review";
import PlanPage from "../app/routes/plans.$id";
import { applyEvent, newTurn } from "./qa-turn-fixture";

const part = (payload: unknown, id = "display-call-1"): DisplayPart =>
  ({
    id,
    handle: null,
    kind: "plan",
    caption: "x",
    cap: null,
    fallbackText: "text",
    asOf: "2026-12-09T12:00:00.000Z",
    openFullSize: null,
    payload,
  }) as DisplayPart;

const detail = (over: Partial<PlanDetail> = {}): PlanDetail =>
  ({
    ...planReboot,
    id: "plan-demo-0041",
    version: 1,
    expiresAt: "2099-01-01T00:00:00Z",
    rawChange: {
      action: "vm.reboot",
      params: {},
      steps: [{ index: 0, kind: "vm.reboot", params: {} }],
    },
    ...over,
  }) as PlanDetail;

interface Call {
  url: string;
  method: string;
  body: unknown;
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** A fetch that answers from `routes` (method + path) and records every call. */
const stubFetch = (routes: Record<string, (call: Call) => Response>) => {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const call: Call = {
        url,
        method: init?.method ?? "GET",
        body: init?.body ? JSON.parse(String(init.body)) : undefined,
      };
      // The Sources line reads the configured sources (spec 071); not a call these tests are about.
      if (!url.endsWith("/api/engines")) calls.push(call);
      const handler = routes[`${call.method} ${url}`];
      return handler ? handler(call) : json({ error: { code: "not-found", message: "no" } }, 404);
    }),
  );
  return calls;
};

const inRouter = (ui: React.ReactNode) => {
  const router = createMemoryRouter(
    [
      {
        id: "root",
        path: "/",
        loader: () => ({ csrf: "csrf-token", operator: { displayName: "demo-operator" } }),
        element: ui,
        HydrateFallback: () => null,
      },
    ],
    { initialEntries: ["/"] },
  );
  return render(<RouterProvider router={router} />);
};

afterEach(() => vi.unstubAllGlobals());

describe("a plan block in an answer", () => {
  it("approves the version shown with via chat, without opening the raw change, and settles", async () => {
    let approved = false;
    const calls = stubFetch({
      "GET /api/plans/plan-demo-0041": () =>
        json(
          approved
            ? detail({
                status: "approved",
                approval: {
                  id: "approval-1",
                  version: 1,
                  createdAt: "2026-12-09T12:04:00Z",
                  planId: "plan-demo-0041",
                  decision: "approve",
                  operator: { subject: "s", issuer: "i", displayName: "demo-operator" },
                  planVersion: 1,
                  decidedAt: "2026-12-09T12:04:00Z",
                  via: "chat",
                } as never,
              })
            : detail(),
        ),
      "POST /api/plans/plan-demo-0041/approve": () => {
        approved = true;
        return json({ ...detail(), status: "approved" });
      },
    });
    let t = newTurn("k", "Reboot demo-web");
    t = applyEvent(t, { type: "display", data: part(chatPlanFull) });
    inRouter(<TurnView turn={t} />);
    const approve = (await screen.findByRole("button", {
      name: "Approve only",
    })) as HTMLButtonElement;
    expect(approve.disabled).toBe(false);
    expect(screen.queryByText(/Open the raw change to enable Approve/)).toBeNull();
    await userEvent.click(approve);
    await screen.findByText(/approved version 1 in chat/);
    const post = calls.find((c) => c.method === "POST");
    expect(post?.url).toBe("/api/plans/plan-demo-0041/approve");
    expect(post?.body).toEqual({ planVersion: 1, via: "chat" });
    // Approved, nothing applied: the band says so, with Run now (ADR-0130).
    expect(screen.getByText("Approved. Nothing has run yet.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Run now" })).toBeTruthy();
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(1);
  });

  const approvalOf = () =>
    ({
      id: "approval-1",
      version: 1,
      createdAt: "2026-12-09T12:04:00Z",
      planId: "plan-demo-0041",
      decision: "approve",
      operator: { subject: "s", issuer: "i", displayName: "demo-operator" },
      planVersion: 1,
      decidedAt: "2026-12-09T12:04:00Z",
      via: "chat",
    }) as never;

  it("Approve and run makes the approve call, then the apply call, in order", async () => {
    let status: "pending" | "approved" | "applying" = "pending";
    const calls = stubFetch({
      "GET /api/plans/plan-demo-0041": () =>
        json(detail({ status, approval: status === "pending" ? null : approvalOf() })),
      "POST /api/plans/plan-demo-0041/approve": () => {
        status = "approved";
        return json({ ...detail(), status });
      },
      "POST /api/plans/plan-demo-0041/apply": () => {
        status = "applying";
        return json({ ...detail(), status });
      },
    });
    let t = newTurn("k", "Reboot demo-web");
    t = applyEvent(t, { type: "display", data: part(chatPlanFull) });
    inRouter(<TurnView turn={t} />);
    await userEvent.click(await screen.findByRole("button", { name: /^Approve and run/ }));
    // Applying: the block shows the run's progress, not the buttons.
    await screen.findByRole("progressbar", { name: "Steps done" });
    const posts = calls.filter((c) => c.method === "POST");
    expect(posts.map((c) => c.url)).toEqual([
      "/api/plans/plan-demo-0041/approve",
      "/api/plans/plan-demo-0041/apply",
    ]);
    expect(posts[0]?.body).toEqual({ planVersion: 1, via: "chat" });
  });

  it("Run now shows its progress in the block as the plan is read again, then the result (SC2)", async () => {
    {
      const steps = (done: number, running: boolean) =>
        chatDrillSteps(done, running).map((s) => ({ ...s }));
      let view: PlanDetail = detail({
        action: "drill.run",
        status: "approved",
        approval: approvalOf(),
        steps: steps(0, false),
        brief: chatDrillBrief,
      });
      let finishApply: () => void = () => undefined;
      const calls = stubFetch({
        "GET /api/plans/plan-demo-0041": () => json(view),
        "POST /api/plans/plan-demo-0041/apply": () => {
          view = { ...view, status: "applying", steps: steps(1, true) } as PlanDetail;
          return new Response(null, { status: 204 });
        },
      });
      // The apply call returns only when the run ends: hold it open.
      const realFetch = globalThis.fetch;
      vi.stubGlobal(
        "fetch",
        vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
          const res = await (realFetch as typeof fetch)(input, init);
          if (String(input).endsWith("/apply")) {
            await new Promise<void>((r) => {
              finishApply = r;
            });
            return json({ ...view, status: "applied" });
          }
          return res;
        }),
      );
      let t = newTurn("k", "Run the drill");
      t = applyEvent(t, {
        type: "display",
        data: part({ ...chatPlanDrill, planId: "plan-demo-0041" }),
      });
      inRouter(<TurnView turn={t} />);
      await userEvent.click(await screen.findByRole("button", { name: "Run now" }));
      // The block reads the plan every 2 s while the run is on.
      await screen.findByText("Step 2 of 5: Start the temporary VM", {}, { timeout: 4000 });
      view = { ...view, status: "applying", steps: steps(3, true) } as PlanDetail;
      await screen.findByText("Step 4 of 5: Record the restore proof", {}, { timeout: 4000 });
      view = {
        ...view,
        status: "applied",
        outcome: "succeeded",
        outcomeMessage: "The backup restores and boots.",
        steps: steps(5, false),
      } as PlanDetail;
      finishApply();
      await screen.findByText(/The backup restores and boots\./);
      expect(screen.getByText("Done.")).toBeTruthy();
      expect(calls.filter((c) => c.method === "POST")).toHaveLength(1);
    }
  }, 15000);

  it("a refused apply leaves the plan approved, with the band and the reason, and Run now retries", async () => {
    let status: "pending" | "approved" | "applying" = "pending";
    let applyAnswer: Response | null = null;
    const calls = stubFetch({
      "GET /api/plans/plan-demo-0041": () =>
        json(detail({ status, approval: status === "pending" ? null : approvalOf() })),
      "POST /api/plans/plan-demo-0041/approve": () => {
        status = "approved";
        return json({ ...detail(), status });
      },
      "POST /api/plans/plan-demo-0041/apply": () => {
        if (applyAnswer === null) {
          applyAnswer = json({ error: { code: "drift", message: "The VM changed." } }, 409);
          return applyAnswer;
        }
        status = "applying";
        return json({ ...detail(), status });
      },
    });
    let t = newTurn("k", "Reboot demo-web");
    t = applyEvent(t, { type: "display", data: part(chatPlanFull) });
    inRouter(<TurnView turn={t} />);
    await userEvent.click(await screen.findByRole("button", { name: /^Approve and run/ }));
    await screen.findByText("Approved. Nothing has run yet.");
    await screen.findByText(/It was not run: The VM changed\./);
    await userEvent.click(screen.getByRole("button", { name: "Run now" }));
    await waitFor(() =>
      expect(calls.filter((c) => c.url.endsWith("/apply") && c.method === "POST")).toHaveLength(2),
    );
    await waitFor(() => expect(screen.queryByText(/It was not run/)).toBeNull());
  });

  it("reject goes through the same endpoint family with via chat", async () => {
    const calls = stubFetch({
      "GET /api/plans/plan-demo-0041": () => json(detail()),
      "POST /api/plans/plan-demo-0041/reject": () => json({ ...detail(), status: "rejected" }),
    });
    let t = newTurn("k", "Q");
    t = applyEvent(t, { type: "display", data: part(chatPlanFull) });
    inRouter(<TurnView turn={t} />);
    await userEvent.click(await screen.findByRole("button", { name: "Reject" }));
    await waitFor(() => expect(calls.some((c) => c.method === "POST")).toBe(true));
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({
      planVersion: 1,
      via: "chat",
    });
  });

  it("says the plan moved when the gate refuses the version, and shows the plan as it is", async () => {
    stubFetch({
      "GET /api/plans/plan-demo-0041": () => json(detail({ version: 2 })),
      "POST /api/plans/plan-demo-0041/approve": () =>
        json({ error: { code: "stale-version", message: "plan changed" } }, 409),
    });
    let t = newTurn("k", "Q");
    t = applyEvent(t, { type: "display", data: part(chatPlanFull) });
    inRouter(<TurnView turn={t} />);
    await userEvent.click(await screen.findByRole("button", { name: "Approve only" }));
    await screen.findByText(/This plan changed while you were reviewing it/);
  });

  it("a further plan is a row that expands in place into the block; a destructive one is compact", async () => {
    stubFetch({
      "GET /api/plans/plan-demo-0042": () =>
        json(detail({ id: "plan-demo-0042", action: "snapshot.create" })),
    });
    let t = newTurn("k", "Q");
    t = applyEvent(t, { type: "display", data: part(chatPlanFull, "d1") });
    t = applyEvent(t, { type: "display", data: part(chatPlanRow, "d2") });
    t = applyEvent(t, { type: "display", data: part(chatPlanCompact, "d3") });
    stubFetch({
      "GET /api/plans/plan-demo-0041": () => json(detail()),
      "GET /api/plans/plan-demo-0042": () => json(detail({ id: "plan-demo-0042" })),
    });
    const { container } = inRouter(<TurnView turn={t} />);
    await screen.findByRole("button", { name: "Approve only" });
    expect(container.querySelectorAll("[data-slot=plan-row]")).toHaveLength(1);
    expect(container.querySelectorAll("[data-slot=plan-block-compact]")).toHaveLength(1);
    // The compact block holds no decision: only the full block has an approve control.
    expect(screen.getAllByRole("button", { name: "Approve only" })).toHaveLength(1);
    await userEvent.click(screen.getByRole("button", { name: /^Open plan-demo-0042/ }));
    await waitFor(() =>
      expect(
        container.querySelector("[data-slot=plan-row-body] [data-slot=plan-block]"),
      ).toBeTruthy(),
    );
    expect(screen.getAllByRole("button", { name: "Approve only" })).toHaveLength(2);
  });

  it("on reload, the block shows the plan as it is now, from the stored payload", async () => {
    stubFetch({
      "GET /api/plans/plan-demo-0041": () =>
        json(
          detail({
            status: "applied",
            approval: {
              id: "approval-1",
              version: 1,
              createdAt: "2026-12-09T12:04:00Z",
              planId: "plan-demo-0041",
              decision: "approve",
              operator: { subject: "s", issuer: "i", displayName: "demo-operator" },
              planVersion: 1,
              decidedAt: "2026-12-09T12:04:00Z",
              via: "chat",
            } as never,
          }),
        ),
    });
    const answer = {
      answerId: "a1",
      conversationId: "c1",
      turn: 1,
      actor: { kind: "operator" },
      asked: "2026-12-10T10:00:00.000Z",
      question: "Q?",
      state: "done",
      sources: { searched: [], timedOut: [], failed: [] },
      sentences: [],
      retracted: false,
      abstain: null,
      level3: "finished",
      finishedAt: "2026-12-10T10:00:05.000Z",
      cutOff: false,
      displays: [part(chatPlanFull)],
      confirmation: { ...confirmationPending, expiresAt: "2099-01-01T00:00:00Z" },
    } as unknown as AnswerView;
    inRouter(<TurnView turn={turnFromAnswer(answer)} />);
    // Applied: the outcome in words, no approve control.
    await screen.findByText("Done.");
    expect(screen.queryByRole("button", { name: /^Approve/ })).toBeNull();
    // The pending confirmation is there too.
    expect(screen.getByText(confirmationPending.summary)).toBeTruthy();
  });
});

describe("a confirmation in an answer", () => {
  // The fixture's clock is the gallery's; these tests run on the real one.
  const pending: ConfirmationView = { ...confirmationPending, expiresAt: "2099-01-01T00:00:00Z" };
  const settled = (over: Partial<ConfirmationView>): ConfirmationView => ({ ...pending, ...over });
  const turnWith = (c: ConfirmationView) => {
    let t = newTurn("k", "Snooze those");
    t = applyEvent(t, {
      type: "turn",
      data: { answerId: "answer-1", conversationId: "c1", turn: 1 },
    });
    return applyEvent(t, { type: "confirmation", data: c });
  };

  it("needs a reason, confirms with it, shows the settled line with Undo, and undoes", async () => {
    const calls = stubFetch({
      "POST /api/qa/answers/answer-1/confirmations/confirmation-demo-1/confirm": () =>
        json(
          settled({
            state: "confirmed",
            reason: "noisy",
            canUndo: true,
            settledAt: "2026-12-09T12:06:00Z",
          }),
        ),
      "POST /api/qa/answers/answer-1/confirmations/confirmation-demo-1/undo": () =>
        json(settled({ state: "undone", reason: "noisy", settledAt: "2026-12-09T12:07:00Z" })),
    });
    inRouter(<TurnView turn={turnWith(pending)} />);
    const confirm = (await screen.findByRole("button", { name: "Confirm" })) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    await userEvent.type(screen.getByLabelText("Reason, kept in the audit log"), "noisy");
    await userEvent.click(confirm);
    await screen.findByText(/via assistant/);
    expect(calls[0]?.body).toEqual({ reason: "noisy" });
    expect(screen.getByText(/demo-operator/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    await screen.findByText(/both writes are in the audit log/);
    expect(calls[1]?.url).toContain("/undo");
  });

  it("cancel writes nothing and reads Cancelled", async () => {
    const calls = stubFetch({
      "POST /api/qa/answers/answer-1/confirmations/confirmation-demo-1/cancel": () =>
        json(settled({ state: "cancelled" })),
    });
    inRouter(<TurnView turn={turnWith(pending)} />);
    await userEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    await screen.findByText("Cancelled. Nothing was written.");
    expect(calls).toHaveLength(1);
  });

  it("a refusal shows as text and the confirmation stays pending", async () => {
    stubFetch({
      "POST /api/qa/answers/answer-1/confirmations/confirmation-demo-1/cancel": () =>
        json({ error: { code: "expired", message: "expired" } }, 409),
    });
    inRouter(<TurnView turn={turnWith(pending)} />);
    await userEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    await screen.findByText("This confirmation expired. Ask again.");
    expect(screen.getByRole("button", { name: "Confirm" })).toBeTruthy();
  });

  it("a turn with no plan or confirmation renders as before", () => {
    const { container } = render(<TurnView turn={newTurn("k", "Q?")} />);
    expect(container.querySelector("[data-slot=confirmation]")).toBeNull();
    expect(container.querySelector("[data-slot=plan-block]")).toBeNull();
  });
});

describe("the plan page", () => {
  const renderPage = (plan: PlanDetail) => {
    const props = { loaderData: plan } as unknown as Record<string, never>;
    const router = createMemoryRouter(
      [
        {
          id: "root",
          path: "/",
          loader: () => ({ csrf: "csrf-token", operator: { displayName: "demo-operator" } }),
          element: <PlanPage {...(props as never as React.ComponentProps<typeof PlanPage>)} />,
          HydrateFallback: () => null,
        },
      ],
      { initialEntries: ["/"] },
    );
    return render(<RouterProvider router={router} />);
  };

  it("shows the raw change in its tab and 'approved in chat' when the approval came from chat", async () => {
    stubFetch({});
    renderPage(
      detail({
        status: "approved",
        approval: {
          id: "approval-1",
          version: 1,
          createdAt: "2026-12-09T12:04:00Z",
          planId: "plan-demo-0041",
          decision: "approve",
          operator: { subject: "s", issuer: "i", displayName: "demo-operator" },
          planVersion: 1,
          decidedAt: "2026-12-09T12:04:00Z",
          via: "chat",
        } as never,
      }),
    );
    await userEvent.click(await screen.findByRole("tab", { name: "Exactly what will run" }));
    expect(screen.getByRole("heading", { name: "The raw change" })).toBeTruthy();
    await userEvent.click(screen.getByRole("tab", { name: "History" }));
    expect(screen.getByText(/approved in chat/)).toBeTruthy();
  });

  it("does not say it for an approval with no via", async () => {
    stubFetch({});
    renderPage(
      detail({
        status: "approved",
        approval: {
          id: "approval-1",
          version: 1,
          createdAt: "2026-12-09T12:04:00Z",
          planId: "plan-demo-0041",
          decision: "approve",
          operator: { subject: "s", issuer: "i", displayName: "demo-operator" },
          planVersion: 1,
          decidedAt: "2026-12-09T12:04:00Z",
        } as never,
      }),
    );
    await userEvent.click(await screen.findByRole("tab", { name: "History" }));
    expect(screen.getByText(/Approved by/)).toBeTruthy();
    expect(screen.queryByText(/approved in chat/)).toBeNull();
  });
});
