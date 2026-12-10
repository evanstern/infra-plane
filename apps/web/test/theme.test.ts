// @vitest-environment node

import { readFileSync } from "node:fs";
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

describe("the init script never leaves data-theme unset", () => {
  const run = (opts: {
    storage: () => string | null;
    cookie?: () => string;
    media?: () => { matches: boolean };
  }) => {
    const attrs: Record<string, string> = {};
    const doc = {
      documentElement: { setAttribute: (k: string, v: string) => (attrs[k] = v) },
      get cookie() {
        return opts.cookie ? opts.cookie() : "";
      },
    };
    new Function("localStorage", "document", "window", themeInitScript)(
      { getItem: opts.storage },
      doc,
      { matchMedia: opts.media ?? (() => ({ matches: false })) },
    );
    return attrs["data-theme"];
  };
  const blocked = () => {
    throw new Error("storage blocked");
  };

  it("falls back to the cookie when storage throws", () => {
    expect(run({ storage: blocked, cookie: () => "a=1; ip-theme=dark" })).toBe("dark");
  });

  it("falls back to the system preference when storage and the cookie are unusable", () => {
    expect(run({ storage: blocked, cookie: blocked, media: () => ({ matches: true }) })).toBe(
      "dark",
    );
    expect(run({ storage: blocked, cookie: blocked })).toBe("light");
  });

  it("falls back to light when every source throws", () => {
    const throws = () => {
      throw new Error("no matchMedia");
    };
    expect(run({ storage: blocked, cookie: blocked, media: throws })).toBe("light");
  });
});

describe("tokens.css with no data-theme attribute", () => {
  const css = readFileSync(
    new URL("../../../packages/ui/src/styles/tokens.css", import.meta.url),
    "utf8",
  );
  const decls = (body: string) =>
    Object.fromEntries(
      [...body.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1], m[2]]),
    );

  it("gives an unthemed page the light tokens", () => {
    expect(css).toMatch(/:root:not\(\[data-theme\]\),\s*\[data-theme="light"\]\s*\{/);
  });

  it("gives an unthemed page the dark tokens under a dark system preference", () => {
    const dark = css.match(/\[data-theme="dark"\]\s*\{([^}]*)\}/);
    const fallback = css.match(
      /@media \(prefers-color-scheme: dark\)\s*\{\s*:root:not\(\[data-theme\]\)\s*\{([^}]*)\}/,
    );
    expect(dark).not.toBeNull();
    expect(fallback).not.toBeNull();
    expect(decls(fallback?.[1] ?? "")).toEqual(decls(dark?.[1] ?? ""));
    expect(Object.keys(decls(dark?.[1] ?? "")).length).toBeGreaterThan(60);
  });
});
