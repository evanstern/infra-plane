// The assistant panel's mode (spec 033 D5, SPEC 11.2): docked (the default) or overlay.
//
// Kept per operator the way the theme is (lib/theme.ts): localStorage and a cookie. The root
// loader reads the cookie so server rendering starts in the right mode.

export type AssistantMode = "docked" | "overlay";

export const ASSISTANT_MODE_KEY = "ip-assistant-mode";
export const ASSISTANT_MODE_COOKIE = ASSISTANT_MODE_KEY;
const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;

export function parseAssistantMode(value: unknown): AssistantMode {
  return value === "overlay" ? "overlay" : "docked";
}

/** Reads the mode out of a `Cookie` request header. */
export function readAssistantModeCookie(header: string | null | undefined): AssistantMode {
  if (!header) return "docked";
  for (const part of header.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === ASSISTANT_MODE_COOKIE) return parseAssistantMode(rest.join("="));
  }
  return "docked";
}

/** The cookie value written by the client. */
export function serializeAssistantModeCookie(mode: AssistantMode): string {
  return `${ASSISTANT_MODE_COOKIE}=${mode}; Path=/; SameSite=Lax; Max-Age=${ONE_YEAR_SECONDS}`;
}

/** The mode the toggle switches to. */
export function nextAssistantMode(mode: AssistantMode): AssistantMode {
  return mode === "docked" ? "overlay" : "docked";
}

/** The stored mode, or null when storage is blocked or holds nothing. Browser only. */
export function readStoredAssistantMode(): AssistantMode | null {
  try {
    const v = localStorage.getItem(ASSISTANT_MODE_KEY);
    return v === "docked" || v === "overlay" ? v : null;
  } catch {
    return null;
  }
}

/** Persists a mode. Browser only. */
export function applyAssistantMode(mode: AssistantMode): void {
  try {
    localStorage.setItem(ASSISTANT_MODE_KEY, mode);
  } catch {
    // Storage can be blocked; the cookie still carries the choice.
  }
  // biome-ignore lint/suspicious/noDocumentCookie: the server reads this cookie; the Cookie Store API is not universal.
  document.cookie = serializeAssistantModeCookie(mode);
}
