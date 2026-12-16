// Spec 125 D5: Settings → Realm shows each section's and variable's source, and secrets as set or
// missing, never a value. The api module's realm call is mocked.
import type { RealmView } from "@infra-plane/contracts";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RealmSection } from "../app/components/settings/realm-section";
import { renderSection } from "./settings-harness";

const getRealm = vi.fn();
vi.mock("../app/lib/api", async (orig) => ({
  ...(await orig<typeof import("../app/lib/api")>()),
  getRealm: (...a: unknown[]) => getRealm(...a),
}));

beforeEach(() => {
  getRealm.mockReset();
});
afterEach(cleanup);

const view: RealmView = {
  manifest: "/config/realm.yaml",
  warnings: ["deprecated: 1 non-secret IP_* variable still configures this deployment"],
  variables: [
    { name: "IP_PORT", source: "realm", secret: false, value: "9090" },
    { name: "IP_TIMEZONE", source: "env (deprecated)", secret: false, value: "UTC" },
    { name: "IP_HYPERVISOR", source: "default", secret: false },
    { name: "IP_SESSION_SECRET", source: "env", secret: true, state: "set" },
    { name: "IP_LLM_API_KEY", source: "default", secret: true, state: "missing" },
  ],
  sections: [
    {
      section: "storage",
      variable: "IP_STORAGE_FILE",
      source: "realm",
      description: "Storage instances.",
      doc: "docs/storage.md",
    },
    {
      section: "alerts",
      variable: "IP_ALERTS_FILE",
      source: "env (deprecated)",
      description: "Alert senders.",
      doc: "docs/alerts.md",
    },
    {
      section: "drills",
      variable: "IP_DRILLS_FILE",
      source: "default",
      description: "Drill checks.",
      doc: "docs/restore-drills.md",
    },
  ],
};

describe("Settings > Realm", () => {
  it("shows sources, the manifest path, and secrets by name with set or missing", async () => {
    getRealm.mockResolvedValue(view);
    await renderSection("realm", <RealmSection />);
    await screen.findByText("/config/realm.yaml");
    const sections = within(await screen.findByRole("list", { name: "Configuration sections" }));
    const row = (name: string) => sections.getByText(name).closest("li") as HTMLElement;
    expect(within(row("storage")).getByText("Manifest")).toBeTruthy();
    expect(within(row("drills")).getByText("Default")).toBeTruthy();
    expect(within(row("alerts")).getByText("Environment (deprecated)")).toBeTruthy();
    expect(within(row("storage")).queryByText("IP_STORAGE_FILE")).toBeNull();
    expect(screen.getByText(/deprecated: 1 non-secret/)).toBeTruthy();

    const vars = within(screen.getByRole("list", { name: "Configuration variables" }));
    const vrow = (name: string) => vars.getByText(name).closest("li") as HTMLElement;
    expect(within(vrow("IP_PORT")).getByText("Manifest")).toBeTruthy();
    expect(within(vrow("IP_PORT")).queryByText("9090")).toBeNull();
    expect(within(vrow("IP_TIMEZONE")).getByText("Environment (deprecated)")).toBeTruthy();
    expect(within(vrow("IP_SESSION_SECRET")).getByText("Secret, set.")).toBeTruthy();
    expect(within(vrow("IP_LLM_API_KEY")).getByText("Secret, missing.")).toBeTruthy();
    // A default variable is not listed.
    expect(vars.queryByText("IP_HYPERVISOR")).toBeNull();

    // The replaced variable, the format and the value are in Details.
    const user = userEvent.setup();
    await user.click(within(row("storage")).getByRole("button", { name: /Details/ }));
    const d1 = within(await screen.findByRole("dialog"));
    expect(d1.getByText("IP_STORAGE_FILE")).toBeTruthy();
    expect(d1.getByText("docs/storage.md")).toBeTruthy();
    await user.click(d1.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await user.click(within(vrow("IP_PORT")).getByRole("button", { name: /Details/ }));
    expect(within(await screen.findByRole("dialog")).getByText("9090")).toBeTruthy();
  });

  it("says so when there is no manifest", async () => {
    getRealm.mockResolvedValue({ manifest: null, warnings: [], variables: [], sections: [] });
    render(<RealmSection />);
    await screen.findByText(/No manifest/);
  });

  it("reports a failed load", async () => {
    getRealm.mockRejectedValue(new Error("x"));
    render(<RealmSection />);
    await screen.findByText("The configuration view could not be loaded.");
  });
});
