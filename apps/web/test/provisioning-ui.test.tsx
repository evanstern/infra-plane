// Spec 076 T012: the New VM form (profile fields, pickers, Preview, "Open draft PR" and its confirm
// card), the templates section with clone lineage, the proposal page and the vm.proposal evidence
// body, the tree's "New VM" and the view handles. The API is stubbed; no forge, tool or host is
// contacted.
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { evidenceBodyFor } from "../app/components/inbox/evidence-bodies";
import { TemplatesSection } from "../app/components/provisioning/templates-section";
import { EstateTree } from "../app/components/shell/estate-tree";
import { SIGNED_OUT } from "../app/lib/api";
import { buildEstateTree } from "../app/lib/tree";
import VmProposalPage, { handle as proposalHandle } from "../app/routes/estate.vms.proposals.$id";
import ProvisionPage, { handle as provisionHandle } from "../app/routes/provision";
import { PLAN_ITEM } from "./inbox-fixture";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

type Loose = (props: { loaderData: unknown }) => React.ReactNode;

function renderRoute(Page: Loose, loaderData: unknown, path: string, pattern: string) {
  const router = createMemoryRouter(
    [
      {
        id: "root",
        path: "/",
        loader: () => ({ csrf: "csrf-token", operator: { displayName: "demo-operator" } }),
        HydrateFallback: () => null,
        children: [
          { path: pattern, element: <Page loaderData={loaderData} /> },
          { path: "plans/:id", element: <p>the plan page</p> },
          { path: "inbox", element: <p>the inbox</p> },
        ],
      },
    ],
    { initialEntries: [path] },
  );
  return render(<RouterProvider router={router} />);
}

const field = (over: Record<string, unknown>) => ({
  field: { help: "", required: true, ...over },
  options: null,
});
const PROFILE = {
  id: "demo-vm",
  label: "Demo VM",
  workspace: "compute",
  repo: "example/infra",
  base: "main",
  path: "vms/{name}.tf",
  format: "hcl",
  hasCloudInit: true,
  available: true,
  unavailableReason: null,
  fields: [
    field({ name: "name", type: "string", label: "Name" }),
    {
      field: {
        name: "node",
        type: "enum",
        label: "Node",
        help: "",
        required: true,
        enum: { source: "hv:nodes", values: [] },
      },
      options: ["node-a", "node-b"],
    },
    field({ name: "cores", type: "int", label: "Cores", default: 2, min: 1, max: 8 }),
  ],
};
const profiles = (over: Record<string, unknown> = {}) => ({
  profiles: [{ ...PROFILE, ...over }],
});

const summary = (changes: { addr: string; action: string }[]) => ({
  counts: {
    add: changes.filter((c) => c.action === "create").length,
    change: changes.filter((c) => c.action === "update").length,
    destroy: changes.filter((c) => c.action === "delete").length,
    replace: changes.filter((c) => c.action === "replace").length,
  },
  changes,
  risky: changes.some((c) => c.action === "delete" || c.action === "replace"),
});
const PREVIEW = {
  profile: "demo-vm",
  name: "web-a",
  file: {
    path: "vms/web-a.tf",
    content: 'resource "fake_vm" "web-a" {\n  cores = 2\n}\n',
    sha256: "a".repeat(64),
  },
  cloudInit: {
    path: "templates/cloud-init.yaml.tmpl",
    content: 'hostname: "web-a"\nkey: "{{secret:ops_public_key}}"\n',
    sha256: "b".repeat(64),
  },
  speculative: {
    state: "planned",
    summary: summary([{ addr: "fake_vm.web-a", action: "create" }]),
  },
  outside: [],
};

const ANSWER = "urn:infra-plane:answer:a1";
const CARD = {
  id: "c-1",
  operation: "vm_propose",
  summary: "Open a draft pull request that adds the VM web-a (profile demo-vm) at vms/web-a.tf",
  records: [{ kind: "pull-request", id: "demo-vm#new", label: "Add VM web-a", state: "draft" }],
  reasonRequired: false,
  state: "pending",
  expiresAt: "2099-01-01T00:00:00.000Z",
  reason: null,
  canUndo: false,
  settledAt: null,
  note: "Speculative plan: 1 to add, 0 to change, 0 to destroy.",
  diff: {
    left: { label: "base", handle: "vms/web-a.tf", asOf: "2026-12-12T08:00:00.000Z" },
    right: { label: "proposed", handle: "vms/web-a.tf", asOf: "2026-12-12T08:00:00.000Z" },
    lines: [{ sign: "+", key: "L1", value: "cores = 2", text: "+cores = 2" }],
    unchanged: 0,
  },
};

