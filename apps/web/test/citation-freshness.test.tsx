import { CitationChip } from "@infra-plane/ui/components/ds/citation-chip";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SentenceText } from "../app/components/qa-conversation";
import { resetFreshness } from "../app/lib/qa-freshness";
import type { SentenceView } from "../app/lib/qa-turn";

const sentence: SentenceView = {
  index: 0,
  text: "Restores take ten minutes [S1] and nightly [S2].",
  uncited: false,
  heading: false,
  provenance: null,
  citations: ["S1", "S2"].map((handle) => ({
    handle,
    source: "docs",
    title: `Runbook ${handle}`,
    snippet: `Snippet of ${handle}.`,
    ref: { locator: `loc-${handle}`, version: "v1", url: null },
    updatedAt: "2026-12-08T09:00:00Z",
    kind: "document" as const,
    level1: "pass" as const,
    level2: "pass" as const,
    level3: "supported" as const,
    level3Reason: null,
  })),
};

const entry = (handle: string, over: Record<string, unknown>) => ({
  handle,
  source: "docs",
  state: "fresh",
  cited: "v1",
  current: { known: true, version: "v1" },
  versionBasis: "exact",
  ...over,
});

const stubFetch = (impl: () => Promise<Response>) => {
  const f = vi.fn<typeof fetch>(impl);
  vi.stubGlobal("fetch", f);
  return f;
};
const json = (body: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(body), { status }));

const hoverChip = (name: RegExp) => userEvent.hover(screen.getByRole("button", { name }));

afterEach(() => {
  vi.unstubAllGlobals();
  resetFreshness();
});

describe("citation freshness in the hover card", () => {
  it("does not call the server until a card opens, then once per answer", async () => {
    const f = stubFetch(() => json([entry("S1", {}), entry("S2", {})]));
    render(<SentenceText sentence={sentence} answerId="ans-1" />);
    expect(f).not.toHaveBeenCalled();
    await hoverChip(/S1/);
    await waitFor(() => expect(f).toHaveBeenCalledTimes(1));
    expect(String(f.mock.calls[0]?.[0])).toBe("/api/qa/answers/ans-1/freshness");
    await userEvent.unhover(screen.getByRole("button", { name: /S1/ }));
    await hoverChip(/S2/);
    await waitFor(() => expect(screen.getByText("Snippet of S2.")).toBeTruthy());
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("shows the stale badge with both versions", async () => {
    stubFetch(() =>
      json([entry("S1", { state: "stale", current: { known: true, version: "v2" } })]),
    );
    render(<SentenceText sentence={sentence} answerId="ans-2" />);
    await hoverChip(/S1/);
    await waitFor(() => expect(screen.getByText(/v1 then, v2 now/)).toBeTruthy());
    expect(screen.getByText("v2")).toBeTruthy();
    expect(screen.getByText("v1")).toBeTruthy();
    expect(document.querySelector("[data-slot=stale-note]")).not.toBeNull();
  });

  it("shows version unknown when the source cannot report", async () => {
    stubFetch(() =>
      json([
        entry("S1", {
          state: "unknown",
          current: { known: false, reason: "unsupported" },
          versionBasis: "as-indexed",
        }),
      ]),
    );
    render(<SentenceText sentence={sentence} answerId="ans-3" />);
    await hoverChip(/S1/);
    await waitFor(() => expect(screen.getByText(/version unknown/)).toBeTruthy());
    expect(document.querySelector("[data-slot=stale-note]")).toBeNull();
  });

  it("shows nothing extra for a fresh citation, and as-of for a live one", async () => {
    stubFetch(() =>
      json([entry("S1", {}), entry("S2", { state: "as-of", cited: "2026-12-09T10:00:00Z" })]),
    );
    render(<SentenceText sentence={sentence} answerId="ans-4" />);
    await hoverChip(/S1/);
    await waitFor(() => expect(screen.getByText("Snippet of S1.")).toBeTruthy());
    await new Promise((r) => setTimeout(r, 20));
    expect(document.querySelector("[data-slot=stale-note]")).toBeNull();
    expect(document.querySelector("[data-slot=citation-freshness]")).toBeNull();
    await userEvent.unhover(screen.getByRole("button", { name: /S1/ }));
    await hoverChip(/S2/);
    await waitFor(() => expect(screen.getByText(/as of 2026-12-09T10:00:00Z/)).toBeTruthy());
  });

  it("keeps the chip usable when the call fails, with no error shown, and retries on a later open", async () => {
    let n = 0;
    const f = stubFetch(() =>
      ++n === 1
        ? json({ error: { code: "internal", message: "boom" } }, 500)
        : json([entry("S1", { state: "stale", current: { known: true, version: "v9" } })]),
    );
    render(<SentenceText sentence={sentence} answerId="ans-5" />);
    await hoverChip(/S1/);
    await waitFor(() => expect(screen.getByText("Snippet of S1.")).toBeTruthy());
    await waitFor(() => expect(f).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(document.querySelector("[data-slot=stale-note]")).toBeNull();
    await userEvent.unhover(screen.getByRole("button", { name: /S1/ }));
    await waitFor(() => expect(screen.queryByText("Snippet of S1.")).toBeNull());
    await hoverChip(/S1/);
    await waitFor(() => expect(screen.getByText(/v1 then, v9 now/)).toBeTruthy());
  });

  it("makes no request without an answer id", async () => {
    const f = stubFetch(() => json([]));
    render(<SentenceText sentence={sentence} />);
    await hoverChip(/S1/);
    await waitFor(() => expect(screen.getByText("Snippet of S1.")).toBeTruthy());
    expect(f).not.toHaveBeenCalled();
  });
});

describe("CitationChip freshness prop", () => {
  it("calls onOpen when the card opens", async () => {
    const onOpen = vi.fn();
    render(
      <CitationChip
        handle="S1"
        state="supported"
        snippet="x"
        source="s"
        version="v1"
        updatedAt="2026-12-08T09:00:00Z"
        openDelay={0}
        closeDelay={0}
        onOpen={onOpen}
      />,
    );
    await userEvent.hover(screen.getByRole("button", { name: /S1/ }));
    await waitFor(() => expect(onOpen).toHaveBeenCalledTimes(1));
  });
});
