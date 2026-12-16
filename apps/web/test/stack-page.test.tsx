// Spec 044, T019: the Stack page in the entity frame: workloads, volumes and networks as rows,
// per-workload Restart and Stop that make a plan, and the unreachable notice.
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BASE, detail, host, layoutData, renderAt } from "./stack-fixtures";

describe("Stack page header and tabs", () => {
  it("shows the breadcrumb through the VM, the mono name and the tabs Overview and Logs", async () => {
    renderAt(BASE);
    await screen.findByRole("heading", { name: "demo-shop", level: 1 });
    const crumbs = within(screen.getByRole("navigation", { name: "Breadcrumb" }));
    expect(crumbs.getAllByRole("link").map((l) => l.textContent)).toEqual([
      "Estate",
      "node-example-01",
      "vm-example-01",
      "demo-shop",
    ]);
    const tabs = within(screen.getByRole("navigation", { name: "Tabs" })).getAllByRole("link");
    expect(tabs.map((t) => [t.textContent, t.getAttribute("href")])).toEqual([
      ["Overview", BASE],
      ["Logs", `${BASE}/logs`],
    ]);
  });

  it("hides Logs when the host cannot read logs", async () => {
    renderAt(BASE, layoutData({ tabs: ["overview"] }));
    await screen.findByRole("heading", { name: "demo-shop", level: 1 });
    const tabs = within(screen.getByRole("navigation", { name: "Tabs" })).getAllByRole("link");
    expect(tabs.map((t) => t.textContent)).toEqual(["Overview"]);
  });

  it("puts a dot on Health and Changes only where the flags say so", async () => {
    renderAt(BASE, {
      ...layoutData({ tabs: ["overview", "health", "changes", "logs"] }),
      flags: {
        health: { family: "Check", state: "down" },
        changes: { family: "Drift", state: "drifted" },
      },
    } as never);
    await screen.findByRole("heading", { name: "demo-shop", level: 1 });
    const nav = within(screen.getByRole("navigation", { name: "Tabs" }));
    const dotted = nav
      .getAllByRole("link")
      .filter((l) => l.querySelector('[data-slot="attention-dot"]'))
      .map((l) => l.textContent?.replace("needs attention", ""));
    expect(dotted).toEqual(["Changes", "Health"]);
  });

  it("says when the stack is not found", async () => {
    renderAt(BASE, { ...layoutData(), detail: null, host: null } as never);
    await screen.findByRole("heading", { name: "Stack not found" });
  });
});

describe("Stack overview", () => {
  it("lists each container as one line with state, health and uptime", async () => {
    renderAt(BASE);
    const list = await screen.findByRole("list", { name: "Containers" });
    expect(screen.queryByRole("table", { name: "Workloads" })).toBeNull();
    const rows = within(list).getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    const web = rows.find((r) => within(r).queryByText("demo-shop-web"));
    expect(web).toBeTruthy();
    if (!web) return;
    const line = web.querySelector("summary");
    expect(line?.querySelector('[data-slot="status-badge"][data-state="running"]')).toBeTruthy();
    expect(line?.textContent).toContain("unhealthy");
    expect(line?.textContent).toContain("up 1h");
    // The image and restarts are not on the line; they open under it.
    expect(line?.textContent).not.toContain("registry.example.internal");
    const db = rows.find((r) => within(r).queryByText("demo-shop-db"));
    expect(db?.querySelector("summary [data-state='stopped']")).toBeTruthy();
    expect(db?.querySelector("summary")?.textContent).toContain("exited");
  });

  it("opens a container in place to its image, restarts and storage", async () => {
    renderAt(BASE);
    const user = userEvent.setup();
    const list = await screen.findByRole("list", { name: "Containers" });
    const web = within(list)
      .getAllByRole("listitem")
      .find((r) => within(r).queryByText("demo-shop-web"));
    const details = web?.querySelector("details");
    expect(details?.open).toBe(false);
    const summary = details?.querySelector("summary");
    if (!summary) throw new Error("no summary");
    await user.click(summary);
    expect(details?.open).toBe(true);
    expect(details?.textContent).toContain("registry.example.internal/web:1.2");
    expect(details?.textContent).toContain("2 since it started");
    const db = within(list)
      .getAllByRole("listitem")
      .find((r) => within(r).queryByText("demo-shop-db"));
    expect(db?.textContent).toContain("shop-data");
    expect(db?.textContent).toContain("/var/lib/data");
    // Only containers open to act: nothing else on the Overview is a row-level disclosure of one.
    expect(document.querySelectorAll('[data-slot="container"]')).toHaveLength(2);
  });

  it("folds volumes and networks into one line that opens to the two lists", async () => {
    renderAt(BASE);
    const user = userEvent.setup();
    const line = await screen.findByText("1 volume, 1 network");
    const details = line.closest("details");
    expect(details?.open).toBe(false);
    expect(details?.querySelector("summary")?.textContent).toContain("all in use");
    const summary = details?.querySelector("summary");
    if (!summary) throw new Error("no summary");
    await user.click(summary);
    expect(details?.open).toBe(true);
    const volumes = screen.getByRole("table", { name: "Volumes" });
    expect(within(volumes).getByText("shop-data")).toBeTruthy();
    expect(within(volumes).getByText(/demo-shop-db/)).toBeTruthy();
    expect(within(volumes).getByText("/var/lib/data")).toBeTruthy();
    const networks = screen.getByRole("table", { name: "Networks" });
    expect(within(networks).getByText("shop-net")).toBeTruthy();
    expect(within(networks).getByText(/demo-shop-web/)).toBeTruthy();
  });

  it("says what nothing uses, from the data", async () => {
    renderAt(
      BASE,
      layoutData({
        detail: detail({
          volumes: [{ host: "docker-example-01", name: "spare", driver: "local", mounts: [] }],
          networks: [],
        }),
      }),
    );
    const line = await screen.findByText("1 volume, no networks");
    expect(line.closest("summary")?.textContent).toContain("1 not in use");
    expect(screen.getByText("no container mounts it")).toBeTruthy();
  });

  it("omits the storage line when the host does not declare volumes or networks", async () => {
    renderAt(BASE, layoutData({ detail: detail({ volumes: undefined, networks: undefined }) }));
    await screen.findByRole("list", { name: "Containers" });
    expect(document.querySelector('[data-slot="storage-line"]')).toBeNull();
    expect(screen.queryByRole("table", { name: "Volumes" })).toBeNull();
    expect(screen.queryByRole("table", { name: "Networks" })).toBeNull();
  });

  it("shows an unreachable notice with the time of the last read, and no actions", async () => {
    renderAt(
      BASE,
      layoutData({
        host: host({ reachable: false, error: "connection refused" }),
        detail: detail({ reachable: false, error: "connection refused" }),
      }),
    );
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("unreachable");
    expect(alert.textContent).toContain("last read");
    expect(alert.textContent).toContain("connection refused");
    expect(screen.queryByRole("button", { name: /Restart/ })).toBeNull();
  });
});

