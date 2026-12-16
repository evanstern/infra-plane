// Spec 065 T003: the Expiry report, the Health tab section, the Reports nav link, the matrix
// column and the Settings → Expiry windows section. The api module's expiry calls are mocked.
import type { Coverage } from "@infra-plane/contracts";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CoverageMatrix } from "../app/components/coverage-matrix";
import { EstateReportsNav } from "../app/components/estate-reports-nav";
import { ExpirySection } from "../app/components/health/expiry-section";
import { ExpiryWindowsSection } from "../app/components/settings/expiry-windows-section";
import { ApiError, SIGNED_OUT } from "../app/lib/api";
import { REPORTS } from "../app/lib/command-sources";
import ExpiryReportPage from "../app/routes/estate.reports.expiry";
import { expiryReport, expiryWindows, item, tunnel } from "./expiry-fixtures";
import { renderSection } from "./settings-harness";

const getExpiryReport = vi.fn();
const getExpiryWindows = vi.fn();
const putExpiryWindows = vi.fn();
const createCertRenewPlan = vi.fn();
vi.mock("../app/lib/api", async (orig) => ({
  ...(await orig<typeof import("../app/lib/api")>()),
  getExpiryReport: (...a: unknown[]) => getExpiryReport(...a),
  getExpiryWindows: (...a: unknown[]) => getExpiryWindows(...a),
  putExpiryWindows: (...a: unknown[]) => putExpiryWindows(...a),
  createCertRenewPlan: (...a: unknown[]) => createCertRenewPlan(...a),
}));

beforeEach(() => {
  getExpiryReport.mockReset();
  getExpiryWindows.mockReset();
  putExpiryWindows.mockReset();
  createCertRenewPlan.mockReset();
});
afterEach(cleanup);

type Loose = (props: { loaderData: unknown }) => React.ReactNode;
const Report = ExpiryReportPage as unknown as Loose;

function inRouter(element: React.ReactNode) {
  const router = createMemoryRouter([{ path: "*", element }], { initialEntries: ["/x"] });
  return render(<RouterProvider router={router} />);
}

describe("Expiry report", () => {
  it("opens on Needs you, soonest first, with the sentence and when each one ends in words", async () => {
    inRouter(<Report loaderData={{ report: expiryReport() }} />);
    await screen.findByRole("heading", { name: "Expiry", level: 1 });
    expect(screen.getByTestId("report-sentence").textContent).toBe(
      "1 of 5 items are not due soon. 4 need you.",
    );
    const rows = Array.from(document.querySelectorAll('[data-slot="report-row"]'));
    expect(rows.map((r) => r.getAttribute("data-subject"))).toEqual([
      "demo:certificate:old.example.internal:443",
      "demo:certificate:wiki.example.internal:443",
      "demo:vpn-key:docker-example-01",
      "demo:tunnel:laptop-example",
    ]);
    expect(rows[0]?.textContent).toContain("Expired 2 days ago.");
    const wiki = rows[1] as HTMLElement;
    expect(wiki.textContent).toContain("wiki.example.internal:443");
    expect(wiki.textContent).toContain("Expires in 5 days, on 2026-12-17.");
    expect(wiki.getAttribute("href")).toBe("/estate/vms/9001/health");
    expect(within(wiki).getByRole("img", { name: "Certificate" })).toBeTruthy();
    // A tunnel that is down needs you too, in words.
    expect(rows[3]?.textContent).toContain("Down. Last seen");
    // The valid domain is not on Needs you.
    expect(screen.queryByText("example.internal")).toBeNull();
  });

  it("lists every item and tunnel under All", async () => {
    inRouter(<Report loaderData={{ report: expiryReport() }} />);
    await screen.findByRole("heading", { name: "Expiry", level: 1 });
    await userEvent.click(screen.getByRole("tab", { name: /All/ }));
    const domain = document.querySelector(
      '[data-subject="demo:domain:example.internal"]',
    ) as HTMLElement;
    expect(domain.textContent).toContain("Expires in 190 days, on 2027-06-20.");
    expect(domain.getAttribute("data-flagged")).toBeNull();
    await waitFor(() =>
      expect(document.querySelectorAll('[data-slot="report-row"]')).toHaveLength(5),
    );
  });

  it("offers Renew beside a renewable certificate, outside its link", async () => {
    const report = expiryReport({ items: [item({ renewable: true })] });
    inRouter(<Report loaderData={{ report }} />);
    const button = await screen.findByRole("button", { name: "Renew wiki.example.internal:443" });
    expect(button.closest("a")).toBeNull();
  });

  it("names a failing source in an alert and marks its items stale", async () => {
    const report = expiryReport({
      items: [item({ stale: true, error: "timeout" })],
      sources: [
        {
          name: "demo",
          adapter: "fake",
          ok: false,
          error: "timeout",
          at: "2026-12-11T11:55:00.000Z",
          lastGoodAt: "2026-12-11T05:55:00.000Z",
        },
      ],
    });
    inRouter(<Report loaderData={{ report }} />);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Source demo is unreachable");
    expect(alert.textContent).toContain("last read");
    expect(screen.getByTestId("expiry-sources").textContent).toContain("demo timed out");
    const row = document.querySelector('[data-slot="report-row"]') as HTMLElement;
    expect(row.textContent).toContain("Its source timed out, so this is the last good read.");
  });

  it("says when no source is configured, and when nothing is read yet", async () => {
    inRouter(
      <Report
        loaderData={{ report: expiryReport({ configured: false, items: [], tunnels: [] }) }}
      />,
    );
    await screen.findByText(/No expiry source is configured/);
    cleanup();
    inRouter(
      <Report
        loaderData={{ report: expiryReport({ readAt: null, items: [], tunnels: [], sources: [] }) }}
      />,
    );
    expect((await screen.findByTestId("report-sentence")).textContent).toBe(
      "Nothing has been read yet.",
    );
  });

  it("shows the sign-in card when signed out", async () => {
    inRouter(<Report loaderData={SIGNED_OUT} />);
    await screen.findByRole("link", { name: /sign in/i });
  });
});

