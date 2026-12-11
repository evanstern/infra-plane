import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { ApiError, isSignedOut, loadSignedIn, SIGNED_OUT } from "../app/lib/api";
import AuditPage from "../app/routes/audit";
import ConversationsPage from "../app/routes/conversations";
import InventoryPage from "../app/routes/estate";
import VmDetailPage from "../app/routes/estate.vms.$vmid";
import PlansPage from "../app/routes/plans";
import PlanPage from "../app/routes/plans.$id";
import TimelinePage from "../app/routes/timeline";

describe("loadSignedIn", () => {
  it("returns the loader's value on success", async () => {
    expect(await loadSignedIn(async () => ({ ok: 1 }))).toEqual({ ok: 1 });
  });

  it("returns SIGNED_OUT for an ApiError with status 401", async () => {
    const result = await loadSignedIn(async () => {
      throw new ApiError("Request failed (401): Sign-in is required.", 401, "unauthenticated");
    });
    expect(result).toBe(SIGNED_OUT);
    expect(isSignedOut(result)).toBe(true);
  });

  it.each([403, 500])("rethrows an ApiError with status %i", async (status) => {
    const err = new ApiError(`Request failed (${status})`, status, null);
    await expect(
      loadSignedIn(async () => {
        throw err;
      }),
    ).rejects.toBe(err);
  });

  it("rethrows a plain Error", async () => {
    const err = new Error("boom");
    await expect(
      loadSignedIn(async () => {
        throw err;
      }),
    ).rejects.toBe(err);
  });
});

describe("route default exports given SIGNED_OUT", () => {
  const routes = [
    ["inventory", InventoryPage],
    ["vms.$vmid", VmDetailPage],
    ["plans", PlansPage],
    ["plans.$id", PlanPage],
    ["audit", AuditPage],
    ["timeline", TimelinePage],
    ["conversations", ConversationsPage],
  ] as const;

  it.each(routes)("%s renders the Sign in card", (_name, Page) => {
    const Component = Page as unknown as (props: { loaderData: unknown }) => React.ReactNode;
    render(
      <MemoryRouter>
        <Component loaderData={SIGNED_OUT} />
      </MemoryRouter>,
    );
    const link = screen.getByRole("link", { name: "Sign in" });
    expect(link.getAttribute("href")).toBe("/auth/sign-in");
  });
});