const Provision = ProvisionPage as unknown as Loose;
const fill = async () => {
  await userEvent.type(screen.getByLabelText("Name"), "web-a");
  await userEvent.selectOptions(screen.getByLabelText("Node"), "node-a");
};

describe("New VM form", () => {
  it("declares its view and shows the sign-in card when signed out", async () => {
    expect(provisionHandle.view(undefined, { params: {}, ancestors: [] })).toMatchObject({
      key: "provision",
      name: "New VM",
    });
    renderRoute(Provision, SIGNED_OUT, "/provision", "provision");
    expect(await screen.findByRole("link", { name: "Sign in" })).toBeTruthy();
  });

  it("renders the profile's fields with pickers and preselects the node the page asked for", async () => {
    renderRoute(Provision, profiles(), "/provision?node=node-b", "provision");
    await screen.findByRole("form", { name: "New VM" });
    expect((screen.getByLabelText("Node") as HTMLSelectElement).value).toBe("node-b");
    expect(
      within(screen.getByLabelText("Node"))
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["Choose...", "node-a", "node-b"]);
    expect((screen.getByLabelText("Cores") as HTMLInputElement).value).toBe("2");
    expect(screen.getByText(/vms\/\{name\}\.tf to example\/infra/)).toBeTruthy();
  });

  it("says where to configure a profile when there is none", async () => {
    renderRoute(Provision, { profiles: [] }, "/provision", "provision");
    expect(await screen.findByText(/docs\/provisioning\.md/)).toBeTruthy();
  });

  it("names a profile that is unavailable and disables Preview", async () => {
    renderRoute(
      Provision,
      profiles({
        available: false,
        unavailableReason: "the template templates/vm.tf.tmpl is missing on main of example/infra",
      }),
      "/provision",
      "provision",
    );
    expect(await screen.findByText(/templates\/vm\.tf\.tmpl is missing/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Preview" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it("asks for required values before it asks the server", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    renderRoute(Provision, profiles(), "/provision", "provision");
    await userEvent.click(await screen.findByRole("button", { name: "Preview" }));
    expect(screen.getAllByText("A value is required")).toHaveLength(2);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("previews the plan counts, the file and the cloud-init, and sends typed values", async () => {
    const bodies: unknown[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        if (String(input) === "/api/provisioning/preview") {
          bodies.push(JSON.parse(String(init?.body)));
          return json(PREVIEW);
        }
        return json({ error: { code: "not-found", message: "no" } }, 404);
      }),
    );
    renderRoute(Provision, profiles(), "/provision", "provision");
    await screen.findByRole("form", { name: "New VM" });
    await fill();
    await userEvent.click(screen.getByRole("button", { name: "Preview" }));
    const preview = await screen.findByRole("region", { name: "Preview" });
    expect(bodies).toEqual([
      { profile: "demo-vm", values: { name: "web-a", node: "node-a", cores: 2 } },
    ]);
    expect(within(preview).getByText("1 to add, 0 to change, 0 to destroy")).toBeTruthy();
    expect(within(preview).getByText("fake_vm.web-a")).toBeTruthy();
    expect(within(preview).getByText(/resource "fake_vm" "web-a"/)).toBeTruthy();
    expect(within(preview).getByText(/\{\{secret:ops_public_key\}\}/)).toBeTruthy();
    expect(within(preview).getByText("Cloud-init preview (read only)")).toBeTruthy();
    // Changing a value clears the preview, so what is shown is what would be opened.
    await userEvent.type(screen.getByLabelText("Name"), "x");
    expect(screen.queryByRole("region", { name: "Preview" })).toBeNull();
  });

  it("shows a change outside the new file in amber and says opening needs a reason", async () => {
    const outside = [{ addr: "fake_vm.old", action: "delete" }];
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        json({
          ...PREVIEW,
          speculative: {
            state: "planned",
            summary: summary([{ addr: "fake_vm.web-a", action: "create" }, ...outside]),
          },
          outside,
        }),
      ),
    );
    renderRoute(Provision, profiles(), "/provision", "provision");
    await screen.findByRole("form", { name: "New VM" });
    await fill();
    await userEvent.click(screen.getByRole("button", { name: "Preview" }));
    const note = await screen.findByRole("status");
    expect(note.textContent).toMatch(/also changes 1 resource outside the new file/);
    expect(within(note).getByText("destructive")).toBeTruthy();
    expect(note.textContent).toContain("delete fake_vm.old");
    expect(document.querySelector('tr[data-outside="true"]')?.textContent).toContain("fake_vm.old");
  });

  it("a failed speculative plan blocks Open draft PR and names the error word", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        json({ ...PREVIEW, speculative: { state: "failed", errorWord: "locked" } }),
      ),
    );
    renderRoute(Provision, profiles(), "/provision", "provision");
    await screen.findByRole("form", { name: "New VM" });
    await fill();
    await userEvent.click(screen.getByRole("button", { name: "Preview" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(
      /speculative plan failed \(locked\)/,
    );
    expect(
      (screen.getByRole("button", { name: "Open draft PR" }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it("names the field the server refused", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        json(
          {
            error: {
              code: "vm.field_invalid",
              message: "profile demo-vm, field cores: the value is above 8",
              details: { field: "cores" },
            },
          },
          400,
        ),
      ),
    );
    renderRoute(Provision, profiles(), "/provision", "provision");
    await screen.findByRole("form", { name: "New VM" });
    await fill();
    await userEvent.click(screen.getByRole("button", { name: "Preview" }));
    const error = await screen.findAllByText(/field cores: the value is above 8/);
    expect(error.length).toBeGreaterThan(0);
    expect(screen.getByLabelText("Cores").getAttribute("aria-invalid")).toBe("true");
  });

  it("Open draft PR shows the confirm card; nothing is written until it is confirmed", async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const key = `${init?.method ?? "GET"} ${String(input)}`;
        calls.push(key);
        if (key === "POST /api/provisioning/preview") return json(PREVIEW);
        if (key === "POST /api/provisioning/propose") {
          return json({ answerId: ANSWER, confirmation: CARD });
        }
        if (key.endsWith("/confirm")) {
          return json({
            ...CARD,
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
    renderRoute(Provision, profiles(), "/provision", "provision");
    await screen.findByRole("form", { name: "New VM" });
    await fill();
    await userEvent.click(screen.getByRole("button", { name: "Preview" }));
    await screen.findByRole("region", { name: "Preview" });
    await userEvent.click(screen.getByRole("button", { name: "Open draft PR" }));
    const card = await screen.findByText(/\+cores = 2/);
    expect(card).toBeTruthy();
    expect(calls.filter((c) => c.endsWith("/confirm"))).toEqual([]);
    await userEvent.click(screen.getByRole("button", { name: /confirm/i }));
    await waitFor(() => expect(calls.some((c) => c.endsWith("/confirm"))).toBe(true));
    expect(await screen.findByRole("link", { name: /Pull request #1/ })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Inbox" })).toBeTruthy();
  });
});

describe("Templates section", () => {
  const templates = [
    { node: "node-a", vmid: 9100, name: "demo-template", clones: [9004, 9999] },
    { node: "node-a", vmid: 9101, name: "full-clone-source", clones: null },
    { node: "node-a", vmid: 9102, name: "unused", clones: [] },
    { node: "node-b", vmid: 9200, name: "elsewhere", clones: [] },
  ];
  const names = new Map([[9004, "demo-off"]]);

  it("lists the node's templates with their clones linked, and says when it cannot tell", () => {
    render(
      <RouterProvider
        router={createMemoryRouter([
          {
            path: "/",
            element: (
              <TemplatesSection
                node="node-a"
                templates={templates}
                vmName={(id) => names.get(id) ?? null}
              />
            ),
          },
        ])}
      />,
    );
    const section = screen.getByRole("heading", { name: "Templates on node-a" });
    expect(section).toBeTruthy();
    const rows = screen.getAllByRole("row").slice(1);
    expect(rows).toHaveLength(3);
    expect(
      within(rows[0] as HTMLElement)
        .getByRole("link", { name: "demo-off" })
        .getAttribute("href"),
    ).toBe("/estate/vms/9004");
    expect(rows[0]?.textContent).toContain("VM 9999");
    expect(rows[1]?.textContent).toContain("unknown");
    expect(rows[2]?.textContent).toContain("none");
    expect(screen.queryByText("elsewhere")).toBeNull();
  });
});

describe("Estate tree", () => {
  const tree = buildEstateTree(
    {
      nodes: [{ name: "node-a", status: "online" }],
      vms: [],
      stale: false,
      confirmedAt: null,
    } as never,
    [],
  );
  const renderTree = (newVm: boolean) =>
    render(
      <RouterProvider
        router={createMemoryRouter([
          { path: "/", element: <EstateTree tree={tree} newVm={newVm} /> },
          { path: "provision", element: <p>the form</p> },
        ])}
      />,
    );

  it("offers New VM under the tree when provisioning is configured", async () => {
    renderTree(true);
    await userEvent.click(screen.getByRole("link", { name: "New VM" }));
    expect(await screen.findByText("the form")).toBeTruthy();
  });

  it("offers nothing otherwise", () => {
    renderTree(false);
    expect(screen.queryByRole("link", { name: "New VM" })).toBeNull();
  });
});

const proposal = (over: Record<string, unknown> = {}) => ({
  id: "urn:infra-plane:vm-proposal:p1",
  createdAt: "2026-12-12T08:00:00.000Z",
  updatedAt: "2026-12-12T08:00:00.000Z",
  profile: "demo-vm",
  name: "web-a",
  values: { name: "web-a", node: "node-a", cores: 2 },
  file: { path: "vms/web-a.tf", sha256: "a".repeat(64) },
  pr: {
    repo: "example/infra",
    number: 1,
    url: "https://forge.example.internal/example/infra/pull/1",
    state: "open",
    mergeCommit: null,
  },
  speculative: summary([{ addr: "fake_vm.web-a", action: "create" }]),
  state: "open",
  applyPlanId: null,
  createdBy: "operator",
  ...over,
});
const Proposal = VmProposalPage as unknown as Loose;

describe("VM proposal page", () => {
  const path = "/estate/vms/proposals/urn%3Ainfra-plane%3Avm-proposal%3Ap1";
  const pattern = "estate/vms/proposals/:id";

  it("declares its view", () => {
    expect(proposalHandle.view(undefined, { params: { id: "p1" }, ancestors: [] })).toMatchObject({
      key: "vm-proposal:p1",
    });
  });

  it("shows an open proposal with its pull request, the plan as proposed and the values entered", async () => {
    renderRoute(Proposal, { proposal: proposal() }, path, pattern);
    await screen.findByRole("heading", { level: 1 });
    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("web-a");
    expect(screen.getByRole("link", { name: "Review pull request" }).getAttribute("href")).toBe(
      "https://forge.example.internal/example/infra/pull/1",
    );
    expect(screen.getByText("1 to add, 0 to change, 0 to destroy")).toBeTruthy();
    expect(screen.getByText("fake_vm.web-a")).toBeTruthy();
    expect(screen.getByText(/Waiting for the pull request to be reviewed/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Plan apply" })).toBeNull();
    const values = screen.getByRole("region", { name: "Values entered" });
    expect(within(values).getByText("node-a")).toBeTruthy();
  });

  it("a merged proposal offers Plan apply, which makes the iac.apply plan and opens its page", async () => {
    const calls: { key: string; body: unknown }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const key = `${init?.method ?? "GET"} ${String(input)}`;
        calls.push({ key, body: init?.body ? JSON.parse(String(init.body)) : null });
        return json({ error: { code: "not-found", message: "no" } }, 404);
      }),
    );
    // The plan the server answers is validated by the plan schema; stub the helper's request.
    const api = await import("../app/lib/api");
    const spy = vi
      .spyOn(api, "createIacApplyPlan")
      .mockResolvedValue({ id: "urn:infra-plane:plan:p9" } as never);
    renderRoute(
      Proposal,
      {
        proposal: proposal({
          state: "merged",
          pr: { ...proposal().pr, state: "merged", mergeCommit: "c0ffee" },
        }),
      },
      path,
      pattern,
    );
    await userEvent.click(await screen.findByRole("button", { name: "Plan apply" }));
    await waitFor(() =>
      expect(spy).toHaveBeenCalledWith("urn:infra-plane:vm-proposal:p1", "csrf-token"),
    );
    expect(await screen.findByText("the plan page")).toBeTruthy();
    spy.mockRestore();
  });

  it("says why a plan could not be made", async () => {
    const api = await import("../app/lib/api");
    const spy = vi
      .spyOn(api, "createIacApplyPlan")
      .mockRejectedValue(
        new api.ApiError(
          "Request failed (409)",
          409,
          "iac.behind",
          undefined,
          "the checkout is behind",
        ),
      );
    renderRoute(Proposal, { proposal: proposal({ state: "merged" }) }, path, pattern);
    await userEvent.click(await screen.findByRole("button", { name: "Plan apply" }));
    expect((await screen.findByRole("alert")).textContent).toBe("the checkout is behind");
    spy.mockRestore();
  });

  it("a provisioned proposal links its apply plan; a closed one says nothing will be applied", async () => {
    renderRoute(
      Proposal,
      { proposal: proposal({ state: "provisioned", applyPlanId: "urn:infra-plane:plan:p9" }) },
      path,
      pattern,
    );
    expect(
      (await screen.findByRole("link", { name: "Open the apply plan" })).getAttribute("href"),
    ).toBe("/plans/urn%3Ainfra-plane%3Aplan%3Ap9");
    cleanup();
    renderRoute(Proposal, { proposal: proposal({ state: "closed" }) }, path, pattern);
    expect(await screen.findByText(/closed without merging/)).toBeTruthy();
  });

  it("says when there is no such proposal", async () => {
    renderRoute(Proposal, { proposal: null }, path, pattern);
    expect(await screen.findByText("VM proposal not found")).toBeTruthy();
  });
});

describe("vm.proposal evidence body", () => {
  const item = {
    ...PLAN_ITEM,
    id: "vm.proposal:urn:infra-plane:vm-proposal:p1",
    kind: "vm.proposal",
  };

  it("is registered, and shows the proposal, its pull request and the plan as proposed", async () => {
    const Body = evidenceBodyFor("vm.proposal");
    expect(Body).not.toBeNull();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        expect(String(input)).toBe("/api/vm-proposals/urn%3Ainfra-plane%3Avm-proposal%3Ap1");
        return json(proposal());
      }),
    );
    if (!Body) return;
    render(
      <RouterProvider
        router={createMemoryRouter([{ path: "/", element: <Body item={item} /> }])}
      />,
    );
    const body = await screen.findByText("What is proposed");
    expect(body).toBeTruthy();
    expect(screen.getByRole("link", { name: "Review pull request" })).toBeTruthy();
    expect(screen.getByText("fake_vm.web-a")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open the proposal" }).getAttribute("href")).toBe(
      "/estate/vms/proposals/urn%3Ainfra-plane%3Avm-proposal%3Ap1",
    );
  });

  it("says so when the proposal cannot be read or is gone", async () => {
    const Body = evidenceBodyFor("vm.proposal");
    if (!Body) throw new Error("not registered");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => json({ error: { code: "not-found", message: "no" } }, 404)),
    );
    render(
      <RouterProvider
        router={createMemoryRouter([{ path: "/", element: <Body item={item} /> }])}
      />,
    );
    expect(await screen.findByText("The proposal no longer exists.")).toBeTruthy();
    cleanup();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => json({ error: { code: "internal", message: "x" } }, 500)),
    );
    render(
      <RouterProvider
        router={createMemoryRouter([{ path: "/", element: <Body item={item} /> }])}
      />,
    );
    expect(await screen.findByText("The proposal could not be read.")).toBeTruthy();
  });
});