describe("Health tab Expiry section", () => {
  it("shows the entity's items and tunnels", async () => {
    getExpiryReport.mockResolvedValue(
      expiryReport({ tunnels: [tunnel({ id: "t1", subject: "tun-1", entity: "vm:9001" })] }),
    );
    inRouter(<ExpirySection entity="vm:9001" nowMs={Date.parse("2026-12-11T12:00:00Z")} />);
    const region = await screen.findByRole("region", { name: "Expiry" });
    expect(within(region).getByText("wiki.example.internal:443")).toBeTruthy();
    expect(within(region).queryByText("old.example.internal:443")).toBeNull();
    expect(within(region).getByText("tun-1")).toBeTruthy();
    expect(within(region).getByRole("link", { name: "Expiry report" }).getAttribute("href")).toBe(
      "/estate/reports/expiry",
    );
  });

  it("shows nothing for an entity with no item, and nothing when the read fails", async () => {
    getExpiryReport.mockResolvedValue(expiryReport());
    inRouter(<ExpirySection entity="vm:1" nowMs={0} />);
    await waitFor(() => expect(getExpiryReport).toHaveBeenCalled());
    expect(screen.queryByRole("region", { name: "Expiry" })).toBeNull();
    cleanup();
    getExpiryReport.mockImplementation(() => Promise.reject(new ApiError("x", 500, "internal")));
    inRouter(<ExpirySection entity="vm:9001" nowMs={0} />);
    await waitFor(() => expect(getExpiryReport).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole("region", { name: "Expiry" })).toBeNull();
  });
});

describe("Reports nav", () => {
  it("shows the Expiry report link only when a source is configured", () => {
    const { rerender } = inRouter(<EstateReportsNav />);
    expect(screen.queryByRole("link", { name: "Expiry report" })).toBeNull();
    cleanup();
    inRouter(<EstateReportsNav expiry />);
    expect(screen.getByRole("link", { name: "Expiry report" }).getAttribute("href")).toBe(
      "/estate/reports/expiry",
    );
    void rerender;
  });

  it("is in the command bar's reports", () => {
    expect(REPORTS.find((r) => r.id === "expiry")?.to).toBe("/estate/reports/expiry");
  });
});

