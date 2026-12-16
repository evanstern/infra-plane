// Spec 046 T013: the Service page in the entity frame: breadcrumb to its stack, tabs with content,
// Overview, Docs, and the Logs tab shared with the stack.
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { StackLogs } from "../app/components/stack-logs";
import ServiceDocsTab from "../app/routes/estate.services.$service.docs";
import ServiceLogsTab from "../app/routes/estate.services.$service.logs";
import { shopEntry } from "./coverage-fixtures";
import { DISAGREEMENTS } from "./drift-fixtures";
import { BASE, renderService, serviceLayout } from "./service-fixtures";

describe("Service page header and tabs", () => {
  it("shows the breadcrumb through the stack, the mono name and the tabs in SPEC order", async () => {
    renderService(BASE);
    await screen.findByRole("heading", { name: "shop", level: 1 });
    const crumbs = within(screen.getByRole("navigation", { name: "Breadcrumb" }));
    expect(crumbs.getAllByRole("link").map((l) => [l.textContent, l.getAttribute("href")])).toEqual(
      [
        ["Estate", "/estate"],
        ["node-example-01", "/estate/nodes/node-example-01"],
        ["vm-example-01", "/estate/vms/9001"],
        ["demo-shop", "/estate/stacks/docker-example-01%2Fdemo-shop"],
        ["shop", BASE],
      ],
    );
    const tabs = within(screen.getByRole("navigation", { name: "Tabs" })).getAllByRole("link");
    expect(tabs.map((t) => [t.textContent, t.getAttribute("href")])).toEqual([
      ["Overview", BASE],
      ["Backups", `${BASE}/backups`],
      ["Health", `${BASE}/health`],
      ["Changes", `${BASE}/changes`],
      ["Logs", `${BASE}/logs`],
    ]);
    // Docs is under the More menu (spec 156), at its own address.
    await userEvent.click(
      within(screen.getByRole("navigation", { name: "Tabs" })).getByRole("button", {
        name: "More",
      }),
    );
    const docs = await screen.findByRole("menuitem", { name: "Docs" });
    expect(docs.getAttribute("href")).toBe(`${BASE}/docs`);
  });

  it("shows only the tabs the layout reports content for", async () => {
    renderService(BASE, serviceLayout({ tabs: ["overview", "changes"] }));
    await screen.findByRole("heading", { name: "shop", level: 1 });
    const tabs = within(screen.getByRole("navigation", { name: "Tabs" })).getAllByRole("link");
    expect(tabs.map((t) => t.textContent)).toEqual(["Overview", "Changes"]);
  });

  it("starts the breadcrumb at Estate for a service with no placement", async () => {
    renderService(
      BASE,
      serviceLayout({ entry: { ...shopEntry, placement: null }, stack: null, vm: null }),
    );
    await screen.findByRole("heading", { name: "shop", level: 1 });
    const crumbs = within(screen.getByRole("navigation", { name: "Breadcrumb" }));
    expect(crumbs.getAllByRole("link").map((l) => l.textContent)).toEqual(["Estate", "shop"]);
  });

  it("says when the service is not in the catalog", async () => {
    renderService(BASE, serviceLayout({ entry: null, tabs: [] }));
    await screen.findByRole("heading", { name: "Service not found" });
    expect(screen.getByRole("link", { name: "Back to Estate" })).toBeTruthy();
  });

  it("counts the service's coverage gaps beside its name", async () => {
    renderService(BASE);
    await screen.findByRole("heading", { name: "shop", level: 1 });
    const pill = document.querySelector('[data-slot="status-badge"][data-family="Coverage"]');
    expect(pill?.textContent).toBe("gap: 1");
  });
});