describe("Workload actions make a plan", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          id: "plan-1",
          version: 1,
          createdAt: "2026-12-11T10:00:00Z",
          action: "workload.restart",
          target: {
            kind: "workload",
            host: "docker-example-01",
            stack: "demo-shop",
            workloadId: "web",
            workloadName: "demo-shop-web",
            vmid: 9001,
          },
          vmid: 9001,
          params: {},
          requestedBy: { kind: "operator", subject: "op", issuer: "https://idp.example.internal" },
          fingerprint: {
            workloadId: "web",
            imageRef: null,
            imageDigest: null,
            state: "running",
            targetCounter: 0,
          },
          steps: [],
          destructive: false,
          expectedResult: "restarted",
          status: "pending",
          expiresAt: "2026-12-12T10:00:00Z",
          updatedAt: "2026-12-11T10:00:00Z",
          approvalId: null,
          outcome: null,
          outcomeMessage: null,
        }),
      ),
    );
  });

  it("marks each action 'makes a plan', posts the plan and opens it", async () => {
    const router = renderAt(BASE);
    const user = userEvent.setup();
    const button = await screen.findByRole("button", { name: "Restart demo-shop-web" });
    expect(button.textContent).toContain("makes a plan");
    await user.click(button);
    await waitFor(() => expect(router.state.location.pathname).toBe("/plans/plan-1"));
    const fetchMock = vi.mocked(fetch);
    const call = fetchMock.mock.calls[0];
    expect(call?.[0]).toBe("/api/plans");
    const init = call?.[1] as RequestInit;
    expect(JSON.parse(String(init.body))).toEqual({
      action: "workload.restart",
      host: "docker-example-01",
      workloadId: "web",
      params: {},
    });
    expect(new Headers(init.headers).get("x-csrf-token")).toBe("tok-1");
  });

  it("offers Stop only for a running workload on a host that can stop", async () => {
    renderAt(BASE);
    await screen.findByRole("list", { name: "Containers" });
    expect(screen.getByRole("button", { name: "Stop demo-shop-web" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Stop demo-shop-db" })).toBeNull();
    cleanup();
    renderAt(
      BASE,
      layoutData({ host: host({ capabilities: { ...host().capabilities, stop: false } }) }),
    );
    await screen.findByRole("list", { name: "Containers" });
    expect(screen.queryByRole("button", { name: /^Stop/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Restart demo-shop-web" })).toBeTruthy();
  });

  it("shows the refusal and stays put when the plan is refused", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json(
          { error: { code: "runtime.unsupported", message: "no stop here" } },
          { status: 409 },
        ),
      ),
    );
    const router = renderAt(BASE);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Restart demo-shop-web" }));
    await screen.findByText(/no stop here/);
    expect(router.state.location.pathname).toBe(BASE);
  });
});
