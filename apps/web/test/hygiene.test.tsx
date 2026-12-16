// Spec 048 T006: the hygiene section of the Health tab, the Hygiene report, the Inbox evidence
// body and the registrations. The api module's hygiene reads are mocked; nothing else is.
import type { HostFacts, HygieneEntityView, HygieneReportView } from "@infra-plane/contracts";
import { cleanup, render, screen, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HygieneSection } from "../app/components/health/hygiene-section";
import { evidenceBodyFor } from "../app/components/inbox/evidence-bodies";
import { HygieneBody } from "../app/components/inbox/hygiene-body";
import { SIGNED_OUT } from "../app/lib/api";
import { REPORTS, reportTargets } from "../app/lib/command-sources";
import { hasHygieneContent } from "../app/lib/hygiene";
import HygieneReportPage from "../app/routes/estate.reports.hygiene";

const getHygieneEntity = vi.fn();
// A rejecting spy is reported by the runner even when the caller handles it, so a read that
// fails goes through this flag and a plain rejected promise instead.
let failNext = false;
vi.mock("../app/lib/api", async (orig) => ({
  ...(await orig<typeof import("../app/lib/api")>()),
  getHygieneEntity: (...args: unknown[]) => {
    if (failNext) return Promise.reject(new Error("boom"));
    return getHygieneEntity(...args);
  },
}));

beforeEach(() => {
  getHygieneEntity.mockReset();
  failNext = false;
});
afterEach(cleanup);

const NOW_MS = Date.parse("2026-12-11T12:00:00Z");
const FP1 = `SHA256:${"a".repeat(43)}`;
const FP2 = `SHA256:${"b".repeat(43)}`;

const facts = (over: Partial<HostFacts> = {}): HostFacts => ({
  entity: "vm:9001",
  collectedAt: "2026-12-11T11:40:00Z",
  os: { family: "debian", version: "12", name: "Debian" },
  packageManager: "apt",
  updates: {
    pending: 12,
    security: 3,
    items: [
      { name: "openssl", version: "3.0.15", security: true },
      { name: "tzdata", version: "2025b", security: false },
    ],
    truncated: false,
  },
  reboot: { required: true, reason: "new kernel" },
  accounts: [
    { name: "root", uid: 0, shell: "/bin/bash", passwordSet: false },
    { name: "deploy", uid: 1000, shell: "/bin/bash", passwordSet: null },
  ],
  keys: [{ fingerprint: FP1, type: "ssh-ed25519", comment: "ops@example", accounts: ["deploy"] }],
  unreadable: [{ part: "passwords", reason: "The shadow file needs root." }],
  ...over,
});

const view = (over: Partial<HygieneEntityView> = {}): HygieneEntityView => ({
  configured: true,
  entity: "vm:9001",
  name: "demo-web",
  state: "security",
  facts: facts(),
  lastAttempt: { at: "2026-12-11T11:40:00Z", error: null },
  ...over,
});

function renderIn(ui: React.ReactNode, path = "/x", entry = path) {
  const router = createMemoryRouter(
    [
      {
        id: "root",
        path: "/",
        loader: () => ({ csrf: "t" }),
        children: [{ path: path.slice(1), element: ui }],
      },
    ],
    { initialEntries: [entry] },
  );
  return render(<RouterProvider router={router} />);
}