describe("Coverage matrix Expiry column", () => {
  const coverage: Coverage = {
    columns: ["expiry"],
    rows: [
      {
        service: "shop",
        displayName: null,
        entity: "service:shop",
        gaps: 0,
        cells: [
          {
            column: "expiry",
            family: "expiry",
            state: "expiring",
            label: "Expiring",
            href: "/estate/services/shop/health",
            reason: null,
          },
        ],
      },
      {
        service: "wiki",
        displayName: null,
        entity: "service:wiki",
        gaps: 0,
        cells: [
          {
            column: "expiry",
            family: "coverage",
            state: "not-applicable",
            label: "Not applicable",
            href: "/estate/services/wiki/health",
            reason: "Nothing that expires is placed on this service.",
          },
        ],
      },
    ],
    sources: [{ name: "cat", reachable: true, readAt: null }],
  };

  it("draws the nearest item's Expiry pill, or not applicable", () => {
    const { container } = inRouter(<CoverageMatrix coverage={coverage} />);
    const matrix = container.querySelector('[data-view="matrix"]') as HTMLElement;
    expect(within(matrix).getByRole("columnheader", { name: "Expiry" })).toBeTruthy();
    expect(matrix.querySelector('[data-family="Expiry"][data-state="expiring"]')).not.toBeNull();
    expect(
      matrix.querySelector('[data-family="Coverage"][data-state="not-applicable"]'),
    ).not.toBeNull();
  });

  it("lists an expiring item as a gap in the narrow view", () => {
    const { container } = inRouter(<CoverageMatrix coverage={coverage} />);
    const gaps = container.querySelector('[data-view="gaps"]') as HTMLElement;
    expect(gaps.querySelector('[data-family="Expiry"][data-state="expiring"]')).not.toBeNull();
  });
});

