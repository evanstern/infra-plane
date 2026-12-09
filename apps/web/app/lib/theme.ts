// Theme resolution (spec 002, FR-002).
//
// The operator's choice is "system" (the default), "light" or "dark". An explicit choice persists
// in localStorage and in a cookie. The root loader reads the cookie so server rendering starts in
// the right theme; an inline script in <head> sets `data-theme` before first paint, so a system
// preference of dark never flashes light.

export type ThemeChoice = "system" | "light" | "dark";
export type Theme = "light" | "dark";

export const THEME_KEY = "ip-theme";
export const THEME_COOKIE = THEME_KEY;
const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;

export function parseThemeChoice(value: unknown): ThemeChoice {
  return value === "light" || value === "dark" ? value : "system";
}

/** Reads the theme choice out of a `Cookie` request header. */
export function readThemeCookie(header: string | null | undefined): ThemeChoice {
  if (!header) return "system";
  for (const part of header.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === THEME_COOKIE) return parseThemeChoice(rest.join("="));
  }
  return "system";
}

export function resolveTheme(choice: ThemeChoice, systemPrefersDark: boolean): Theme {
  if (choice === "system") return systemPrefersDark ? "dark" : "light";
  return choice;
}

/**
 * The `data-theme` React renders: an explicit choice only. For "system" React renders nothing and
 * the inline script alone sets the attribute, so a hydration recovery can never reset it.
 */
export function serverTheme(choice: ThemeChoice): Theme | undefined {
  return choice === "system" ? undefined : choice;
}

/** The `Set-Cookie` style value written by the client. "system" clears the explicit choice. */
export function serializeThemeCookie(choice: ThemeChoice): string {
  const base = `${THEME_COOKIE}=${choice}; Path=/; SameSite=Lax`;
  return choice === "system" ? `${base}; Max-Age=0` : `${base}; Max-Age=${ONE_YEAR_SECONDS}`;
}

/** Cycles system, light, dark, system. */
export function nextThemeChoice(choice: ThemeChoice): ThemeChoice {
  return choice === "system" ? "light" : choice === "light" ? "dark" : "system";
}

/**
 * Runs in <head> before paint. It prefers localStorage, then the cookie, then the system
 * preference. It must stay a self-contained string: no imports, no closures.
 */
export const themeInitScript = `(function(){try{var k="${THEME_KEY}";var c=localStorage.getItem(k);if(c!=="light"&&c!=="dark"){var m=document.cookie.match(/(?:^|; )${THEME_COOKIE}=(light|dark)/);c=m?m[1]:"system"}var d=c==="dark"||(c==="system"&&window.matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.setAttribute("data-theme",d?"dark":"light")}catch(e){}})();`;

/** Applies and persists a choice. Browser only. */
export function applyThemeChoice(choice: ThemeChoice): Theme {
  const theme = resolveTheme(choice, window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.setAttribute("data-theme", theme);
  try {
    if (choice === "system") localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, choice);
  } catch {
    // Storage can be blocked; the cookie still carries the choice.
  }
  // biome-ignore lint/suspicious/noDocumentCookie: the server reads this cookie; the Cookie Store API is not universal.
  document.cookie = serializeThemeCookie(choice);
  return theme;
}
