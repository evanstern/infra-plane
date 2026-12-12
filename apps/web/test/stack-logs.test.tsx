// Spec 044, T020: the Logs tab of a stack: workload filter, tail 200, search with the 5,000-line
// note, Follow and Stop through the event stream, and the stream ending on leaving the page.
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import StackLogsTab from "../app/routes/estate.stacks.$stack.logs";
import { BASE, layoutData, renderAt } from "./stack-fixtures";

const renderLogs = (path: string) =>
  renderAt(path, layoutData(), [{ path: "logs", element: <StackLogsTab /> }]);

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
  emit(type: string, data: unknown) {
    this.listeners.get(type)?.(new MessageEvent(type, { data: JSON.stringify(data) }));
  }
}

const line = (n: number, workloadId = "web") => ({
  at: `2026-12-11T10:00:${String(n).padStart(2, "0")}Z`,
  workloadId,
  stream: "stdout",
  text: `request ${n} served`,
});

describe("Logs tab", () => {
  const logPage = (lines: ReturnType<typeof line>[], searchedLines = lines.length) => ({
    lines,
    truncated: false,
    searchedLines,
  });

  beforeEach(() => {
    FakeEventSource.last = null;
    vi.stubGlobal("EventSource", FakeEventSource);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json(logPage([line(1), line(2)]))),
    );
  });

  it("reads the last 200 lines of the first workload", async () => {
    renderLogs(`${BASE}/logs`);
    await screen.findByText("request 2 served");
    const url = String(vi.mocked(fetch).mock.calls[0]?.[0]);
    expect(url).toBe("/api/runtime/hosts/docker-example-01/workloads/web/logs?tail=200");
    expect(screen.getByRole("log", { name: /demo-shop-web/ })).toBeTruthy();
  });

  it("switches workload from the filter", async () => {
    renderLogs(`${BASE}/logs`);
    const user = userEvent.setup();
    await screen.findByText("request 2 served");
    await user.selectOptions(screen.getByLabelText("Workload"), "db");
    await waitFor(() =>
      expect(String(vi.mocked(fetch).mock.calls.at(-1)?.[0])).toBe(
        "/api/runtime/hosts/docker-example-01/workloads/db/logs?tail=200",
      ),
    );
  });

  it("searches, and says the search covers at most the last 5,000 lines", async () => {
    renderLogs(`${BASE}/logs`);
    const user = userEvent.setup();
    await screen.findByText("request 2 served");
    expect(screen.getByText(/last 5,000 lines/)).toBeTruthy();
    await user.type(screen.getByRole("searchbox", { name: "Search logs" }), "served");
    await user.click(screen.getByRole("button", { name: "Search" }));
    await waitFor(() =>
      expect(String(vi.mocked(fetch).mock.calls.at(-1)?.[0])).toContain("q=served"),
    );
  });

  it("follows: appends streamed lines; Stop closes the stream", async () => {
    renderLogs(`${BASE}/logs`);
    const user = userEvent.setup();
    await screen.findByText("request 2 served");
    await user.click(screen.getByRole("button", { name: "Follow" }));
    const source = FakeEventSource.last;
    expect(source?.url).toBe("/api/runtime/hosts/docker-example-01/workloads/web/logs/stream");
    source?.emit("line", line(3));
    await screen.findByText("request 3 served");
    await user.click(screen.getByRole("button", { name: "Stop" }));
    expect(source?.closed).toBe(true);
    expect(screen.getByRole("button", { name: "Follow" })).toBeTruthy();
  });

  it("ends the stream on leaving the page", async () => {
    const router = renderLogs(`${BASE}/logs`);
    const user = userEvent.setup();
    await screen.findByText("request 2 served");
    await user.click(screen.getByRole("button", { name: "Follow" }));
    const source = FakeEventSource.last;
    await router.navigate(BASE);
    await waitFor(() => expect(source?.closed).toBe(true));
  });

  it("says when the stream ends or fails", async () => {
    renderLogs(`${BASE}/logs`);
    const user = userEvent.setup();
    await screen.findByText("request 2 served");
    await user.click(screen.getByRole("button", { name: "Follow" }));
    FakeEventSource.last?.emit("error", { code: "runtime.unreachable" });
    await screen.findByText(/stream ended/i);
    expect(screen.getByRole("button", { name: "Follow" })).toBeTruthy();
  });

  it("an end frame closes the stream with no reason shown", async () => {
    renderLogs(`${BASE}/logs`);
    const user = userEvent.setup();
    await screen.findByText("request 2 served");
    await user.click(screen.getByRole("button", { name: "Follow" }));
    const source = FakeEventSource.last;
    source?.emit("end", {});
    await screen.findByText("The stream ended.");
    expect(source?.closed).toBe(true);
    expect(screen.getByRole("button", { name: "Follow" })).toBeTruthy();
  });

  it("an end or error frame that is not JSON still ends the stream, with no reason", async () => {
    renderLogs(`${BASE}/logs`);
    const user = userEvent.setup();
    await screen.findByText("request 2 served");
    await user.click(screen.getByRole("button", { name: "Follow" }));
    const source = FakeEventSource.last;
    source?.listeners.get("end")?.(new MessageEvent("end", { data: "garbage" }));
    await screen.findByText("The stream ended.");
    expect(source?.closed).toBe(true);
  });

  it("skips a line frame that is not JSON or does not match, and keeps following", async () => {
    renderLogs(`${BASE}/logs`);
    const user = userEvent.setup();
    await screen.findByText("request 2 served");
    await user.click(screen.getByRole("button", { name: "Follow" }));
    const source = FakeEventSource.last;
    source?.listeners.get("line")?.(new MessageEvent("line", { data: "{nope" }));
    source?.emit("line", { text: 5 });
    source?.emit("line", line(4));
    await screen.findByText("request 4 served");
    expect(source?.closed).toBe(false);
  });
});
