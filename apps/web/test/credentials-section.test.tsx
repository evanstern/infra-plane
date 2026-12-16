// Spec 115: Settings → Credentials. The api module's credentials call is mocked; the view holds
// names, ids and times only.
import type { CredentialsView } from "@infra-plane/contracts";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import userEvent from "@testing-library/user-event";
import {
  CredentialsSection,
  credentialRowState,
} from "../app/components/settings/credentials-section";
import { sectionInShell } from "./settings-harness";

const getCredentials = vi.fn();
vi.mock("../app/lib/api", async (orig) => ({
  ...(await orig<typeof import("../app/lib/api")>()),
  getCredentials: (...a: unknown[]) => getCredentials(...a),
}));

// A block body: an arrow that returns the mock would hand vitest a teardown that calls it.
beforeEach(() => {
  getCredentials.mockReset();
});
afterEach(cleanup);

const show = async (view: CredentialsView) => {
  getCredentials.mockResolvedValue(view);
  const router = createMemoryRouter(
    [{ path: "*", element: sectionInShell("credentials", <CredentialsSection />) }],
    { initialEntries: ["/settings?open=credentials"] },
  );
  render(<RouterProvider router={router} />);
  await waitFor(() => expect(screen.queryByText("Loading…")).toBeNull());
};

const at = "2026-03-01T10:00:00.000Z";
const view: CredentialsView = {
  adapters: [
    {
      kind: "proxmox",
      adapter: "proxmox",
      mints: true,
      rootSource: "vaultwarden",
      rootName: "pve-root/token",
    },
    { kind: "github", adapter: "static", mints: false, rootSource: null, rootName: null },
  ],
  recent: [
    {
      id: "root@pam!ip-0a1b2c3d4e5f",
      kind: "proxmox",
      adapter: "proxmox",
      planId: "urn:infra-plane:plan:1",
      purpose: "vm.reboot on VM 9001",
      issuedAt: at,
      expiresAt: "2026-03-01T10:15:00.000Z",
      revokedAt: "2026-03-01T10:01:00.000Z",
      state: "revoked",
    },
    {
      id: "ghapp-0a1b2c3d4e5f",
      kind: "github",
      adapter: "github-app",
      planId: null,
      purpose: "open a pull request on example/infra",
      issuedAt: at,
      expiresAt: "2026-03-01T11:00:00.000Z",
      revokedAt: null,
      state: "revoke_failed",
    },
  ],
  readAt: at,
};

describe("Settings → Credentials", () => {
  it("lists each target on one line with what it has issued", async () => {
    await show(view);
    const rows = within(screen.getByRole("list", { name: "Credential adapters" })).getAllByRole(
      "listitem",
    );
    expect(rows).toHaveLength(2);
    expect(within(rows[0] as HTMLElement).getByText("Proxmox")).toBeTruthy();
    expect(within(rows[0] as HTMLElement).getByText("1 issued.")).toBeTruthy();
    expect(within(rows[1] as HTMLElement).getByText("1 issued.")).toBeTruthy();
    expect(within(rows[0] as HTMLElement).queryByText("vaultwarden: pve-root/token")).toBeNull();
  });

  it("words the next expiry", () => {
    const now = Date.parse(at);
    const issued = {
      ...view.recent[0],
      state: "issued" as const,
      kind: "proxmox",
    } as CredentialsView["recent"][number];
    const later = (days: number) => new Date(now + days * 86_400_000).toISOString();
    expect(
      credentialRowState(
        "proxmox",
        [
          { ...issued, expiresAt: later(23) },
          { ...issued, expiresAt: later(40) },
          { ...issued, expiresAt: later(-1) },
        ],
        now,
      ),
    ).toBe("3 issued, next expires in 23 days.");
    expect(credentialRowState("github", [], now)).toBe("None issued.");
  });

  it("keeps the adapter, the root source and the issued table in Details", async () => {
    const user = userEvent.setup();
    await show(view);
    const rows = within(screen.getByRole("list", { name: "Credential adapters" })).getAllByRole(
      "listitem",
    );
    await user.click(within(rows[0] as HTMLElement).getByRole("button", { name: "Details" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Short-lived, per action")).toBeTruthy();
    expect(within(dialog).getByText("vaultwarden: pve-root/token")).toBeTruthy();
    const table = within(dialog).getByRole("table", { name: "Recently issued credentials" });
    const body = within(table).getAllByRole("row").slice(1);
    expect(within(body[0] as HTMLElement).getByText("root@pam!ip-0a1b2c3d4e5f")).toBeTruthy();
    expect(
      within(body[0] as HTMLElement)
        .getByRole("link", { name: "vm.reboot on VM 9001" })
        .getAttribute("href"),
    ).toBe("/plans/urn%3Ainfra-plane%3Aplan%3A1");
    await user.click(within(dialog).getByRole("button", { name: "Close" }));
    await user.click(within(rows[1] as HTMLElement).getByRole("button", { name: "Details" }));
    const d2 = await screen.findByRole("dialog");
    expect(within(d2).getByText("Not used")).toBeTruthy();
    expect(within(d2).getByText(/Revoke failed, retrying/)).toBeTruthy();
  });

  it("says nothing was issued with the static defaults", async () => {
    await show({ ...view, recent: [] });
    await userEvent.click(screen.getAllByRole("button", { name: "Details" })[0] as HTMLElement);
    expect(await screen.findByText(/No credential has been issued/)).toBeTruthy();
  });

  it("says so when the credentials could not be loaded", async () => {
    getCredentials.mockRejectedValue(new Error("down"));
    const router = createMemoryRouter([{ path: "*", element: <CredentialsSection /> }], {
      initialEntries: ["/settings"],
    });
    render(<RouterProvider router={router} />);
    expect(await screen.findByText("The credentials could not be loaded.")).toBeTruthy();
  });
});
