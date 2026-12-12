import { describe, expect, it } from "vitest";
import { parseDependabot, parseRenovateBody } from "../src/parse.js";
import {
  DEPENDABOT_BODY,
  RENOVATE_MAJOR_LINKED,
  RENOVATE_PATCH,
  RENOVATE_TWO,
} from "./fixtures.js";

describe("parseRenovateBody", () => {
  it("reads the table row and the release notes of the package", () => {
    const r = parseRenovateBody(RENOVATE_PATCH);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.packages).toHaveLength(1);
    expect(r.packages[0]).toMatchObject({
      name: "registry.example.internal/shop/worker",
      from: "4.2.0",
      to: "4.2.1",
      updateType: "patch",
      type: "service",
      notesUrl: "https://notes.example.internal/shop/worker/releases/tag/4.2.1",
    });
    expect(r.packages[0]?.notesText).toContain("Fixes a crash");
  });

  it("reads a table without a Type column and a change wrapped in a link", () => {
    const r = parseRenovateBody(RENOVATE_MAJOR_LINKED);
    expect(r.ok && r.packages[0]).toMatchObject({
      name: "registry.example.internal/shop/web",
      from: "4.2.0",
      to: "5.0.0",
      updateType: "major",
      type: null,
    });
    expect(r.ok && r.packages[0]?.notesText).toContain("Breaking");
  });

  it("reads several rows; notes are not guessed when there are several packages", () => {
    const r = parseRenovateBody(RENOVATE_TWO);
    expect(r.ok && r.packages.map((p) => p.name)).toEqual([
      "registry.example.internal/mirror/caddy",
      "left-pad",
      "registry.example.internal/other/thing",
    ]);
    expect(r.ok && r.packages.every((p) => p.notesText === null)).toBe(true);
    expect(r.ok && r.packages[2]?.updateType).toBe("digest");
  });

  it.each([
    ["Pins things.", "no update table"],
    ["| Package | Change |\n|---|---|\n| x | nothing here |", "no readable change"],
    ["", "no update table"],
  ])("returns a reason for %j", (body, reason) => {
    const r = parseRenovateBody(body);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toContain(reason);
  });
});

describe("parseDependabot", () => {
  it("reads the title and the release notes", () => {
    const r = parseDependabot(
      "Bump registry.example.internal/shop/web from 4.2.0 to 4.3.0 in /shop",
      DEPENDABOT_BODY,
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.packages[0]).toMatchObject({
      name: "registry.example.internal/shop/web",
      from: "4.2.0",
      to: "4.3.0",
      notesUrl: "https://notes.example.internal/shop/web/releases",
    });
    expect(r.packages[0]?.notesText).toContain("Adds a flag");
    expect(r.packages[0]?.notesText).not.toContain("<");
  });

  it("falls back to the body's first sentence and refuses a grouped title", () => {
    expect(parseDependabot("Update images", DEPENDABOT_BODY).ok).toBe(true);
    const g = parseDependabot("Bump the docker group with 2 updates", "Bumps the docker group.");
    expect(g.ok).toBe(false);
  });
});