describe("hygiene section on the Health tab", () => {
  it("shows the state pill, the collected time, the counts, the reboot, and the tables", async () => {
    getHygieneEntity.mockResolvedValue(view());
    renderIn(<HygieneSection entity="vm:9001" nowMs={NOW_MS} />);
    const section = await screen.findByRole("region", { name: "Host hygiene" });
    expect(getHygieneEntity).toHaveBeenCalledWith("vm:9001");
    const pill = section.querySelector('[data-family="Hygiene"]');
    expect(pill?.getAttribute("data-state")).toBe("security");
    expect(pill?.textContent).toContain("security updates");
    expect(section.textContent).toContain("collected 20m ago");
    expect(section.textContent).toContain("12 pending, 3 security");
    expect(section.textContent).toContain("Reboot required: new kernel");

    const updates = within(section).getByRole("table", { name: "Pending updates" });
    expect(updates.textContent).toContain("openssl");
    expect(updates.textContent).toContain("3.0.15");

    const accounts = within(section).getByRole("table", { name: "Accounts" });
    expect(accounts.textContent).toContain("deploy");
    expect(accounts.textContent).toContain("1000");
    expect(accounts.textContent).toContain("not readable");

    const keys = within(section).getByRole("table", { name: "SSH keys" });
    expect(keys.textContent).toContain(FP1);
    expect(keys.textContent).toContain("ssh-ed25519");
    expect(keys.textContent).toContain("ops@example");

    expect(within(section).getByRole("list", { name: "Not readable" }).textContent).toContain(
      "The shadow file needs root.",
    );
  });

  it("says a part is not readable when the facts leave it null", async () => {
    getHygieneEntity.mockResolvedValue(
      view({ facts: facts({ updates: null, reboot: null, accounts: null, keys: null }) }),
    );
    renderIn(<HygieneSection entity="vm:9001" nowMs={NOW_MS} />);
    const section = await screen.findByRole("region", { name: "Host hygiene" });
    expect(within(section).getAllByText("Not readable.")).toHaveLength(4);
  });

  it("shows the empty state with a link to Automation when configured but nothing is collected", async () => {
    getHygieneEntity.mockResolvedValue(view({ state: "unknown", facts: null, lastAttempt: null }));
    renderIn(<HygieneSection entity="vm:9001" nowMs={NOW_MS} />);
    const section = await screen.findByRole("region", { name: "Host hygiene" });
    expect(section.textContent).toContain(
      "No hygiene facts yet. Add a schedule for Collect host hygiene on Automation",
    );
    expect(within(section).getByRole("link", { name: "Automation" }).getAttribute("href")).toBe(
      "/agents",
    );
  });

  it("names the error word when the last collection failed", async () => {
    getHygieneEntity.mockResolvedValue(
      view({
        state: "unknown",
        facts: null,
        lastAttempt: { at: "2026-12-11T11:00:00Z", error: "unreachable" },
      }),
    );
    renderIn(<HygieneSection entity="vm:9004" nowMs={NOW_MS} />);
    const section = await screen.findByRole("region", { name: "Host hygiene" });
    expect(section.textContent).toContain("failed");
    expect(section.textContent).toContain("unreachable");
  });

  it("shows one muted line when hygiene is not configured", async () => {
    getHygieneEntity.mockResolvedValue(
      view({ configured: false, state: "unknown", facts: null, lastAttempt: null }),
    );
    renderIn(<HygieneSection entity="node:n1" nowMs={NOW_MS} />);
    const section = await screen.findByRole("region", { name: "Host hygiene" });
    expect(section.textContent).toContain("Host hygiene is not configured");
  });

  it("shows nothing when the read fails", async () => {
    failNext = true;
    renderIn(<HygieneSection entity="vm:9001" nowMs={NOW_MS} />);
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByRole("region", { name: "Host hygiene" })).toBeNull();
  });
});

describe("hasHygieneContent", () => {
  it("is true only when configured and a collection was tried", () => {
    expect(hasHygieneContent(null)).toBe(false);
    expect(hasHygieneContent(view({ configured: false, facts: null, lastAttempt: null }))).toBe(
      false,
    );
    expect(hasHygieneContent(view({ facts: null, lastAttempt: null }))).toBe(false);
    expect(hasHygieneContent(view())).toBe(true);
    expect(
      hasHygieneContent(view({ facts: null, lastAttempt: { at: "x", error: "timeout" } })),
    ).toBe(true);
  });
});

const REPORT: HygieneReportView = {
  configured: true,
  rows: [
    {
      entity: "vm:9001",
      name: "demo-web",
      state: "security",
      collectedAt: "2026-12-11T11:40:00Z",
      updates: { pending: 12, security: 3 },
      reboot: { required: true, reason: "new kernel" },
      accounts: 4,
      keys: 2,
      lastAttempt: { at: "2026-12-11T11:40:00Z", error: null },
    },
    {
      entity: "vm:9004",
      name: "demo-old",
      state: "unknown",
      collectedAt: null,
      updates: null,
      reboot: null,
      accounts: null,
      keys: null,
      lastAttempt: { at: "2026-12-11T11:00:00Z", error: "unreachable" },
    },
  ],
  keys: [
    {
      fingerprint: FP1,
      type: "ssh-ed25519",
      comment: "ops@example",
      hostCount: 2,
      hosts: [
        { entity: "vm:9001", name: "demo-web", accounts: ["deploy"] },
        { entity: "node:n1", name: "n1", accounts: ["root"] },
      ],
    },
    {
      fingerprint: FP2,
      type: "ssh-rsa",
      comment: "",
      hostCount: 1,
      hosts: [{ entity: "vm:9001", name: "demo-web", accounts: ["root"] }],
    },
  ],
};

