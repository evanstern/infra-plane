// Spec 082: the Shares page grouped by instance, the instance page, the permission reason, Re-scan
// and Add a share. The API is mocked at the module edge; loader data is handed to the routes.
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AddShareForm,
  InstanceSummary,
  ShareEntriesTable,
} from "../app/components/storage/share-parts";
import SharesPage from "../app/routes/estate.shares";
import InstancePage from "../app/routes/estate.shares.$instance";
import { report, share } from "./storage-fixtures";

const rescanStorage = vi.fn();
const declareShare = vi.fn();
const removeDeclaredShare = vi.fn();
vi.mock("../app/lib/api", async (orig) => ({
  ...(await orig<typeof import("../app/lib/api")>()),
  rescanStorage: (...a: unknown[]) => rescanStorage(...a),
  declareShare: (...a: unknown[]) => declareShare(...a),
  removeDeclaredShare: (...a: unknown[]) => removeDeclaredShare(...a),
}));

beforeEach(() => {
  rescanStorage.mockReset().mockResolvedValue({ scannedAt: "x", instances: [] });
  declareShare.mockReset().mockResolvedValue({});
  removeDeclaredShare.mockReset().mockResolvedValue(undefined);
});
afterEach(cleanup);

const [instA, instB] = report().instances;
if (!instA || !instB) throw new Error("fixture");

const visible = {
  key: "share:nas-a/media",
  name: "media",
  visibility: "visible" as const,
  declared: null,
  disabled: false,
  note: null,
  version: null,
  share: share(),
  reason: null,
};
const hidden = {
  key: "share:nas-b/downloads",
  name: "downloads",
  visibility: "not-visible" as const,
  declared: "file" as const,
  disabled: false,
  note: "expected here",
  version: null,
  share: null,
  reason: {
    code: "no-read-access" as const,
    summary: "The read account infra-plane-ro lacks read access to downloads.",
    fix: "In DSM, give infra-plane-ro Read only.",
  },
};

/** Renders under a root loader and waits for it, as the route tree does. */
async function mount(router: ReturnType<typeof withRoot>) {
  const out = render(<RouterProvider router={router} />);
  await waitFor(() => expect(out.container.innerHTML).not.toBe(""));
  return out;
}

const withRoot = (element: React.ReactNode) =>
  createMemoryRouter([{ id: "root", path: "/", loader: () => ({ csrf: "tok-1" }), element }]);

describe("Shares page", () => {
  it("groups by instance, then its shares, with scan times and the reason of a hidden share", async () => {
    const Page = SharesPage as unknown as (p: { loaderData: unknown }) => React.ReactNode;
    const router = withRoot(
      <Page
        loaderData={{
          groups: [
            { instance: instA, note: null, stale: false, entries: [visible] },
            {
              instance: instB,
              note: "Only shares this account can read are listed.",
              stale: true,
              entries: [hidden],
            },
          ],
        }}
      />,
    );
    await mount(router);
    expect(screen.getByRole("heading", { name: "Shares", level: 1 })).toBeTruthy();
    const a = document.querySelector('[data-instance="nas-a"]') as HTMLElement;
    const b = document.querySelector('[data-instance="nas-b"]') as HTMLElement;
    expect(within(a).getByRole("link", { name: "media" })).toBeTruthy();
    expect(within(a).getByText(/Last scanned/)).toBeTruthy();
    expect(within(b).getByText("Not visible")).toBeTruthy();
    expect(within(b).getByText(/lacks read access/)).toBeTruthy();
    expect(within(b).getByText(/give infra-plane-ro Read only/)).toBeTruthy();
    expect(within(b).getByText("Only shares this account can read are listed.")).toBeTruthy();
    expect(within(b).getByText(/last scan failed/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Re-scan all" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Re-scan nas-a" })).toBeTruthy();
  });

  it("Re-scan calls the API for that instance", async () => {
    const Page = SharesPage as unknown as (p: { loaderData: unknown }) => React.ReactNode;
    await mount(
      withRoot(
        <Page
          loaderData={{ groups: [{ instance: instA, note: null, stale: false, entries: [] }] }}
        />,
      ),
    );
    await userEvent.click(screen.getByRole("button", { name: "Re-scan nas-a" }));
    await waitFor(() => expect(rescanStorage).toHaveBeenCalledWith("nas-a", "tok-1"));
    await userEvent.click(screen.getByRole("button", { name: "Re-scan all" }));
    await waitFor(() => expect(rescanStorage).toHaveBeenCalledWith(null, "tok-1"));
  });
});

describe("instance page", () => {
  it("shows the three-level breadcrumb and adds a share", async () => {
    const Page = InstancePage as unknown as (p: { loaderData: unknown }) => React.ReactNode;
    await mount(
      withRoot(
        <Page
          loaderData={{
            instance: "nas-b",
            shares: { instance: instB, note: null, stale: false, entries: [hidden] },
          }}
        />,
      ),
    );
    const crumbs = within(screen.getByRole("navigation", { name: "Breadcrumb" }));
    expect(crumbs.getAllByRole("link").map((l) => l.textContent)).toEqual([
      "Estate",
      "Shares",
      "nas-b",
    ]);
    await userEvent.type(screen.getByLabelText("Share name"), "archive");
    await userEvent.click(screen.getByRole("button", { name: "Add a share" }));
    await waitFor(() =>
      expect(declareShare).toHaveBeenCalledWith("nas-b", { name: "archive" }, "tok-1"),
    );
  });
});

describe("entries table actions", () => {
  it("disables a file declaration and removes an app one", async () => {
    const router = withRoot(
      <ShareEntriesTable
        instance="nas-b"
        entries={[hidden, { ...hidden, key: "k2", name: "archive", declared: "app", reason: null }]}
        onChanged={() => undefined}
      />,
    );
    await mount(router);
    await userEvent.click(
      screen.getByRole("button", { name: "Disable the declaration of downloads" }),
    );
    await waitFor(() =>
      expect(declareShare).toHaveBeenCalledWith(
        "nas-b",
        { name: "downloads", disabled: true },
        "tok-1",
      ),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Remove the declaration of archive" }),
    );
    await waitFor(() =>
      expect(removeDeclaredShare).toHaveBeenCalledWith("nas-b", "archive", "tok-1"),
    );
  });

  it("summary and form render alone", async () => {
    await mount(
      withRoot(
        <>
          <InstanceSummary instance={instA} note={null} stale={false} nowMs={0} />
          <AddShareForm instances={["nas-a"]} instance={null} onAdded={() => undefined} />
        </>,
      ),
    );
    expect(screen.getByText(/Reachable/)).toBeTruthy();
    expect(screen.getByLabelText("Instance")).toBeTruthy();
  });
});
