// Spec 075 T012: the Updates page (by stack, filters, sources and the last read), the "Open bump PR"
// confirm card through the existing confirmation, the image.update evidence body and the stack
// page's Updates section. Release notes are shown as text only.
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StackUpdatesSection } from "../app/components/image-updates/stack-updates-section";
import { evidenceBodyFor } from "../app/components/inbox/evidence-bodies";
import { SIGNED_OUT } from "../app/lib/api";
import UpdatesPage, { handle } from "../app/routes/updates";
import { finding, MAJOR, MINOR, PATCH, source, updates } from "./image-updates-fixtures";
import { PLAN_ITEM } from "./inbox-fixture";
import { BASE, layoutData, renderAt } from "./stack-fixtures";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

type Loose = (props: { loaderData: unknown }) => React.ReactNode;
const Page = UpdatesPage as unknown as Loose;

function renderPage(loaderData: unknown, path = "/updates") {
  const router = createMemoryRouter(
    [
      {
        id: "root",
        path: "/",
        loader: () => ({ csrf: "csrf-token", operator: { displayName: "demo-operator" } }),
        HydrateFallback: () => null,
        children: [{ path: "updates", element: <Page loaderData={loaderData} /> }],
      },
    ],
    { initialEntries: [path] },
  );
  return render(<RouterProvider router={router} />);
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("Updates page", () => {
  it("declares its view and is not a top bar section", () => {
    expect(handle.view(undefined, { params: {}, ancestors: [] })).toMatchObject({
      key: "updates",
      name: "Updates",
    });
  });

  it("shows the sign-in card when signed out", async () => {
    renderPage(SIGNED_OUT);
    expect(await screen.findByRole("link", { name: "Sign in" })).toBeTruthy();
  });

  it("lists the updates by stack, major first, with each source's state and the last read", async () => {
    renderPage(updates());
    await screen.findByRole("heading", { name: "Updates", level: 1 });
    const stacks = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(stacks).toEqual(["docker-example-01/proxy", "docker-example-01/shop"]);
    const shop = screen.getByRole("region", { name: "docker-example-01/shop" });
    expect(
      within(shop)
        .getAllByRole("article")
        .map((a) => a.getAttribute("aria-label")),
    ).toEqual([
      "registry.example.internal/shop/web 4.2.0 to 5.0.0",
      "registry.example.internal/shop/worker 4.2.0 to 4.2.1",
    ]);
    expect(screen.getByText(/Last read/)).toBeTruthy();
    const sources = screen.getByRole("list", { name: "Sources" });
    expect(within(sources).getByText("demo")).toBeTruthy();
  });

  it("names a failed source with its error word and says its result is kept", async () => {
    renderPage(
      updates({ sources: [source({ state: "failed", error: "unreachable", stale: true })] }),
    );
    expect(await screen.findByText(/failed: unreachable \(last result kept\)/)).toBeTruthy();
  });

  it("marks the summary as the model's, names the model and links the notes", async () => {
    renderPage(updates());
    const card = await screen.findByRole("article", {
      name: "registry.example.internal/shop/web 4.2.0 to 5.0.0",
    });
    expect(within(card).getByText("Summary by the model (fake)")).toBeTruthy();
    expect(within(card).getByText(/Breaking: the \/v1 API is removed/)).toBeTruthy();
    const link = within(card).getByRole("link", { name: "Release notes" });
    expect(link.getAttribute("href")).toBe(
      "https://notes.example.internal/shop/web/releases/5.0.0",
    );
  });

  it("shows the raw notes cut without a summary, and says so without notes", async () => {
    renderPage(
      updates({
        findings: [
          PATCH,
          finding({ id: "x@1", image: "x", notes: { text: null, url: null }, summary: null }),
        ],
      }),
    );
    const patch = await screen.findByRole("article", {
      name: "registry.example.internal/shop/worker 4.2.0 to 4.2.1",
    });
    expect(within(patch).getByText("Release notes (cut)")).toBeTruthy();
    const none = screen.getByRole("article", { name: "x 4.2.0 to 5.0.0" });
    expect(within(none).getByText(/No release notes/)).toBeTruthy();
  });

  it("renders release notes as text, never as markup, and follows only http(s) links", async () => {
    const hostile = finding({
      summary: null,
      notes: { text: '<img src=x onerror="alert(1)"> **bold**', url: "javascript:alert(1)" },
    });
    const { container } = renderPage(updates({ findings: [hostile] }));
    await screen.findByRole("article");
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByText(/<img src=x/)).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Release notes" })).toBeNull();
  });

  it("offers Open bump PR only where there is no proposal, and Review pull request where there is", async () => {
    renderPage(updates());
    const major = await screen.findByRole("article", {
      name: "registry.example.internal/shop/web 4.2.0 to 5.0.0",
    });
    expect(within(major).getByRole("button", { name: "Open bump PR" })).toBeTruthy();
    const minor = screen.getByRole("article", {
      name: "registry.example.internal/mirror/caddy 2.7 to 2.8",
    });
    expect(within(minor).queryByRole("button", { name: "Open bump PR" })).toBeNull();
    const review = within(minor).getByRole("link", { name: "Review pull request" });
    expect(review.getAttribute("href")).toBe("https://forge.example.internal/owner/repo/pull/12");
  });

  it("filters by update type and by source", async () => {
    renderPage(
      updates({
        findings: [MAJOR, MINOR, finding({ ...PATCH, sourceIds: ["bot"] })],
        sources: [source(), source({ id: "bot", adapter: "renovate-pr" })],
      }),
    );
    await screen.findByRole("heading", { name: "Updates", level: 1 });
    expect(screen.getAllByRole("article")).toHaveLength(3);
    await userEvent.selectOptions(screen.getByLabelText("Update type"), "major");
    expect(screen.getAllByRole("article")).toHaveLength(1);
    await userEvent.selectOptions(screen.getByLabelText("Update type"), "");
    await userEvent.selectOptions(screen.getByLabelText("Source"), "bot");
    expect(screen.getAllByRole("article")).toHaveLength(1);
    await userEvent.selectOptions(screen.getByLabelText("Update type"), "major");
    expect(screen.getByText("No update matches the filters.")).toBeTruthy();
  });

  it("marks the update the Inbox item named", async () => {
    renderPage(updates(), `/updates?update=${encodeURIComponent(MAJOR.id)}`);
    const articles = await screen.findAllByRole("article");
    const current = articles.filter((a) => a.getAttribute("aria-current") === "true");
    expect(current.map((a) => a.getAttribute("aria-label"))).toEqual([
      "registry.example.internal/shop/web 4.2.0 to 5.0.0",
    ]);
  });

  it("says where to configure a source when there is none", async () => {
    renderPage(updates({ findings: [], sources: [], lastCheck: null }));
    expect(await screen.findByText(/IP_IMAGE_UPDATES_FILE/)).toBeTruthy();
  });

  it("says so before the first read", async () => {
    renderPage(updates({ findings: [], lastCheck: null }));
    expect(await screen.findByText(/No read has run yet/)).toBeTruthy();
    expect(screen.getByText("No source reports an update.")).toBeTruthy();
  });
});