type Loose = (props: { loaderData: unknown }) => React.ReactNode;
const Page = HygieneReportPage as unknown as Loose;

describe("Hygiene report", () => {
  it("opens on Needs you with the sentence and what is pending on each host in words", async () => {
    renderIn(<Page loaderData={REPORT} />, "/estate/reports/hygiene");
    await screen.findByRole("heading", { name: "Hygiene", level: 1 });
    expect(screen.getByTestId("report-sentence").textContent).toBe(
      "0 of 2 hosts are tidy. 2 need you.",
    );
    const web = document.querySelector('[data-subject="vm:9001"]') as HTMLElement;
    expect(web.getAttribute("href")).toBe("/estate/vms/9001/health");
    expect(web.textContent).toContain("3 security updates are waiting.");
    expect(web.textContent).toContain("A reboot is needed");
    const old = document.querySelector('[data-subject="vm:9004"]') as HTMLElement;
    expect(old.textContent).toContain("Not collected: the host could not be reached.");
    expect(old.textContent).toContain("Never collected.");
    // The eight columns are gone: no table on Needs you.
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("lists every host under All with its pill, then the key table by host count", async () => {
    renderIn(
      <Page loaderData={REPORT} />,
      "/estate/reports/hygiene",
      "/estate/reports/hygiene?tab=all",
    );
    await screen.findByRole("heading", { name: "Hygiene", level: 1 });
    const pills = Array.from(document.querySelectorAll('[data-family="Hygiene"]'));
    expect(pills.map((p) => p.getAttribute("data-state"))).toEqual(["security", "unknown"]);
    const keys = screen.getByRole("table", { name: "SSH keys across hosts" });
    const bodyRows = within(keys).getAllByRole("row").slice(1);
    expect(bodyRows[0]?.textContent).toContain(FP1);
    expect(bodyRows[1]?.textContent).toContain(FP2);
    expect(
      within(bodyRows[0] as HTMLElement)
        .getByRole("link", { name: "n1" })
        .getAttribute("href"),
    ).toBe("/estate/nodes/n1/health");
  });

  it("says it is not configured, and shows no tables", async () => {
    renderIn(
      <Page loaderData={{ configured: false, rows: [], keys: [] }} />,
      "/estate/reports/hygiene",
    );
    await screen.findByRole("heading", { name: "Hygiene", level: 1 });
    expect(screen.getByText(/not configured/)).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("asks to sign in when signed out", async () => {
    renderIn(<Page loaderData={SIGNED_OUT} />, "/estate/reports/hygiene");
    expect(await screen.findByRole("link", { name: "Sign in" })).toBeTruthy();
  });
});

describe("registrations", () => {
  it("offers the Hygiene report in the command bar's reports", () => {
    expect(REPORTS.some((r) => r.id === "hygiene" && r.available)).toBe(true);
    const t = reportTargets().find((x) => x.name === "Hygiene");
    expect(t?.to).toBe("/estate/reports/hygiene");
  });

  it("registers an evidence body for hygiene.attention", () => {
    expect(evidenceBodyFor("hygiene.attention")).toBe(HygieneBody);
  });
});

describe("hygiene.attention evidence body", () => {
  const item = {
    id: "hygiene.attention:vm:9001",
    kind: "hygiene.attention",
    entity: { kind: "vm", id: "9001", name: "demo-web", href: "/estate/vms/9001" },
  } as never;

  it("lists the pending updates and the reboot reason", async () => {
    getHygieneEntity.mockResolvedValue(view());
    renderIn(<HygieneBody item={item} />);
    const list = await screen.findByRole("list", { name: "Pending updates" });
    expect(getHygieneEntity).toHaveBeenCalledWith("vm:9001");
    expect(list.textContent).toContain("openssl");
    expect(list.textContent).toContain("(security)");
    expect(screen.getByText("Reboot required: new kernel")).toBeTruthy();
  });

  it("says so when the host has no facts now", async () => {
    getHygieneEntity.mockResolvedValue(view({ facts: null, state: "unknown" }));
    renderIn(<HygieneBody item={item} />);
    expect(await screen.findByText(/no collected facts/)).toBeTruthy();
  });
});