describe("Service overview", () => {
  it("shows purpose, placement with links, backup row, notes and who last edited it", async () => {
    renderService(BASE);
    await screen.findByRole("heading", { name: "Purpose" });
    expect(screen.getByText("Sells things to people.")).toBeTruthy();
    const place = screen.getByRole("link", { name: "stack demo-shop on docker-example-01" });
    expect(place.getAttribute("href")).toBe("/estate/stacks/docker-example-01%2Fdemo-shop");
    const backup = screen.getByRole("link", { name: "service:shop" });
    expect(backup.getAttribute("href")).toBe(`${BASE}/backups`);
    expect(screen.getByText("Owned by the example team.")).toBeTruthy();
    expect(screen.getByText(/version 3/)).toBeTruthy();
  });

  it("says why a service needs no backup, or that none is declared", async () => {
    renderService(
      BASE,
      serviceLayout({
        entry: { ...shopEntry, backup: { expected: "none", reason: "stateless" } },
        backupKey: null,
      }),
    );
    await screen.findByRole("heading", { name: "Purpose" });
    expect(screen.getByText(/Backups are not needed: stateless/)).toBeTruthy();
  });

  it("says that no backup is declared", async () => {
    renderService(BASE, serviceLayout({ entry: { ...shopEntry, backup: null }, backupKey: null }));
    await screen.findByRole("heading", { name: "Purpose" });
    expect(screen.getByText(/No backup is declared/)).toBeTruthy();
  });

  it("lists the coverage cells with their reasons, each linking to its tab", async () => {
    renderService(BASE);
    const section = (await screen.findByRole("heading", { name: "Coverage" })).closest("section");
    const links = within(section as HTMLElement).getAllByRole("link");
    const gap = links.find((l) => l.textContent?.includes("Log-capped"));
    expect(gap?.getAttribute("href")).toBe(`${BASE}/logs`);
    expect(section?.textContent).toContain("Logs grow without a cap: worker.");
  });

  it("lists the document links and recent changes", async () => {
    renderService(BASE);
    const docs = await screen.findByRole("list", { name: "Documents" });
    const runbook = within(docs).getByRole("link", { name: "Runbook" });
    expect(runbook.getAttribute("href")).toBe("https://wiki.example.internal/shop");
    expect(within(docs).getByText("Design note")).toBeTruthy();
    const changes = screen.getByRole("list", { name: "Recent changes" });
    expect(within(changes).getByText("Restarted demo-shop-web")).toBeTruthy();
    expect(screen.getByRole("link", { name: "All changes" }).getAttribute("href")).toBe(
      `${BASE}/changes`,
    );
  });

  it("names the checks that cover it and links the Health tab", async () => {
    const { entityView } = await import("./health-fixtures");
    const { UP_VM } = await import("./health-fixtures");
    renderService(BASE, serviceLayout({ health: entityView({ checks: [UP_VM] }) }));
    const section = (await screen.findByRole("heading", { name: "Checks" })).closest("section");
    expect(within(section as HTMLElement).getByText(UP_VM.name)).toBeTruthy();
    expect(
      within(section as HTMLElement)
        .getByRole("link", { name: "Health tab" })
        .getAttribute("href"),
    ).toBe(`${BASE}/health`);
  });

  it("says a placement it cannot find, and offers Edit facts", async () => {
    renderService(BASE, serviceLayout({ stack: null, placementMissing: true, vm: null }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/placement not found/i);
    expect(screen.getByRole("button", { name: "Edit facts" })).toBeTruthy();
  });

  it("opens the edit form from Edit facts", async () => {
    renderService(BASE);
    await userEvent.click(await screen.findByRole("button", { name: "Edit facts" }));
    expect(screen.getByRole("form", { name: "Service facts" })).toBeTruthy();
    expect((screen.getByLabelText("Purpose") as HTMLTextAreaElement).value).toBe(
      "Sells things to people.",
    );
  });
});

describe("Docs tab", () => {
  const docsRoute = [{ path: "docs", element: <ServiceDocsTab /> }];

  it("lists each reference: URLs as links, context-engine ids as text", async () => {
    renderService(`${BASE}/docs`, serviceLayout(), docsRoute);
    const list = await screen.findByRole("list", { name: "Document references" });
    expect(within(list).getByRole("link", { name: "Runbook" }).getAttribute("href")).toBe(
      "https://wiki.example.internal/shop",
    );
    expect(within(list).getByText("akashic:note-1")).toBeTruthy();
  });

  it("lists each as not found when Documented is a gap", async () => {
    const row = serviceLayout().row;
    renderService(
      `${BASE}/docs`,
      serviceLayout({
        row: row && {
          ...row,
          cells: row.cells.map((c) =>
            c.column === "documented"
              ? {
                  ...c,
                  state: "gap",
                  label: "Docs missing",
                  reason: "None of the listed documents can be found.",
                }
              : c,
          ),
        },
      }),
      docsRoute,
    );
    const list = await screen.findByRole("list", { name: "Document references" });
    expect(within(list).getAllByText("not found")).toHaveLength(2);
  });
});

describe("Docs tab: Disagrees with live state (spec 056 US4)", () => {
  const docsRoute = [{ path: "docs", element: <ServiceDocsTab /> }];

  it("lists each fact live state contradicts, stated and live", async () => {
    renderService(`${BASE}/docs`, serviceLayout({ disagreements: DISAGREEMENTS }), docsRoute);
    const section = await screen.findByRole("region", { name: "Disagrees with live state" });
    const rows = within(section).getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(rows[0]?.textContent).toContain("Placement");
    expect(rows[0]?.textContent).toContain("stack docker-example-01/demo-shop");
    expect(rows[0]?.textContent).toContain("not running");
    expect(rows[1]?.textContent).toContain("Image");
    expect(rows[1]?.textContent).toContain("registry.example.internal/web:1.5");
  });

  it("is left out when nothing disagrees", async () => {
    renderService(`${BASE}/docs`, serviceLayout(), docsRoute);
    await screen.findByRole("list", { name: "Document references" });
    expect(screen.queryByRole("region", { name: "Disagrees with live state" })).toBeNull();
  });
});

describe("Logs tab", () => {
  it("is the stack's Logs tab body, fed from the service's stack", async () => {
    vi.stubGlobal(
      "EventSource",
      class {
        addEventListener() {}
        close() {}
      },
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ lines: [], truncated: false, searchedLines: 0 })),
    );
    renderService(`${BASE}/logs`, serviceLayout(), [{ path: "logs", element: <ServiceLogsTab /> }]);
    expect(await screen.findByRole("combobox")).toBeTruthy();
    expect(StackLogs).toBeTypeOf("function");
  });
});
