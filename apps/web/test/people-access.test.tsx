// Spec 113 D12: Settings → People and access, the check-access form, the agent-key tier field and
// the owner-only Settings page. The api module's authorization calls are mocked; nothing else is.
import type { AuthzOverview } from "@infra-plane/contracts";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CheckAccessForm,
  PeopleAccessCard,
  parseScope,
} from "../app/components/settings/people-access-section";

const createAuthzBinding = vi.fn();
const deleteAuthzBinding = vi.fn();
const checkAuthzAccess = vi.fn();
vi.mock("../app/lib/api", async (orig) => ({
  ...(await orig<typeof import("../app/lib/api")>()),
  createAuthzBinding: (...a: unknown[]) => createAuthzBinding(...a),
  updateAuthzBinding: vi.fn(),
  deleteAuthzBinding: (...a: unknown[]) => deleteAuthzBinding(...a),
  checkAuthzAccess: (...a: unknown[]) => checkAuthzAccess(...a),
}));

beforeEach(() => {
  for (const m of [createAuthzBinding, deleteAuthzBinding, checkAuthzAccess]) m.mockReset();
});
afterEach(cleanup);

const overview: AuthzOverview = {
  status: {
    engine: "cedar",
    enforcing: true,
    policySources: ["site.cedar"],
    policiesValid: true,
    policyErrors: [],
  },
  bindings: [
    {
      id: "b1",
      principal: { kind: "user", id: "sub-owner" },
      role: "owner",
      scope: "all",
      createdBy: "system",
      createdAt: "2026-01-01T00:00:00Z",
    },
    {
      id: "b2",
      principal: { kind: "user", id: "sub-media" },
      role: "operator",
      scope: ["stack:host-a/media"],
      createdBy: "system",
      createdAt: "2026-01-01T00:00:00Z",
    },
  ],
  people: [
    { subject: "sub-media", displayName: "Media", groups: [], lastSeenAt: "2026-01-01T00:00:00Z" },
  ],
  agentKeys: [],
};

describe("parseScope", () => {
  it("reads all, empty and a list of entity keys", () => {
    expect(parseScope("all")).toBe("all");
    expect(parseScope("")).toBe("all");
    expect(parseScope("vm:1, stack:h/s")).toEqual(["vm:1", "stack:h/s"]);
  });
});

describe("People and access", () => {
  it("shows the engine, the bindings with scope, and the people", () => {
    render(<PeopleAccessCard overview={overview} csrf="c" onChanged={() => {}} />);
    expect(document.querySelector("[data-slot=authz-status]")?.textContent).toContain("cedar");
    expect(document.querySelector("[data-slot=authz-status]")?.textContent).toContain("site.cedar");
    expect(screen.getByText("Owner of all")).toBeTruthy();
    expect(screen.getByText("Operator of stack:host-a/media")).toBeTruthy();
    expect(screen.getAllByText("Media").length).toBeGreaterThan(0);
  });

  it("adds a binding with a scope", async () => {
    createAuthzBinding.mockResolvedValue({});
    const changed = vi.fn();
    render(<PeopleAccessCard overview={overview} csrf="c" onChanged={changed} />);
    await userEvent.type(screen.getByLabelText("Subject, group or key id"), "sub-new");
    await userEvent.selectOptions(screen.getByLabelText("Access level"), "operator");
    await userEvent.clear(screen.getByLabelText("Covers"));
    await userEvent.type(screen.getByLabelText("Covers"), "vm:9003");
    await userEvent.click(screen.getByRole("button", { name: "Add binding" }));
    await waitFor(() => expect(changed).toHaveBeenCalled());
    expect(createAuthzBinding).toHaveBeenCalledWith(
      { principal: { kind: "user", id: "sub-new" }, role: "operator", scope: ["vm:9003"] },
      "c",
    );
  });

  it("removes a binding, and shows the refusal when it is the last owner", async () => {
    deleteAuthzBinding.mockRejectedValue(new Error("the last owner cannot be removed"));
    render(<PeopleAccessCard overview={overview} csrf="c" onChanged={() => {}} />);
    expect(screen.queryByRole("button", { name: "Remove binding for sub-owner" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Edit binding for sub-owner" }));
    await userEvent.click(screen.getByRole("button", { name: "Remove binding for sub-owner" }));
    expect((await screen.findByRole("alert")).textContent).toContain("last owner");
  });
});

describe("Check access", () => {
  it("asks without doing, and shows the decision and the reason", async () => {
    checkAuthzAccess.mockResolvedValue({
      decision: "deny",
      policyIds: [],
      reason: "no binding grants this",
    });
    render(<CheckAccessForm csrf="c" />);
    await userEvent.type(screen.getByLabelText("Principal id"), "sub-viewer");
    await userEvent.click(screen.getByRole("button", { name: "Check access" }));
    const out = await screen.findByRole("status");
    expect(out.textContent).toContain("Denied");
    expect(out.textContent).toContain("no binding grants this");
    expect(checkAuthzAccess).toHaveBeenCalledWith(
      { principal: { kind: "user", id: "sub-viewer" }, action: "change", resource: "estate" },
      "c",
    );
  });
});
