// Spec 125 D5: Settings → Realm shows each section's and variable's source, and secrets as set or
// missing, never a value. The api module's realm call is mocked.
import type { RealmView } from "@infra-plane/contracts";
import { cleanup, render, screen, within } from "@testing-library/react";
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
    const sections = within(await screen.findByRole("table", { name: "Configuration sections" }));
    const storage = sections.getByText("storage").closest("tr");
    expect(storage).not.toBeNull();
    expect(within(storage as HTMLElement).getByText("Manifest")).toBeTruthy();
    const drills = sections.getByText("drills").closest("tr");
    expect(within(drills as HTMLElement).getByText("Default")).toBeTruthy();
    const alerts = sections.getByText("alerts").closest("tr");
    expect(within(alerts as HTMLElement).getByText("Environment (deprecated)")).toBeTruthy();
    expect(screen.getByText(/deprecated: 1 non-secret/)).toBeTruthy();

    const vars = within(screen.getByRole("table", { name: "Configuration variables" }));
    const port = vars.getByText("IP_PORT").closest("tr") as HTMLElement;
    expect(within(port).getByText("Manifest")).toBeTruthy();
    expect(within(port).getByText("9090")).toBeTruthy();
    const tz = vars.getByText("IP_TIMEZONE").closest("tr") as HTMLElement;
    expect(within(tz).getByText("Environment (deprecated)")).toBeTruthy();
    const secret = vars.getByText("IP_SESSION_SECRET").closest("tr") as HTMLElement;
    expect(within(secret).getByText("set")).toBeTruthy();
    const missing = vars.getByText("IP_LLM_API_KEY").closest("tr") as HTMLElement;
    expect(within(missing).getByText("missing")).toBeTruthy();
    // A default variable is not listed.
    expect(vars.queryByText("IP_HYPERVISOR")).toBeNull();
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
