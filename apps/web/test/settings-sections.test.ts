// Spec 163 T001 (SC1, SC4): the registry and the address rules.
import { describe, expect, it } from "vitest";
import {
  resolveSettingsLocation,
  SETTINGS_SECTIONS,
  SETTINGS_TABS,
  settingsBrief,
} from "../app/lib/settings-sections";

describe("settings registry", () => {
  it("holds five tabs and twenty-three sections in the decided order", () => {
    expect(SETTINGS_TABS.map((t) => t.label)).toEqual([
      "General",
      "Access",
      "Sources",
      "Assistant",
      "Alerts and audit",
    ]);
    expect(SETTINGS_TABS.map((t) => t.sections.map((s) => s.id))).toEqual([
      ["appearance", "realm"],
      ["people", "host-access", "credentials", "agent-keys", "agent-runtimes", "sandbox"],
      [
        "source-of-truth",
        "skipped-disks",
        "wikis",
        "context-engines",
        "adapter-plugins",
        "mcp-servers",
        "logs",
        "storage",
      ],
      ["models", "answer-quality", "retrospective", "memory"],
      ["notifications", "expiry-windows", "audit-export"],
    ]);
    expect(SETTINGS_SECTIONS).toHaveLength(23);
    expect(new Set(SETTINGS_SECTIONS.map((s) => s.id)).size).toBe(23);
  });

  it("uses the renamed section names", () => {
    const labels = SETTINGS_SECTIONS.map((s) => s.label);
    expect(labels).toContain("People");
    expect(labels).toContain("Source of truth");
    expect(labels).not.toContain("People and access");
    expect(labels).not.toContain("Discovery and source of truth");
  });
});

describe("resolveSettingsLocation", () => {
  it("opens a section from ?open= and selects its tab", () => {
    expect(resolveSettingsLocation("?open=host-access", "")).toEqual({
      tab: "access",
      open: "host-access",
      explicit: true,
    });
  });
  it("opens a section from the hash, and maps the old #plugins anchor", () => {
    expect(resolveSettingsLocation("", "#host-access").open).toBe("host-access");
    expect(resolveSettingsLocation("", "#plugins")).toMatchObject({
      tab: "sources",
      open: "adapter-plugins",
    });
  });
  it("selects a tab from ?tab=", () => {
    expect(resolveSettingsLocation("?tab=sources", "")).toEqual({
      tab: "sources",
      open: null,
      explicit: true,
    });
  });
  it("lets open win over tab", () => {
    expect(resolveSettingsLocation("?tab=general&open=models", "").tab).toBe("assistant");
  });
  it("ignores an unknown id and falls to the default", () => {
    expect(resolveSettingsLocation("?tab=nope&open=nothing", "#alsonothing")).toEqual({
      tab: "general",
      open: null,
      explicit: false,
    });
  });
  it("defaults to the first tab with attention, else General", () => {
    expect(resolveSettingsLocation("", "", ["models", "wikis"]).tab).toBe("sources");
    expect(resolveSettingsLocation("", "", []).tab).toBe("general");
  });
});

describe("settingsBrief", () => {
  it("says everything is in order, or names the sections in tab order", () => {
    expect(settingsBrief([], false)).toBe("Everything is in order.");
    expect(settingsBrief(["host-access"], false)).toBe(
      "Everything is in order except Host access.",
    );
    expect(settingsBrief(["models", "host-access", "wikis"], false)).toBe(
      "Everything is in order except Host access, Wikis and Models.",
    );
    expect(settingsBrief(["wikis"], true)).toBe("Checking the settings…");
  });
});