describe("Settings → Expiry windows", () => {
  const withFile = expiryWindows({
    baseline: {
      certificate: { noticeDays: 30, soonDays: 7 },
      domain: { noticeDays: 90, soonDays: 7 },
      "vpn-key": { noticeDays: 30, soonDays: 7 },
    },
    effective: {
      certificate: { noticeDays: 30, soonDays: 7 },
      domain: { noticeDays: 90, soonDays: 7 },
      "vpn-key": { noticeDays: 30, soonDays: 7 },
    },
    sources: {
      certificate: { noticeDays: "default", soonDays: "default" },
      domain: { noticeDays: "file", soonDays: "default" },
      "vpn-key": { noticeDays: "default", soonDays: "default" },
    },
  });

  async function show(view = withFile) {
    getExpiryWindows.mockResolvedValue(view);
    await renderSection("expiry-windows", <ExpiryWindowsSection csrf="tok-1" />);
  }

  it("shows the file value as the baseline beside each override field", async () => {
    await show();
    const row = screen.getByRole("row", { name: /Domain/ });
    expect(within(row).getByText("90", { selector: '[data-baseline="noticeDays"]' })).toBeTruthy();
    expect(within(row).getByText("file", { selector: '[data-source="noticeDays"]' })).toBeTruthy();
    expect((within(row).getByLabelText("Domain notice days") as HTMLInputElement).value).toBe("");
  });

  it("saves the overrides with the version the editor saw, then reloads", async () => {
    await show();
    putExpiryWindows.mockResolvedValue({ ...withFile, version: 1 });
    await userEvent.type(screen.getByLabelText("Domain notice days"), "60");
    await userEvent.click(screen.getByRole("button", { name: "Save windows" }));
    await waitFor(() =>
      expect(putExpiryWindows).toHaveBeenCalledWith({ domain: { noticeDays: 60 } }, null, "tok-1"),
    );
    await screen.findByRole("status");
  });

  it("says what is wrong before sending", async () => {
    await show();
    await userEvent.type(screen.getByLabelText("Certificate soon days"), "45");
    await userEvent.click(screen.getByRole("button", { name: "Save windows" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Certificate");
    expect(putExpiryWindows).not.toHaveBeenCalled();
  });

  it("reloads and says so on a version conflict", async () => {
    await show();
    putExpiryWindows.mockRejectedValue(new ApiError("conflict", 409, "expiry.conflict"));
    await userEvent.type(screen.getByLabelText("Domain notice days"), "60");
    await userEvent.click(screen.getByRole("button", { name: "Save windows" }));
    expect((await screen.findByRole("alert")).textContent).toContain("changed");
    await waitFor(() => expect(getExpiryWindows).toHaveBeenCalledTimes(2));
  });

  it("clears the overrides with an empty object", async () => {
    await show(
      expiryWindows({ ...withFile, version: 3, overrides: { domain: { noticeDays: 60 } } }),
    );
    putExpiryWindows.mockResolvedValue(withFile);
    await userEvent.click(screen.getByRole("button", { name: "Clear overrides" }));
    await waitFor(() => expect(putExpiryWindows).toHaveBeenCalledWith({}, 3, "tok-1"));
  });

  it("says so, and keeps the form, when the server refuses the write", async () => {
    await show();
    putExpiryWindows.mockRejectedValue(new ApiError("forbidden", 403, "forbidden"));
    await userEvent.type(screen.getByLabelText("Domain notice days"), "60");
    await userEvent.click(screen.getByRole("button", { name: "Save windows" }));
    expect((await screen.findByRole("alert")).textContent).toContain("operator");
    expect((screen.getByLabelText("Domain notice days") as HTMLInputElement).value).toBe("60");
  });

  it("says it is not set up, and shows no form, when no source is configured", async () => {
    getExpiryWindows.mockResolvedValue(expiryWindows({ configured: false }));
    await renderSection("expiry-windows", <ExpiryWindowsSection csrf="tok-1" />);
    expect(screen.getByText("Not set up.")).toBeTruthy();
    expect(screen.queryByRole("form", { name: "Expiry windows" })).toBeNull();
  });
});

describe("Renew (spec 111)", () => {
  const renewable = () =>
    expiryReport({
      items: [
        item({ renewable: true }),
        item({
          id: "demo:certificate:git.example.internal:443",
          subject: "git.example.internal:443",
        }),
      ],
    });

  it("shows Renew only on a certificate a renewal entry covers, and plans then opens the plan", async () => {
    createCertRenewPlan.mockResolvedValue({ id: "urn:plan:1" });
    const router = createMemoryRouter(
      [
        { path: "/x", element: <Report loaderData={{ report: renewable() }} /> },
        { path: "/plans/:id", element: <p>plan page</p> },
      ],
      { initialEntries: ["/x"] },
    );
    render(<RouterProvider router={router} />);
    const buttons = await screen.findAllByRole("button", { name: /Renew/ });
    expect(buttons).toHaveLength(1);
    expect(buttons[0]?.getAttribute("aria-label")).toBe("Renew wiki.example.internal:443");
    await userEvent.click(buttons[0] as HTMLElement);
    await screen.findByText("plan page");
    expect(createCertRenewPlan).toHaveBeenCalledWith(
      "demo:certificate:wiki.example.internal:443",
      null,
    );
  });

  it("shows no Renew button when nothing is renewable", async () => {
    inRouter(<Report loaderData={{ report: expiryReport() }} />);
    await screen.findByRole("heading", { name: "Expiry", level: 1 });
    expect(screen.queryByRole("button", { name: /Renew/ })).toBeNull();
  });

  it("plans once on arrival from the Inbox link and shows a refusal", async () => {
    createCertRenewPlan.mockRejectedValue(new Error("no renewal entry covers that certificate"));
    const router = createMemoryRouter(
      [{ path: "*", element: <Report loaderData={{ report: renewable() }} /> }],
      {
        initialEntries: [
          "/x?plan=cert.renew&item=demo%3Acertificate%3Awiki.example.internal%3A443",
        ],
      },
    );
    render(<RouterProvider router={router} />);
    await screen.findByText(/Could not plan the renewal: no renewal entry covers/);
    expect(createCertRenewPlan).toHaveBeenCalledTimes(1);
    expect(createCertRenewPlan).toHaveBeenCalledWith(
      "demo:certificate:wiki.example.internal:443",
      null,
    );
  });
});
