// Spec 164 T003 (SC2): Agent keys are one line each (name, tier and last use in words); the prefix,
// the servers and repos, the tier change and Revoke are in Edit.
import type { AgentKeyView } from "@infra-plane/contracts";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AgentKeysSection } from "../app/components/settings/agent-keys-section";
import { sectionInShell } from "./settings-harness";

const listAgentKeys = vi.fn();
const revokeAgentKey = vi.fn();
const setAgentKeyTier = vi.fn();
vi.mock("../app/lib/api", async (orig) => ({
  ...(await orig<typeof import("../app/lib/api")>()),
  listAgentKeys: (...a: unknown[]) => listAgentKeys(...a),
  revokeAgentKey: (...a: unknown[]) => revokeAgentKey(...a),
  setAgentKeyTier: (...a: unknown[]) => setAgentKeyTier(...a),
}));

beforeEach(() => {
  for (const m of [listAgentKeys, revokeAgentKey, setAgentKeyTier]) m.mockReset();
});
afterEach(cleanup);

const key = (over: Partial<AgentKeyView>): AgentKeyView =>
  ({
    id: "k1",
    name: "ci-agent",
    prefix: "ipk_abc",
    createdAt: "2026-03-01T10:00:00.000Z",
    lastUsedAt: new Date(Date.now() - 2 * 3_600_000).toISOString(),
    revokedAt: null,
    upstreams: ["wiki"],
    prRepos: [],
    tier: "read-only",
    ...over,
  }) as AgentKeyView;

async function show(keys: AgentKeyView[]) {
  listAgentKeys.mockResolvedValue(keys);
  const router = createMemoryRouter(
    [{ path: "*", element: sectionInShell("agent-keys", <AgentKeysSection />) }],
    { initialEntries: ["/settings?open=agent-keys"] },
  );
  render(<RouterProvider router={router} />);
  await waitFor(() => expect(screen.queryByText("Loading…")).toBeNull());
  return screen.findByRole("list", { name: "Agent keys" });
}

describe("Agent keys rows", () => {
  it("shows the name, the tier and the last use in words, and only Edit", async () => {
    const list = await show([
      key({}),
      key({ id: "k2", name: "old", revokedAt: "2026-03-02T00:00:00Z" }),
    ]);
    const rows = within(list).getAllByRole("listitem");
    expect(within(rows[0] as HTMLElement).getByText("ci-agent")).toBeTruthy();
    expect(within(rows[0] as HTMLElement).getByText(/^Tier read-only, last used 2h/)).toBeTruthy();
    expect(within(rows[1] as HTMLElement).getByText("Revoked")).toBeTruthy();
    expect(within(list).queryByRole("button", { name: /Revoke/ })).toBeNull();
    expect(within(list).queryByText("ipk_abc")).toBeNull();
    expect(within(list).queryByRole("combobox")).toBeNull();
  });

  it("keeps the prefix, servers, tier change and Revoke in Edit", async () => {
    const user = userEvent.setup();
    revokeAgentKey.mockResolvedValue(undefined);
    setAgentKeyTier.mockResolvedValue(undefined);
    const list = await show([key({})]);
    await user.click(within(list).getByRole("button", { name: "Edit ci-agent" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("ipk_abc")).toBeTruthy();
    expect(within(dialog).getByText("wiki")).toBeTruthy();
    expect(within(dialog).getByText("all allowed")).toBeTruthy();
    await user.selectOptions(within(dialog).getByLabelText("Tier of ci-agent"), "reversible");
    await waitFor(() => expect(setAgentKeyTier).toHaveBeenCalledWith("k1", "reversible", null));
    await user.click(within(dialog).getByRole("button", { name: "Revoke ci-agent" }));
    await waitFor(() => expect(revokeAgentKey).toHaveBeenCalledWith("k1", null));
  });
});
