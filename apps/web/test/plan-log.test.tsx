// Spec 051: the plan page's task log parses each frame against its contract schema. A frame that
// is not JSON or does not match is skipped; an `end` frame ends the stream however it parses.
import { planReboot } from "@infra-plane/ui/lib/fixtures";
import { act, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PlanDetail } from "../app/lib/api";
import PlanPage from "../app/routes/plans.$id";

class FakeEventSource {
  static last: FakeEventSource | null = null;
  listeners = new Map<string, (e: MessageEvent<string>) => void>();
  closed = false;
  constructor(readonly url: string) {
    FakeEventSource.last = this;
  }
  addEventListener(type: string, fn: (e: MessageEvent<string>) => void) {
    this.listeners.set(type, fn);
  }
  close() {
    this.closed = true;
  }
  /** Raw data, so a test can send what is not JSON. */
  emitRaw(type: string, data: string) {
    act(() => this.listeners.get(type)?.(new MessageEvent(type, { data })));
  }
  emit(type: string, data: unknown) {
    this.emitRaw(type, JSON.stringify(data));
  }
}

const applying = {
  ...planReboot,
  id: "plan-demo-0041",
  version: 1,
  status: "applying",
  expiresAt: "2099-01-01T00:00:00Z",
  rawChange: {
    action: "vm.reboot",
    params: {},
    steps: [{ index: 0, kind: "vm.reboot", params: {} }],
  },
} as unknown as PlanDetail;

const renderPage = () => {
  const props = { loaderData: applying } as unknown as Record<string, never>;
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

const opened = async () => {
  await waitFor(() => expect(FakeEventSource.last).not.toBeNull());
  return FakeEventSource.last as FakeEventSource;
};

describe("the plan page task log", () => {
  beforeEach(() => {
    FakeEventSource.last = null;
    vi.stubGlobal("EventSource", FakeEventSource);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ ...applying, status: "applied", outcome: "succeeded" })),
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it("shows well-formed lines and the truncation note", async () => {
    renderPage();
    const source = await opened();
    expect(source.url).toBe("/api/plans/plan-demo-0041/log");
    source.emit("line", { step: 0, n: 0, text: "starting..." });
    await screen.findByText(/starting\.\.\./);
    source.emit("truncated", { step: 0, after: 7 });
    await screen.findByText(/Times stop after line 7/);
  });

  it("skips a malformed line or truncated frame and keeps going", async () => {
    renderPage();
    const source = await opened();
    source.emitRaw("line", "not json at all");
    source.emit("line", { step: 0, n: 1 }); // no text
    source.emit("line", { step: "zero", n: 1, text: "wrong step type" });
    source.emitRaw("truncated", "{oops");
    source.emit("truncated", { step: 0, after: "many" });
    source.emit("line", { step: 0, n: 2, text: "still here" });
    await screen.findByText(/still here/);
    expect(screen.queryByText(/wrong step type/)).toBeNull();
    expect(screen.queryByText(/Times stop after line/)).toBeNull();
    expect(source.closed).toBe(false);
  });

  it("an end frame closes the stream and reloads the plan", async () => {
    renderPage();
    const source = await opened();
    const calls = vi.mocked(fetch).mock.calls.length;
    source.emit("end", { status: "applied", outcome: "succeeded" });
    expect(source.closed).toBe(true);
    await waitFor(() => expect(vi.mocked(fetch).mock.calls.length).toBeGreaterThan(calls));
  });

  it("an end frame that does not parse still ends the stream", async () => {
    renderPage();
    const source = await opened();
    source.emitRaw("end", "garbage");
    expect(source.closed).toBe(true);
  });

  it("an end frame of the wrong shape still ends the stream", async () => {
    renderPage();
    const source = await opened();
    source.emit("end", { status: 3 });
    expect(source.closed).toBe(true);
  });
});
