// Spec 034, T010: the top bar's Inbox count loads on the client, like the Plans count, from
// GET /api/inbox counts.total. A failed read leaves it null; a snooze, dismiss or undo reloads it.
import { act, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { INBOX_CHANGED_EVENT } from "../app/lib/api";
import { useInboxCount } from "../app/lib/shell-data";
import { createFakeInbox } from "./inbox-fixture";

function Count({ pathname }: { pathname: string }) {
  const count = useInboxCount(pathname);
  return <p data-testid="count">{count === null ? "none" : String(count)}</p>;
}

afterEach(() => vi.unstubAllGlobals());

describe("useInboxCount", () => {
  it("reads counts.total, which excludes snoozed and dismissed items", async () => {
    const fake = createFakeInbox();
    vi.stubGlobal("fetch", fake.fetch);
    render(<Count pathname="/estate" />);
    await waitFor(() => expect(screen.getByTestId("count").textContent).toBe("4"));
  });

  it("is null when the read fails, never 0", async () => {
    vi.stubGlobal("fetch", async () => new Response("nope", { status: 500 }));
    render(<Count pathname="/estate" />);
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.getByTestId("count").textContent).toBe("none");
  });

  it("reloads when the page changes and when the Inbox changes", async () => {
    const fake = createFakeInbox();
    vi.stubGlobal("fetch", fake.fetch);
    const { rerender } = render(<Count pathname="/estate" />);
    await waitFor(() => expect(screen.getByTestId("count").textContent).toBe("4"));
    fake.items.pop();
    rerender(<Count pathname="/plans" />);
    await waitFor(() => expect(screen.getByTestId("count").textContent).toBe("3"));
    fake.items.pop();
    act(() => {
      window.dispatchEvent(new Event(INBOX_CHANGED_EVENT));
    });
    await waitFor(() => expect(screen.getByTestId("count").textContent).toBe("2"));
  });
});
