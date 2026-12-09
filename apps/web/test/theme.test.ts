import { describe, expect, it } from "vitest";
import {
  nextThemeChoice,
  parseThemeChoice,
  readThemeCookie,
  resolveTheme,
  serializeThemeCookie,
  serverTheme,
  THEME_KEY,
  themeInitScript,
} from "../app/lib/theme";

describe("theme resolution", () => {
  it("defaults to system and resolves it from the system preference", () => {
    expect(parseThemeChoice(undefined)).toBe("system");
    expect(parseThemeChoice("nonsense")).toBe("system");
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
  });

  it("lets an explicit choice override the system preference", () => {
    expect(resolveTheme("light", true)).toBe("light");
    expect(resolveTheme("dark", false)).toBe("dark");
  });

  it("reads the choice from a Cookie header", () => {
    expect(readThemeCookie(null)).toBe("system");
    expect(readThemeCookie("a=1; ip-theme=dark; b=2")).toBe("dark");
    expect(readThemeCookie("ip-theme=light")).toBe("light");
    expect(readThemeCookie("ip-theme=purple")).toBe("system");
  });

  it("renders the explicit choice on the server and nothing for system", () => {
    expect(serverTheme("dark")).toBe("dark");
    expect(serverTheme("light")).toBe("light");
    expect(serverTheme("system")).toBeUndefined();
  });

  it("persists an explicit choice for a year and clears it for system", () => {
    expect(serializeThemeCookie("dark")).toContain("ip-theme=dark");
    expect(serializeThemeCookie("dark")).toContain("Max-Age=31536000");
    expect(serializeThemeCookie("system")).toContain("Max-Age=0");
  });

  it("cycles system, light, dark", () => {
    expect(nextThemeChoice("system")).toBe("light");
    expect(nextThemeChoice("light")).toBe("dark");
    expect(nextThemeChoice("dark")).toBe("system");
  });

  it("ships an init script that sets data-theme from storage, cookie or the system", () => {
    const run = (store: string | null, cookie: string, dark: boolean) => {
      const attrs: Record<string, string> = {};
      new Function("localStorage", "document", "window", themeInitScript)(
        { getItem: (k: string) => (k === THEME_KEY ? store : null) },
        {
          cookie,
          documentElement: { setAttribute: (k: string, v: string) => (attrs[k] = v) },
        },
        { matchMedia: () => ({ matches: dark }) },
      );
      return attrs["data-theme"];
    };
    expect(run(null, "", true)).toBe("dark");
    expect(run(null, "", false)).toBe("light");
    expect(run("light", "", true)).toBe("light");
    expect(run(null, "ip-theme=dark", false)).toBe("dark");
  });
});

describe("formatTime", () => {
  it("formats alike everywhere when a time format is pinned", async () => {
    const { formatTime } = await import("../app/lib/api");
    expect(formatTime("2026-12-09T12:00:00Z", { locale: "en-US", timeZone: "UTC" })).toBe(
      "12/9/2026, 12:00:00 PM",
    );
    expect(formatTime(null, { locale: "en-US", timeZone: "UTC" })).toBe("-");
  });
});