describe("Open bump PR", () => {
  const ANSWER = "urn:infra-plane:answer:a1";
  const pending = {
    id: "c-1",
    operation: "image_open_bump_pr",
    summary:
      "Open a draft pull request against example/infra (main) that bumps registry.example.internal/shop/web from 4.2.0 to 5.0.0 in 1 file",
    records: [{ kind: "pull-request", id: "example/infra#new", label: "Bump web", state: "draft" }],
    reasonRequired: false,
    state: "pending",
    expiresAt: "2099-01-01T00:00:00.000Z",
    reason: null,
    canUndo: false,
    settledAt: null,
    note: "A draft pull request is opened and the forge's review decides it.",
    diff: {
      left: { label: "main", handle: "shop/compose.yaml", asOf: "2026-12-12T08:00:00.000Z" },
      right: { label: "proposed", handle: "shop/compose.yaml", asOf: "2026-12-12T08:00:00.000Z" },
      lines: [
        {
          sign: "-",
          key: "L3",
          value: "    image: registry.example.internal/shop/web:4.2.0",
          text: "-    image: registry.example.internal/shop/web:4.2.0",
        },
        {
          sign: "+",
          key: "L3",
          value: "    image: registry.example.internal/shop/web:5.0.0",
          text: "+    image: registry.example.internal/shop/web:5.0.0",
        },
      ],
      unchanged: 3,
    },
  };

  it("shows the diff in the confirm card and nothing is written until it is confirmed", async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const key = `${init?.method ?? "GET"} ${String(input)}`;
        calls.push(key);
        if (key === `POST /api/image-updates/${encodeURIComponent(MAJOR.id)}/bump`) {
          return json({ answerId: ANSWER, confirmation: pending });
        }
        if (key.endsWith("/confirm")) {
          return json({
            ...pending,
            state: "confirmed",
            settledAt: "2026-12-12T09:00:00.000Z",
            link: {
              href: "https://forge.example.internal/example/infra/pull/1",
              label: "Pull request #1",
            },
          });
        }
        return json({ error: { code: "not-found", message: "no" } }, 404);
      }),
    );
    renderPage(updates());
    const major = await screen.findByRole("article", {
      name: "registry.example.internal/shop/web 4.2.0 to 5.0.0",
    });
    await userEvent.click(within(major).getByRole("button", { name: "Open bump PR" }));
    expect(await within(major).findByText(/shop\/web:5\.0\.0/)).toBeTruthy();
    expect(within(major).getByText(/shop\/web:4\.2\.0/)).toBeTruthy();
    expect(calls.filter((c) => c.endsWith("/confirm"))).toEqual([]);
    await userEvent.click(within(major).getByRole("button", { name: /confirm/i }));
    await waitFor(() => expect(calls.some((c) => c.endsWith("/confirm"))).toBe(true));
    expect(await within(major).findByRole("link", { name: /Pull request #1/ })).toBeTruthy();
  });

  it("says why the card could not be prepared", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        json(
          { error: { code: "bad-input", message: "this update already has a pull request" } },
          400,
        ),
      ),
    );
    renderPage(updates());
    const major = await screen.findByRole("article", {
      name: "registry.example.internal/shop/web 4.2.0 to 5.0.0",
    });
    await userEvent.click(within(major).getByRole("button", { name: "Open bump PR" }));
    expect(await within(major).findByRole("alert")).toBeTruthy();
    expect(within(major).getByRole("button", { name: "Open bump PR" })).toBeTruthy();
  });
});

