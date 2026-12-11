// @vitest-environment node
// Spec 033, T001: the assistant panel's mode (docked or overlay), kept per operator like the theme.
import { describe, expect, it } from "vitest";
import {
  ASSISTANT_MODE_COOKIE,
  ASSISTANT_MODE_KEY,
  nextAssistantMode,
  parseAssistantMode,
  readAssistantModeCookie,
  serializeAssistantModeCookie,
} from "../app/lib/assistant-mode";

describe("assistant mode", () => {
  it("defaults to docked and rejects anything that is not a mode", () => {
    expect(parseAssistantMode(undefined)).toBe("docked");
    expect(parseAssistantMode("")).toBe("docked");
    expect(parseAssistantMode("floating")).toBe("docked");
    expect(parseAssistantMode("overlay")).toBe("overlay");
    expect(parseAssistantMode("docked")).toBe("docked");
  });

  it("uses one key for storage and cookie", () => {
    expect(ASSISTANT_MODE_KEY).toBe("ip-assistant-mode");
    expect(ASSISTANT_MODE_COOKIE).toBe(ASSISTANT_MODE_KEY);
  });

  it("reads the mode from a Cookie header", () => {
    expect(readAssistantModeCookie(null)).toBe("docked");
    expect(readAssistantModeCookie("a=1; ip-assistant-mode=overlay; b=2")).toBe("overlay");
    expect(readAssistantModeCookie("ip-assistant-mode=docked")).toBe("docked");
    expect(readAssistantModeCookie("ip-assistant-mode=weird")).toBe("docked");
    expect(readAssistantModeCookie("ip-theme=dark")).toBe("docked");
  });

  it("writes a one-year cookie for either mode", () => {
    for (const mode of ["docked", "overlay"] as const) {
      const c = serializeAssistantModeCookie(mode);
      expect(c).toContain(`ip-assistant-mode=${mode}`);
      expect(c).toContain("Path=/");
      expect(c).toContain("SameSite=Lax");
      expect(c).toContain("Max-Age=31536000");
    }
  });

  it("switches to the other mode", () => {
    expect(nextAssistantMode("docked")).toBe("overlay");
    expect(nextAssistantMode("overlay")).toBe("docked");
  });
});
