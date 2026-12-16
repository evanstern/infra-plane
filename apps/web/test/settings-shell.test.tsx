// Spec 163 T002 (SC1 to SC4): the tabs, the sentence, the section row and the address rules.
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import {
  SettingsShell,
  type SettingsSectionStatus,
  useReportSettingsSection,
} from "../app/components/settings/settings-shell";
import { SETTINGS_SECTIONS, type SettingsSectionId } from "../app/lib/settings-sections";

afterEach(cleanup);

function Body({ id, status }: { id: string; status: SettingsSectionStatus | null }) {
  useReportSettingsSection(status);
  return <p>{`body of ${id}`}</p>;
}

function bodiesWith(
  statuses: Partial<Record<SettingsSectionId, SettingsSectionStatus | null>>,
): Partial<Record<SettingsSectionId, React.ReactNode>> {
  const out: Partial<Record<SettingsSectionId, React.ReactNode>> = {};
  for (const s of SETTINGS_SECTIONS) {
    const status =
      s.id in statuses
        ? (statuses[s.id] ?? null)
        : { state: `${s.label} is fine.`, attention: false };
    out[s.id] = <Body id={s.id} status={status} />;
  }
  return out;
}

function renderShell(url: string, statuses: Parameters<typeof bodiesWith>[0] = {}) {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <SettingsShell bodies={bodiesWith(statuses)} />
    </MemoryRouter>,
  );
}

describe("settings shell", () => {
  it("shows five tabs and, in a tab, its sections in order", () => {
    renderShell("/settings");
    const tabs = within(screen.getByRole("tablist", { name: "Settings groups" })).getAllByRole(
      "tab",
    );
    expect(tabs.map((t) => t.textContent)).toEqual([
      "General",
      "Access",
      "Sources",
      "Assistant",
      "Alerts and audit",
    ]);
    expect(tabs[0]?.getAttribute("aria-selected")).toBe("true");
    const headings = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(headings).toEqual(["Appearance", "Realm"]);
  });

  it("starts a section closed with its state in words, and opens it on activation", async () => {
    const user = userEvent.setup();
    renderShell("/settings", {
      appearance: { state: "Theme follows the system.", attention: false },
    });
    const row = screen.getByRole("button", { name: "Appearance" });
    expect(row.getAttribute("aria-expanded")).toBe("false");
    expect(screen.getByText("Theme follows the system.")).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Appearance" })).toBeNull();
    await user.click(row);
    expect(row.getAttribute("aria-expanded")).toBe("true");
    const region = screen.getByRole("region", { name: "Appearance" });
    expect(within(region).getByText("body of appearance")).toBeTruthy();
    await user.click(row);
    expect(row.getAttribute("aria-expanded")).toBe("false");
  });

  it("says Loading until a section reports", () => {
    renderShell("/settings", { realm: null });
    expect(screen.getByText("Loading…")).toBeTruthy();
    expect(screen.getByText("Checking the settings…")).toBeTruthy();
  });

  it("says everything is in order when no section needs attention", () => {
    renderShell("/settings");
    expect(document.querySelector("[data-slot=settings-brief]")?.textContent).toBe(
      "Everything is in order.",
    );
    expect(document.querySelector("[data-slot=settings-tab-count]")).toBeNull();
  });

  it("names the sections that need attention, counts them on their tab, and opens that tab", () => {
    renderShell("/settings", {
      "host-access": { state: "1 host cannot sign in.", attention: true, mark: "fail" },
      wikis: { state: "A wiki has a problem.", attention: true, mark: "fail" },
    });
    expect(document.querySelector("[data-slot=settings-brief]")?.textContent).toBe(
      "Everything is in order except Host access and Wikis.",
    );
    expect(screen.getByRole("tab", { name: "Access, 1 needs attention" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Sources, 1 needs attention" })).toBeTruthy();
    // The first tab with attention is Access.
    expect(screen.getByRole("tab", { name: /^Access/ }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("button", { name: "Host access" })).toBeTruthy();
  });

  it("opens the section and tab named by ?open=", () => {
    renderShell("/settings?open=host-access");
    expect(screen.getByRole("button", { name: "Host access" }).getAttribute("aria-expanded")).toBe(
      "true",
    );
    expect(screen.getByRole("tab", { name: "Access" }).getAttribute("aria-selected")).toBe("true");
  });

  it("opens the section named by the hash, including the old #plugins anchor", () => {
    renderShell("/settings#plugins");
    expect(
      screen.getByRole("button", { name: "Adapter plugins" }).getAttribute("aria-expanded"),
    ).toBe("true");
    expect(screen.getByRole("tab", { name: "Sources" }).getAttribute("aria-selected")).toBe("true");
  });

  it("selects the tab named by ?tab= and moves with the arrow keys", async () => {
    const user = userEvent.setup();
    renderShell("/settings?tab=sources");
    const sources = screen.getByRole("tab", { name: "Sources" });
    expect(sources.getAttribute("aria-selected")).toBe("true");
    sources.focus();
    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("tab", { name: "Assistant" }).getAttribute("aria-selected")).toBe(
      "true",
    );
    await user.keyboard("{Home}");
    expect(screen.getByRole("tab", { name: "General" }).getAttribute("aria-selected")).toBe("true");
  });

  it("shows a mark only where the section reports one", () => {
    renderShell("/settings", {
      realm: { state: "Fine.", attention: false, mark: "ok" },
    });
    const marks = document.querySelectorAll("[data-slot=settings-mark]");
    expect(marks).toHaveLength(1);
    expect(marks[0]?.textContent).toBe("OK");
  });
});