describe("image.update evidence body", () => {
  const item = { ...PLAN_ITEM, id: `image.update:${MAJOR.id}`, kind: "image.update" };
  const stub = (view: unknown, status = 200) =>
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => json(view, status)),
    );

  const inRouter = (ui: React.ReactNode) =>
    render(
      <RouterProvider
        router={createMemoryRouter([{ path: "/", element: ui }], { initialEntries: ["/"] })}
      />,
    );

  it("is registered for image.update", () => {
    expect(evidenceBodyFor("image.update")).not.toBeNull();
  });

  it("shows the tags, the type, the stacks, the marked summary with its link and the proposal", async () => {
    stub(finding({ proposal: MINOR.proposal, canBump: false }));
    const Body = evidenceBodyFor("image.update");
    if (!Body) throw new Error("no body");
    inRouter(<Body item={item} />);
    expect(await screen.findByText("4.2.0 → 5.0.0")).toBeTruthy();
    expect(screen.getByText("major")).toBeTruthy();
    expect(screen.getByRole("link", { name: "docker-example-01/shop" }).getAttribute("href")).toBe(
      `/estate/stacks/${encodeURIComponent("docker-example-01/shop")}`,
    );
    expect(screen.getByText("Summary by the model (fake)")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Release notes" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Review pull request" })).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Open on the Updates page" }).getAttribute("href"),
    ).toBe(`/updates?update=${encodeURIComponent(MAJOR.id)}`);
  });

  it("says when the update is gone and when it cannot be read", async () => {
    stub({ error: { code: "not-found", message: "no" } }, 404);
    const Body = evidenceBodyFor("image.update");
    if (!Body) throw new Error("no body");
    const first = inRouter(<Body item={item} />);
    await screen.findByText(/no longer reported/);
    first.unmount();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Promise.reject(new Error("boom"))),
    );
    inRouter(<Body item={item} />);
    await screen.findByText(/could not be read/);
  });
});

describe("stack page Updates section", () => {
  const inRouter = (ui: React.ReactNode) =>
    render(
      <RouterProvider
        router={createMemoryRouter([{ path: "/", element: ui }], { initialEntries: ["/"] })}
      />,
    );

  it("lists the stack's pending updates with their next action", () => {
    inRouter(<StackUpdatesSection updates={[MAJOR, PATCH]} />);
    const list = screen.getByRole("list", { name: "Pending image updates" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
    expect(
      within(list).getAllByRole("link", { name: "Open bump PR" })[0]?.getAttribute("href"),
    ).toBe(`/updates?update=${encodeURIComponent(MAJOR.id)}`);
    expect(screen.getByRole("link", { name: "All updates" }).getAttribute("href")).toBe("/updates");
  });

  it("says so when none is pending", () => {
    inRouter(<StackUpdatesSection updates={[]} />);
    expect(screen.getByText("No image update is pending for this stack.")).toBeTruthy();
  });
});

describe("stack page with image updates", () => {
  it("shows the Updates section on the Overview where a source is configured", async () => {
    renderAt(BASE, { ...layoutData(), updates: [MAJOR] } as ReturnType<typeof layoutData>);
    const section = await screen.findByRole("heading", { name: "Updates", level: 2 });
    expect(section).toBeTruthy();
    expect(screen.getByRole("list", { name: "Pending image updates" })).toBeTruthy();
  });

  it("leaves the section out where no source is configured", async () => {
    renderAt(BASE, { ...layoutData(), updates: null } as ReturnType<typeof layoutData>);
    await screen.findByRole("heading", { name: "Containers", level: 2 });
    expect(screen.queryByRole("heading", { name: "Updates", level: 2 })).toBeNull();
  });
});
