// Spec 163 T005 (SC1, SC5, SC6): the page. An owner gets the five tabs and the sentence; anyone
// else gets Appearance and the owner-only note.
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import SettingsPage from "../app/routes/settings";

const getAuthzMe = vi.fn();
vi.mock("../app/lib/api", async (orig) => ({
  ...(await orig<typeof import("../app/lib/api")>()),
  getAuthzMe: (...a: unknown[]) => getAuthzMe(...a),
}));

beforeEach(() => {
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
  // Every other read fails: the sections say so, and the page names them.
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response("no", { status: 500 })),
  );
  getAuthzMe.mockReset();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderPage(url = "/settings") {
  const router = createMemoryRouter(
    [
      {
        id: "root",
        path: "/",
        loader: () => ({ theme: "system", assistantMode: "docked", csrf: "tok" }),
        element: null,
        children: [{ path: "settings", element: <SettingsPage /> }],
      },
    ],
    { initialEntries: [url] },
  );
  return render(<RouterProvider router={router} />);
}

describe("the settings page", () => {
  it("shows an owner five tabs and the sections of the first", async () => {
    getAuthzMe.mockResolvedValue({ settings: true });
    renderPage();
    const tabs = await screen.findAllByRole("tab");
    expect(tabs).toHaveLength(5);
    expect(screen.getByRole("heading", { name: "Settings", level: 1 })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Appearance" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Realm" })).toBeTruthy();
    expect(document.querySelector("[data-slot=settings-brief]")).not.toBeNull();
  });

  it("puts Agent keys under Access and opens it from ?open=agent-keys", async () => {
    getAuthzMe.mockResolvedValue({ settings: true });
    renderPage("/settings?open=agent-keys");
    const row = await screen.findByRole("button", { name: "Agent keys" });
    expect(row.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("tab", { name: /^Access/ }).getAttribute("aria-selected")).toBe("true");
  });

  it("shows a member who is not an owner Appearance and the owner-only note, with no tabs", async () => {
    getAuthzMe.mockResolvedValue({ settings: false });
    renderPage();
    await waitFor(() =>
      expect(document.querySelector("[data-slot=settings-owner-only]")).not.toBeNull(),
    );
    expect(screen.getByRole("heading", { name: "Appearance" })).toBeTruthy();
    expect(screen.queryByRole("tab")).toBeNull();
    expect(screen.queryByRole("tablist")).toBeNull();
    expect(document.querySelector("[data-slot=settings-brief]")).toBeNull();
  });
});
